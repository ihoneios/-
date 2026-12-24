"""后台订单与库存流水 A29–A37 测试（API.md §3.3 / §4.7）。"""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.audit import AdminAuditLog
from app.models.catalog import Product, ProductSku
from app.models.enums import InventoryLogType, OrderStatus, RefundStatus
from app.models.enums import UserRole
from app.models.trade import InventoryLog, Order, Payment
from tests.helpers import (
    OPERATOR_PASSWORD,
    admin_headers,
    buyer_headers,
    create_admin,
    create_buyer,
    create_category,
    create_product,
)
from tests.test_orders import assert_reconciliation_clean

PREFIX = "/api/v1"


def _address(client, h) -> dict:
    r = client.post(
        f"{PREFIX}/addresses",
        json={
            "receiver_name": "星野",
            "phone": "13800001234",
            "province": "上海市",
            "city": "上海市",
            "district": "徐汇区",
            "detail": "某某路 1 号 101 室",
        },
        headers=h,
    )
    assert r.status_code == 201
    return r.json()


def _setup(client, db, *, stock: int = 20, price: int = 3500):
    create_buyer(db)
    create_admin(db)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    product = create_product(db, leaf.id, stock=stock, price=price)
    sku = db.query(ProductSku).filter(ProductSku.product_id == product.id).one()
    bh = buyer_headers(client)
    ah = admin_headers(client)
    addr = _address(client, bh)
    return product, sku, bh, ah, addr


def _create_order(client, h, address_id: int, sku_id: int, token: str, quantity: int = 1):
    r = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": address_id,
            "buy_now_items": [{"sku_id": sku_id, "quantity": quantity}],
            "client_token": token,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    return r.json()["order_no"]


def _actions_in_audit(db: Session) -> set[str]:
    db.expire_all()
    return set(db.scalars(select(AdminAuditLog.action)).all())


def test_admin_order_list_detail_ship_and_confirm_receipt(client, db):
    product, sku, bh, ah, addr = _setup(client, db, stock=10)
    order_no = _create_order(client, bh, addr["id"], sku.id, "tok-admin-001", quantity=2)
    assert client.post(f"{PREFIX}/orders/{order_no}/pay", headers=bh).status_code == 200

    listed = client.get(f"{PREFIX}/admin/orders?status=paid", headers=ah).json()
    assert listed["total"] == 1
    assert listed["summary"] == {"pending_ship": 1, "refund_requested": 0}
    assert listed["items"][0]["allowed_actions"] == ["ship"]
    assert listed["items"][0]["user"]["email"] == "buyer@example.com"

    detail = client.get(f"{PREFIX}/admin/orders/{order_no}", headers=ah).json()
    assert detail["allowed_actions"] == ["ship"]
    assert len(detail["payments"]) == 1

    shipped = client.post(
        f"{PREFIX}/admin/orders/{order_no}/ship",
        json={"tracking_company": "顺丰速运", "tracking_no": "SF1234567890"},
        headers=ah,
    )
    assert shipped.status_code == 200
    assert shipped.json()["status"] == "shipped"
    assert shipped.json()["tracking"]["company"] == "顺丰速运"
    assert shipped.json()["allowed_actions"] == ["complete"]

    # 退款申请中的订单禁止发货
    note = client.patch(f"{PREFIX}/admin/orders/{order_no}/note", json={"admin_note": "已核对地址"}, headers=ah)
    assert note.status_code == 200 and note.json()["admin_note"] == "已核对地址"

    completed = client.post(f"{PREFIX}/admin/orders/{order_no}/complete", headers=ah)
    assert completed.status_code == 200 and completed.json()["status"] == "completed"
    assert client.post(f"{PREFIX}/orders/{order_no}/confirm-receipt", headers=bh).json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    assert {"order.ship", "order.note", "order.complete"} <= _actions_in_audit(db)
    assert_reconciliation_clean(db)


def test_admin_refund_reject_then_approve_restock_and_sales_revert(client, db):
    product, sku, bh, ah, addr = _setup(client, db, stock=10)
    order_no = _create_order(client, bh, addr["id"], sku.id, "tok-admin-002", quantity=3)
    client.post(f"{PREFIX}/orders/{order_no}/pay", headers=bh)
    db.expire_all()
    assert db.get(Product, product.id).sales_count == 3

    assert client.post(f"{PREFIX}/orders/{order_no}/refund", json={"reason": "拍错了"}, headers=bh).status_code == 200
    detail = client.get(f"{PREFIX}/admin/orders/{order_no}", headers=ah).json()
    assert detail["allowed_actions"] == ["approve_refund", "reject_refund"]
    assert "ship" not in detail["allowed_actions"]
    assert client.post(
        f"{PREFIX}/admin/orders/{order_no}/ship",
        json={"tracking_company": "顺丰速运", "tracking_no": "SF123"},
        headers=ah,
    ).json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    rejected = client.post(
        f"{PREFIX}/admin/orders/{order_no}/refund/reject",
        json={"reason": "已进入排期"},
        headers=ah,
    )
    assert rejected.status_code == 200
    assert rejected.json()["refund"]["status"] == "rejected"
    assert rejected.json()["allowed_actions"] == ["ship"]

    # 买家可再次申请 → 通过并回补库存
    assert client.post(f"{PREFIX}/orders/{order_no}/refund", json={"reason": "仍需退款"}, headers=bh).status_code == 200
    approved = client.post(
        f"{PREFIX}/admin/orders/{order_no}/refund/approve", json={"restock": True}, headers=ah
    )
    assert approved.status_code == 200
    data = approved.json()
    assert data["status"] == "refunded" and data["refund"]["status"] == "completed"
    assert data["refund"]["amount"] == data["paid_amount"]
    assert data["payment"]["status"] == "refunded"
    assert data["allowed_actions"] == []

    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 10
    assert db.get(Product, product.id).stock_total == 10
    assert db.get(Product, product.id).sales_count == 0
    logs = db.scalars(select(InventoryLog).where(InventoryLog.type == InventoryLogType.REFUND_RESTOCK.value)).all()
    assert len(logs) == 1 and logs[0].delta == 3 and logs[0].stock_after == 10
    assert {"order.refund_reject", "order.refund_approve"} <= _actions_in_audit(db)
    assert_reconciliation_clean(db)


def test_admin_close_pending_order_and_inventory_logs(client, db):
    product, sku, bh, ah, addr = _setup(client, db, stock=8)
    order_no = _create_order(client, bh, addr["id"], sku.id, "tok-admin-003", quantity=3)
    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 5

    closed = client.post(
        f"{PREFIX}/admin/orders/{order_no}/close", json={"reason": "地址信息有误"}, headers=ah
    )
    assert closed.status_code == 200
    assert closed.json()["status"] == "cancelled" and closed.json()["cancelled_by"] == "admin"
    assert closed.json()["allowed_actions"] == []

    db.expire_all()
    assert db.get(ProductSku, sku.id).stock == 8
    assert db.get(Product, product.id).stock_total == 8
    assert db.scalar(select(func.count(InventoryLog.id)).where(InventoryLog.type == InventoryLogType.ORDER_RELEASE.value)) == 1

    logs = client.get(f"{PREFIX}/admin/inventory-logs?order_no={order_no}", headers=ah).json()
    assert logs["total"] == 2
    assert {item["type"] for item in logs["items"]} == {"order_deduct", "order_release"}
    assert all(item["operator"] is None for item in logs["items"])
    assert "order.close" in _actions_in_audit(db)
    assert_reconciliation_clean(db)


def test_admin_orders_permission_and_stock_adjust_log_operator(client, db):
    product, sku, bh, ah, addr = _setup(client, db, stock=10)
    # 买家令牌不能访问后台订单接口
    assert client.get(f"{PREFIX}/admin/orders", headers=bh).status_code == 401
    assert client.get(f"{PREFIX}/admin/orders/{'AC0000000000000000'}", headers=bh).status_code == 401
    assert client.get(f"{PREFIX}/admin/inventory-logs", headers=bh).status_code == 401

    # 运营手工调库存写 admin_adjust 且 operator_id 非空（v3.0 CHECK）
    operator = create_admin(
        db,
        username="operator",
        password=OPERATOR_PASSWORD,
        display_name="小运营",
        role=UserRole.OPERATOR.value,
    )
    db.expire_all()
    oh = admin_headers(client, "operator", OPERATOR_PASSWORD)
    r = client.patch(
        f"{PREFIX}/admin/skus/{sku.id}/stock", json={"stock": 25, "note": "盘点修正"}, headers=oh
    )
    assert r.status_code == 200
    db.expire_all()
    log = db.scalar(select(InventoryLog).where(InventoryLog.type == InventoryLogType.ADMIN_ADJUST.value))
    assert log and log.delta == 15 and log.stock_after == 25 and log.operator_id == operator.id

    logs = client.get(f"{PREFIX}/admin/inventory-logs?type=admin_adjust", headers=ah).json()
    assert logs["total"] == 1
    assert logs["items"][0]["operator"]["username"] == "operator"
    assert_reconciliation_clean(db)
