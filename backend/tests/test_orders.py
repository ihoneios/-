"""前台订单 U28–U35、幂等、防超卖、超时关单与对账测试。"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.timeutil import utcnow
from app.db.session import SessionLocal
from app.models.catalog import Product, ProductSku
from app.models.enums import InventoryLogType, OrderStatus, RefundStatus
from app.models.trade import CartItem, InventoryLog, Order, OrderItem
from app.services.order_service import close_expired_orders, submit_order
from app.schemas.trade import OrderCreateIn
from tests.helpers import buyer_headers, create_buyer, create_category, create_product

PREFIX = "/api/v1"


def _address(client, h, **overrides) -> dict:
    payload = {
        "receiver_name": "星野",
        "phone": "13800001234",
        "province": "上海市",
        "city": "上海市",
        "district": "徐汇区",
        "detail": "某某路 1 号 101 室",
    }
    payload.update(overrides)
    r = client.post(f"{PREFIX}/addresses", json=payload, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def _setup(db, *, stock: int = 20, price: int = 3500, **product_kwargs):
    user = create_buyer(db)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    product = create_product(db, leaf.id, stock=stock, price=price, **product_kwargs)
    sku = db.query(ProductSku).filter(ProductSku.product_id == product.id).one()
    return user, product, sku


def assert_reconciliation_clean(db: Session) -> None:
    """数据库设计文档 §5.6 四条对账 SQL 必须全部返回空集。"""
    sqls = [
        "SELECT o.id FROM orders o LEFT JOIN order_items i ON i.order_id = o.id "
        "GROUP BY o.id, o.goods_amount HAVING o.goods_amount <> COALESCE(SUM(i.subtotal), 0)",
        "SELECT o.id FROM orders o WHERE o.paid_at IS NOT NULL AND NOT EXISTS "
        "(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('success','refunded'))",
        "SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id "
        "WHERE o.status = 'cancelled' AND i.stock_deducted = 1 AND i.restocked = 0",
        "SELECT order_id FROM payments WHERE status IN ('success','refunded') "
        "GROUP BY order_id HAVING COUNT(*) > 1",
    ]
    for sql in sqls:
        assert db.execute(text(sql)).fetchall() == [], sql


def test_preview_and_submit_cart_order_freeze_snapshot_and_cart_clear(client, db):
    _, product, sku = _setup(db, stock=20, price=5000)
    h = buyer_headers(client)
    address = _address(client, h)

    cart_item = client.post(
        f"{PREFIX}/cart/items", json={"sku_id": sku.id, "quantity": 2}, headers=h
    ).json()["items"][0]

    preview = client.post(
        f"{PREFIX}/orders/preview",
        json={"address_id": address["id"], "cart_item_ids": [cart_item["id"]], "buyer_note": "请包装结实"},
        headers=h,
    )
    assert preview.status_code == 200
    data = preview.json()
    assert data["goods_amount"] == 10000
    assert data["shipping_fee"] == 0  # 满 9900 包邮
    assert data["payable_amount"] == 10000
    assert data["address"]["id"] == address["id"]
    assert data["items"][0]["available_stock"] == 20

    # 预览不占库、不动购物车
    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 20
    assert db.scalar(select(func.count(CartItem.id))) == 1

    r = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": address["id"],
            "cart_item_ids": [cart_item["id"]],
            "buyer_note": "请包装结实",
            "client_token": "tok-preview-submit-001",
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    detail = r.json()
    assert detail["status"] == "pending_payment"
    assert detail["payable_amount"] == 10000
    assert detail["receiver"]["name"] == "星野"
    assert detail["allowed_actions"] == ["pay", "cancel"]
    assert detail["items"][0]["subtotal"] == 10000

    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 18
    assert db.get(Product, product.id).stock_total == 18  # SPU 汇总同步
    assert db.scalar(select(func.count(CartItem.id))) == 0
    logs = db.scalars(select(InventoryLog).where(InventoryLog.type == InventoryLogType.ORDER_DEDUCT.value)).all()
    assert len(logs) == 1 and logs[0].delta == -2 and logs[0].stock_after == 18
    assert logs[0].operator_id is None and logs[0].order_id is not None
    assert_reconciliation_clean(db)


def test_client_token_idempotency_returns_same_order_and_deducts_once(client, db):
    _, _, sku = _setup(db, stock=10)
    h = buyer_headers(client)
    address = _address(client, h)
    payload = {
        "address_id": address["id"],
        "buy_now_items": [{"sku_id": sku.id, "quantity": 3}],
        "client_token": "tok-idempotent-001",
    }
    first = client.post(f"{PREFIX}/orders", json=payload, headers=h)
    assert first.status_code == 201
    # 参数不同但 token 相同 → 仍返回原订单
    second = client.post(
        f"{PREFIX}/orders",
        json={**payload, "buyer_note": "重复点击", "buy_now_items": [{"sku_id": sku.id, "quantity": 9}]},
        headers=h,
    )
    assert second.status_code == 200
    assert second.json()["order_no"] == first.json()["order_no"]
    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 7
    assert db.scalar(select(func.count(Order.id))) == 1


def test_concurrent_purchase_last_unit_never_oversells(db):
    """并发购买最后 1 件：恰好一单成功，其余 409 SKU_OUT_OF_STOCK，库存不为负。"""
    user, _, sku = _setup(db, stock=1)
    db.expire_all()
    # 直接通过 Address 落库，避免并发 HTTP 与测试会话争锁
    from app.models.user import Address

    addr = Address(
        user_id=user.id,
        receiver_name="星野",
        phone="13800001234",
        province="上海市",
        city="上海市",
        district="徐汇区",
        detail="某某路 1 号",
        is_default=True,
    )
    db.add(addr)
    db.commit()
    addr_id = addr.id

    def attempt(idx: int):
        session = SessionLocal()
        try:
            buyer = session.get(type(user), user.id)
            return submit_order(
                session,
                buyer,
                OrderCreateIn(
                    address_id=addr_id,
                    buy_now_items=[{"sku_id": sku.id, "quantity": 1}],
                    client_token=f"concurrent-{idx}",
                ),
            )
        except Exception as exc:
            return exc
        finally:
            session.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(attempt, range(4)))

    ok = [r for r in results if isinstance(r, tuple)]
    assert len(ok) == 1
    assert all(
        getattr(r, "code", None) == "SKU_OUT_OF_STOCK"
        for r in results
        if not isinstance(r, tuple)
    )
    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 0
    assert_reconciliation_clean(db)


def test_expired_order_pay_closes_and_releases_stock_once(client, db):
    user, product, sku = _setup(db, stock=5)
    h = buyer_headers(client)
    address = _address(client, h)
    created = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": address["id"],
            "buy_now_items": [{"sku_id": sku.id, "quantity": 2}],
            "client_token": "tok-expire-001",
        },
        headers=h,
    ).json()
    order_no = created["order_no"]

    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    order.expire_at = utcnow() - timedelta(minutes=1)
    db.commit()

    r = client.post(f"{PREFIX}/orders/{order_no}/pay", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "ORDER_EXPIRED"

    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order.status == OrderStatus.CANCELLED.value and order.cancelled_by == "system"
    assert db.get(ProductSku, sku.id).stock == 5
    assert db.get(Product, product.id).stock_total == 5
    assert all(item.restocked for item in order.items)
    assert db.scalar(select(func.count(InventoryLog.id)).where(InventoryLog.type == InventoryLogType.ORDER_RELEASE.value)) == 1

    # 定时任务再次扫描不会重复回补
    assert close_expired_orders(db) == 0
    assert db.get(ProductSku, sku.id).stock == 5
    assert_reconciliation_clean(db)


def test_buyer_status_guards_and_refund_request(client, db):
    _, product, sku = _setup(db, stock=10)
    h = buyer_headers(client)
    address = _address(client, h)
    created = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": address["id"],
            "buy_now_items": [{"sku_id": sku.id, "quantity": 1}],
            "client_token": "tok-flow-001",
        },
        headers=h,
    ).json()
    order_no = created["order_no"]

    # 支付成功 → 销量 +1、支付单成功
    paid = client.post(f"{PREFIX}/orders/{order_no}/pay", headers=h)
    assert paid.status_code == 200
    assert paid.json()["status"] == "paid"
    assert paid.json()["payment"]["status"] == "success"
    db.expire_all()
    assert db.get(Product, product.id).sales_count == 1
    assert client.post(f"{PREFIX}/orders/{order_no}/pay", headers=h).json()["code"] == "ORDER_ALREADY_PAID"
    assert client.post(f"{PREFIX}/orders/{order_no}/cancel", headers=h).json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 仅 paid（待发货）可申请退款，审核中重复申请 409
    req = client.post(f"{PREFIX}/orders/{order_no}/refund", json={"reason": "不想等了"}, headers=h)
    assert req.status_code == 200
    assert req.json()["refund"]["status"] == RefundStatus.REQUESTED.value
    assert req.json()["allowed_actions"] == []
    assert client.post(f"{PREFIX}/orders/{order_no}/refund", json={"reason": "再申请"}, headers=h).json()["code"] == "REFUND_ALREADY_REQUESTED"

    # 列表与详情
    listed = client.get(f"{PREFIX}/orders?status=paid", headers=h).json()
    assert listed["total"] == 1 and listed["items"][0]["order_no"] == order_no
    assert client.get(f"{PREFIX}/orders/{order_no}", headers=h).json()["status"] == "paid"


def test_order_ownership_and_validation(client, db):
    create_buyer(db, email="a@example.com")
    create_buyer(db, email="b@example.com")
    ha = buyer_headers(client, "a@example.com")
    hb = buyer_headers(client, "b@example.com")
    addr = _address(client, ha)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    p = create_product(db, leaf.id, stock=10)
    sku = db.query(ProductSku).filter(ProductSku.product_id == p.id).one()

    created = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": addr["id"],
            "buy_now_items": [{"sku_id": sku.id, "quantity": 1}],
            "client_token": "tok-own-001",
        },
        headers=ha,
    ).json()

    assert client.get(f"{PREFIX}/orders/{created['order_no']}", headers=hb).json()["code"] == "ORDER_NOT_FOUND"
    assert client.post(f"{PREFIX}/orders/{created['order_no']}/pay", headers=hb).json()["code"] == "ORDER_NOT_FOUND"
    assert client.post(
        f"{PREFIX}/orders/preview",
        json={"address_id": addr["id"], "buy_now_items": [{"sku_id": sku.id, "quantity": 1}]},
        headers=hb,
    ).json()["code"] == "ADDRESS_NOT_FOUND"
    assert client.post(
        f"{PREFIX}/orders",
        json={"address_id": addr["id"], "buy_now_items": [{"sku_id": sku.id, "quantity": 1}], "client_token": "x"},
        headers=hb,
    ).json()["code"] == "ADDRESS_NOT_FOUND"
    assert_reconciliation_clean(db)
