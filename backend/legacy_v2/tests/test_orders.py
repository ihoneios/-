from __future__ import annotations

import re
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.core.timeutil import utcnow
from app.models.catalog import Product
from app.models.enums import InventoryLogType
from app.models.trade import InventoryLog, Order, OrderItem, Payment
from app.services import order_service
from tests.helpers import (
    PRESALE_END_AT,
    SHIP_DATE,
    create_product,
    make_address,
    product_sales,
    set_order_fields,
    setup_buyer,
    sku_ids_of,
    sku_stock,
)

ORDER_NO_RE = re.compile(r"^AC\d{18}$")
PAYMENT_NO_RE = re.compile(r"^PAY\d{20}$")
TRANSACTION_ID_RE = re.compile(r"^MOCK\d{16}$")


# --------------------------------------------------------------------------
# 测试工具
# --------------------------------------------------------------------------
def _ctx(client, catalog, db, email: str = "buyer@example.com"):
    """管理员 + 目录数据 + 已登录买家（含一条默认地址）。"""
    t, admin_h = catalog
    h = setup_buyer(client, email)
    addr = make_address(client, h)
    return t, admin_h, h, addr["id"]


def _p1_skus(t) -> list[int]:
    return [s["id"] for s in t["p1_skus"]]


def _preview(client, headers, **body):
    return client.post("/api/v1/orders/preview", json=body, headers=headers)


def _submit(client, headers, token: str = "tok-1", **body):
    return client.post("/api/v1/orders", json={"client_token": token, **body}, headers=headers)


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def _order_row(db, order_no: str) -> Order:
    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order is not None, order_no
    return order


def _order_logs(db, order_id: int) -> list[InventoryLog]:
    db.expire_all()
    return list(
        db.scalars(select(InventoryLog).where(InventoryLog.order_id == order_id).order_by(InventoryLog.id)).all()
    )


def _order_items(db, order_id: int) -> list[OrderItem]:
    db.expire_all()
    return list(
        db.scalars(select(OrderItem).where(OrderItem.order_id == order_id).order_by(OrderItem.id)).all()
    )


def _count_orders(db) -> int:
    db.expire_all()
    return int(db.scalar(select(func.count(Order.id))) or 0)


def _count_payments(db) -> int:
    db.expire_all()
    return int(db.scalar(select(func.count(Payment.id))) or 0)


def _make_paid_order(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1):
    resp = _submit(
        client, headers, token=token, address_id=address_id, buy_now_items=[{"sku_id": sku_id, "quantity": qty}]
    )
    assert resp.status_code == 201, resp.text
    order_no = resp.json()["order_no"]
    paid = client.post(f"/api/v1/orders/{order_no}/pay", headers=headers)
    assert paid.status_code == 200, paid.text
    return order_no, paid.json()


# --------------------------------------------------------------------------
# 结算试算
# --------------------------------------------------------------------------
def test_preview_buy_now_and_shipping(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500 分 库存 50
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分 库存 10

    resp = _preview(client, h, address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}])
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert len(body["items"]) == 1
    item = body["items"][0]
    assert item == {
        "sku_id": p1_sku0,
        "product_id": t["p1"],
        "title": "星海旅人 星野 亚克力立牌",
        "product_type": "doujin",
        "sale_mode": "presale",
        "specs_text": "星野 / 立牌",
        "image_url": "/uploads/test/p1_1.png",
        "unit_price": 4500,
        "quantity": 1,
        "subtotal": 4500,
        "estimated_ship_at": SHIP_DATE,
        "available": True,
        "available_stock": 50,
        "unlimited_stock": False,
    }
    assert body["goods_amount"] == 4500
    assert body["shipping_fee"] == 800
    assert body["payable_amount"] == 5300
    assert body["free_shipping_threshold"] == 9900
    assert body["shipping_fee_rule"] == 800
    assert body["address"]["id"] == addr_id
    assert body["address"]["receiver_name"] == "星野"
    assert body["address"]["phone"] == "13800001234"
    assert body["address"]["is_default"] is True

    # 不传地址也可试算（address 为 null）
    body = _preview(client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]).json()
    assert body["address"] is None
    assert body["payable_amount"] == 5300

    # 小额订单：9000 < 9900 仍需运费
    body = _preview(client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 2}]).json()
    assert body["goods_amount"] == 9000
    assert body["shipping_fee"] == 800
    assert body["payable_amount"] == 9800

    # 达到包邮门槛：4500 × 3 = 13500 ≥ 9900
    body = _preview(client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 3}]).json()
    assert body["goods_amount"] == 13500
    assert body["shipping_fee"] == 0
    assert body["payable_amount"] == 13500

    # 多行金额小计
    body = _preview(
        client,
        h,
        buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}, {"sku_id": p2_sku, "quantity": 3}],
    ).json()
    assert [i["subtotal"] for i in body["items"]] == [4500, 5400]
    assert body["goods_amount"] == 9900
    assert body["shipping_fee"] == 0
    assert body["payable_amount"] == 9900

    # 试算不落库、不占库
    assert sku_stock(db, p1_sku0) == 50
    assert sku_stock(db, p2_sku) == 10
    assert _count_orders(db) == 0

    # 运费规则随站点设置变化
    resp = client.put(
        "/api/v1/admin/settings",
        json={"settings": {"shop.shipping_fee": 1200, "shop.free_shipping_threshold": 10000}},
        headers=admin_h,
    )
    assert resp.status_code == 200, resp.text
    body = _preview(client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 2}]).json()
    assert body["goods_amount"] == 9000
    assert body["shipping_fee_rule"] == 1200
    assert body["free_shipping_threshold"] == 10000
    assert body["shipping_fee"] == 1200
    assert body["payable_amount"] == 10200

    # 他人地址 / 未登录
    other_h = setup_buyer(client, "preview-other@example.com")
    resp = _preview(client, other_h, address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}])
    assert resp.status_code == 404
    assert resp.json()["code"] == "ADDRESS_NOT_FOUND"
    assert client.post("/api/v1/orders/preview", json={}).status_code == 401


def test_preview_cart_sources_and_errors(client, catalog, db, monkeypatch):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500
    p1_sku3 = _p1_skus(t)[3]  # 3200 库存 30
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 库存 10
    p3_sku = sku_ids_of(db, t["p3"])[0]  # 售罄
    p4_sku = sku_ids_of(db, t["p4"])[0]  # 草稿

    def add(sku_id, qty=1, headers=None):
        resp = client.post("/api/v1/cart/items", json={"sku_id": sku_id, "quantity": qty}, headers=headers or h)
        assert resp.status_code == 200, resp.text
        return resp.json()

    add(p1_sku0, 1)
    add(p2_sku, 2)
    view = add(p1_sku3, 1)
    by_sku = {i["sku_id"]: i for i in view["items"]}
    client.patch(f"/api/v1/cart/items/{by_sku[p1_sku3]['id']}", json={"selected": False}, headers=h)

    # 未指定来源 → 取购物车全部已勾选条目（按购物车顺序：created_at DESC）
    body = _preview(client, h, address_id=addr_id).json()
    assert [i["sku_id"] for i in body["items"]] == [p2_sku, p1_sku0]
    assert body["goods_amount"] == 4500 + 3600
    assert body["shipping_fee"] == 800
    assert body["payable_amount"] == 8900

    # 指定 cart_item_ids → 按指定条目结算（含未勾选的）
    ids = [i["id"] for i in view["items"]]
    body = _preview(client, h, cart_item_ids=ids).json()
    assert len(body["items"]) == 3
    assert body["goods_amount"] == 4500 + 3600 + 3200
    assert body["shipping_fee"] == 0
    assert body["payable_amount"] == 11300

    # 两种来源同时传 → 422
    resp = _preview(
        client, h, cart_item_ids=ids, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]
    )
    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"
    assert resp.json()["details"][0]["field"] == "cart_item_ids"

    # 他人购物车条目 / 不存在的条目 → 404 CART_ITEM_NOT_FOUND
    other_h = setup_buyer(client, "cart-other@example.com")
    resp = _preview(client, other_h, cart_item_ids=[ids[0]])
    assert resp.status_code == 404 and resp.json()["code"] == "CART_ITEM_NOT_FOUND"
    resp = _preview(client, h, cart_item_ids=[999999])
    assert resp.status_code == 404 and resp.json()["code"] == "CART_ITEM_NOT_FOUND"

    # 空购物车且未指定来源 → 422
    resp = _preview(client, other_h)
    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"

    # 立即购买同一 SKU 不受购物车影响
    body = _preview(client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]).json()
    assert len(body["items"]) == 1 and body["goods_amount"] == 4500
    assert len(client.get("/api/v1/cart", headers=h).json()["items"]) == 3

    # 立即购买参数校验：重复 SKU / 不存在 / 未上架 / 库存不足
    resp = _preview(
        client, h, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}, {"sku_id": p1_sku0, "quantity": 2}]
    )
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"
    resp = _preview(client, h, buy_now_items=[{"sku_id": 999999, "quantity": 1}])
    assert resp.status_code == 404 and resp.json()["code"] == "SKU_NOT_FOUND"
    resp = _preview(client, h, buy_now_items=[{"sku_id": p4_sku, "quantity": 1}])
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    resp = _preview(client, h, buy_now_items=[{"sku_id": p3_sku, "quantity": 1}])
    assert resp.status_code == 409 and resp.json()["code"] == "SKU_OUT_OF_STOCK"

    # 库存不足：details 一次列出全部不足 SKU
    resp = _preview(
        client,
        h,
        buy_now_items=[{"sku_id": p1_sku0, "quantity": 60}, {"sku_id": p1_sku3, "quantity": 40}],
    )
    assert resp.status_code == 409
    body = resp.json()
    assert body["code"] == "SKU_OUT_OF_STOCK"
    assert body["details"] == [
        {"sku_id": p1_sku0, "product_id": t["p1"], "title": "星海旅人 星野 亚克力立牌", "available": 50, "requested": 60},
        {"sku_id": p1_sku3, "product_id": t["p1"], "title": "星海旅人 星野 亚克力立牌", "available": 30, "requested": 40},
    ]

    # 买家备注超长
    assert _preview(client, h, buyer_note="x" * 201, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]).status_code == 422

    # 明细数量上限（用 monkeypatch 缩小阈值验证）
    monkeypatch.setattr(order_service, "MAX_ORDER_ITEMS", 2)
    resp = _preview(
        client,
        h,
        buy_now_items=[
            {"sku_id": p1_sku0, "quantity": 1},
            {"sku_id": _p1_skus(t)[1], "quantity": 1},
            {"sku_id": _p1_skus(t)[2], "quantity": 1},
        ],
    )
    assert resp.status_code == 400 and resp.json()["code"] == "ORDER_ITEM_LIMIT"
    resp = _preview(client, h, cart_item_ids=ids)
    assert resp.status_code == 400 and resp.json()["code"] == "ORDER_ITEM_LIMIT"

    # 下架商品在购物车中 → 结算失败（只取 2 条，避开当前 monkeypatch 的明细上限）
    resp = client.patch(f"/api/v1/admin/products/{t['p2']}/status", json={"status": "off_sale"}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    resp = _preview(client, h, cart_item_ids=[ids[0], ids[1]])
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"


# --------------------------------------------------------------------------
# 提交订单
# --------------------------------------------------------------------------
def test_submit_order_buy_now_snapshot_and_stock(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500 分 库存 50
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分 库存 10

    resp = _submit(
        client,
        h,
        token="tok-snapshot-1",
        address_id=addr_id,
        buy_now_items=[{"sku_id": p1_sku0, "quantity": 2}, {"sku_id": p2_sku, "quantity": 1}],
        buyer_note="  请包装结实一点  ",
    )
    assert resp.status_code == 201, resp.text
    detail = resp.json()

    assert ORDER_NO_RE.fullmatch(detail["order_no"])
    assert detail["status"] == "pending_payment"
    assert detail["goods_amount"] == 9000 + 1800
    assert detail["shipping_fee"] == 0
    assert detail["payable_amount"] == 10800
    assert detail["paid_amount"] == 0
    assert detail["payment_method"] is None
    assert detail["buyer_note"] == "请包装结实一点"
    assert detail["receiver"] == {
        "name": "星野",
        "phone": "13800001234",
        "province": "上海市",
        "city": "上海市",
        "district": "徐汇区",
        "detail": "某某路 1 号 101 室",
    }
    assert detail["tracking"] is None
    assert detail["refund"] is None
    assert detail["payment"] is None
    assert detail["paid_at"] is None
    assert detail["shipped_at"] is None
    assert detail["cancelled_at"] is None
    assert detail["cancel_reason"] is None
    assert detail["allowed_actions"] == ["pay", "cancel"]
    created = _parse(detail["created_at"])
    expire = _parse(detail["expire_at"])
    server_time = _parse(detail["server_time"])
    assert expire - created == timedelta(minutes=15)
    assert created <= server_time <= expire

    assert detail["items"] == [
        {
            "product_id": t["p1"],
            "sku_id": p1_sku0,
            "title": "星海旅人 星野 亚克力立牌",
            "specs_text": "星野 / 立牌",
            "image_url": "/uploads/test/p1_1.png",
            "product_type": "doujin",
            "sale_mode": "presale",
            "unit_price": 4500,
            "quantity": 2,
            "subtotal": 9000,
            "estimated_ship_at": SHIP_DATE,
        },
        {
            "product_id": t["p2"],
            "sku_id": p2_sku,
            "title": "月下茶会 千夏 圆形吧唧",
            "specs_text": "",
            "image_url": "/uploads/test/p2_1.png",
            "product_type": "official",
            "sale_mode": "in_stock",
            "unit_price": 1800,
            "quantity": 1,
            "subtotal": 1800,
            "estimated_ship_at": None,
        },
    ]

    # 库存已占用，流水已记录
    assert sku_stock(db, p1_sku0) == 48
    assert sku_stock(db, p2_sku) == 9
    order = _order_row(db, detail["order_no"])
    assert order.status == "pending_payment"
    assert order.client_token == "tok-snapshot-1"
    assert order.cancelled_by is None
    items = _order_items(db, order.id)
    assert [(i.sku_id, i.quantity, i.stock_deducted, i.restocked) for i in items] == [
        (p1_sku0, 2, True, False),
        (p2_sku, 1, True, False),
    ]
    logs = _order_logs(db, order.id)
    assert [(l.sku_id, l.type, l.delta, l.stock_after) for l in logs] == [
        (p1_sku0, "order_deduct", -2, 48),
        (p2_sku, "order_deduct", -1, 9),
    ]
    assert all(l.order_id == order.id and l.operator_admin_id is None for l in logs)
    # 销量在支付成功时才累加（目录数据集初始销量 p1=10、p2=100）
    assert product_sales(db, t["p1"]) == 10
    assert product_sales(db, t["p2"]) == 100
    # 立即购买不影响购物车
    assert client.get("/api/v1/cart", headers=h).json()["items"] == []

    # 详情可查
    got = client.get(f"/api/v1/orders/{detail['order_no']}", headers=h)
    assert got.status_code == 200
    assert got.json()["order_no"] == detail["order_no"]
    assert got.json()["status"] == "pending_payment"

    # 不足包邮门槛：运费 800；空白备注归一为 null
    resp = _submit(
        client, h, token="tok-snapshot-2", address_id=addr_id, buy_now_items=[{"sku_id": p2_sku, "quantity": 1}], buyer_note="   "
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["goods_amount"] == 1800
    assert body["shipping_fee"] == 800
    assert body["payable_amount"] == 2600
    assert body["buyer_note"] is None
    assert body["order_no"] != detail["order_no"]


def test_submit_order_from_cart_and_removes_ordered_items(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500
    p1_sku3 = _p1_skus(t)[3]  # 3200
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800

    def add(sku_id, qty=1, headers=None):
        resp = client.post("/api/v1/cart/items", json={"sku_id": sku_id, "quantity": qty}, headers=headers or h)
        assert resp.status_code == 200, resp.text
        return {i["sku_id"]: i for i in resp.json()["items"]}

    by_sku = add(p1_sku0, 1)
    add(p2_sku, 1)
    by_sku = add(p1_sku3, 1)
    client.patch(f"/api/v1/cart/items/{by_sku[p1_sku3]['id']}", json={"selected": False}, headers=h)
    p1_item_id = by_sku[p1_sku0]["id"]
    p2_item_id = by_sku[p2_sku]["id"]
    p3_item_id = by_sku[p1_sku3]["id"]

    # 指定 cart_item_ids 结算：仅移除已下单的条目
    resp = _submit(client, h, token="tok-cart-1", address_id=addr_id, cart_item_ids=[p1_item_id])
    assert resp.status_code == 201, resp.text
    detail = resp.json()
    assert detail["goods_amount"] == 4500
    assert detail["shipping_fee"] == 800
    assert detail["payable_amount"] == 5300
    assert [i["sku_id"] for i in detail["items"]] == [p1_sku0]
    remaining = client.get("/api/v1/cart", headers=h).json()
    assert {i["id"] for i in remaining["items"]} == {p2_item_id, p3_item_id}

    # 不传来源：结算购物车中全部已勾选条目（此时只剩 p2）
    resp = _submit(client, h, token="tok-cart-2", address_id=addr_id)
    assert resp.status_code == 201, resp.text
    detail = resp.json()
    assert [i["sku_id"] for i in detail["items"]] == [p2_sku]
    assert detail["payable_amount"] == 1800 + 800
    remaining = client.get("/api/v1/cart", headers=h).json()
    assert [i["id"] for i in remaining["items"]] == [p3_item_id]  # 未勾选的保留

    # cart_item_ids 传空数组等同于未指定来源（仍走购物车已勾选）
    h2 = setup_buyer(client, "cart-mode@example.com")
    addr2 = make_address(client, h2)["id"]
    add(p2_sku, 2, headers=h2)
    resp = _submit(client, h2, token="tok-cart-3", address_id=addr2, cart_item_ids=[])
    assert resp.status_code == 201, resp.text
    assert resp.json()["items"][0]["quantity"] == 2
    assert client.get("/api/v1/cart", headers=h2).json()["items"] == []

    # 购物车没有已勾选条目 → 422
    resp = _submit(client, h2, token="tok-cart-4", address_id=addr2)
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"

    # 立即购买不删除购物车中的同 SKU 条目
    add(p2_sku, 1, headers=h2)
    resp = _submit(
        client, h2, token="tok-cart-5", address_id=addr2, buy_now_items=[{"sku_id": p2_sku, "quantity": 1}]
    )
    assert resp.status_code == 201, resp.text
    assert len(client.get("/api/v1/cart", headers=h2).json()["items"]) == 1


def test_submit_order_idempotency(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 库存 50

    body = {
        "address_id": addr_id,
        "buy_now_items": [{"sku_id": p1_sku0, "quantity": 1}],
    }
    first = _submit(client, h, token="idem-token", **body)
    assert first.status_code == 201, first.text
    order_no = first.json()["order_no"]
    assert sku_stock(db, p1_sku0) == 49

    # 同 token 重复提交 → 200，返回同一订单，不重复扣库
    replay = _submit(client, h, token="idem-token", **body)
    assert replay.status_code == 200, replay.text
    assert replay.json()["order_no"] == order_no
    assert sku_stock(db, p1_sku0) == 49
    assert _count_orders(db) == 1
    assert len(_order_logs(db, _order_row(db, order_no).id)) == 1

    # 同 token 但参数不同 → 仍返回原订单
    replay = _submit(
        client, h, token="idem-token", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 3}]
    )
    assert replay.status_code == 200
    assert replay.json()["order_no"] == order_no
    assert replay.json()["items"][0]["quantity"] == 1

    # 不同 token → 新订单
    second = _submit(client, h, token="idem-token-2", **body)
    assert second.status_code == 201
    assert second.json()["order_no"] != order_no
    assert _count_orders(db) == 2
    assert sku_stock(db, p1_sku0) == 48

    # 幂等命中已取消订单：原样返回
    client.post(f"/api/v1/orders/{order_no}/cancel", headers=h)
    replay = _submit(client, h, token="idem-token", **body)
    assert replay.status_code == 200
    assert replay.json()["order_no"] == order_no
    assert replay.json()["status"] == "cancelled"
    assert sku_stock(db, p1_sku0) == 49


def test_submit_order_errors_do_not_leave_partial_state(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500 库存 50
    p1_sku3 = _p1_skus(t)[3]  # 3200 库存 30
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 库存 10
    p4_sku = sku_ids_of(db, t["p4"])[0]  # 草稿

    # 数量 / 令牌 / 地址校验
    assert _submit(client, h, token="", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]).status_code == 422
    assert _submit(client, h, token="x" * 65, address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}]).status_code == 422
    assert client.post("/api/v1/orders", json={"address_id": addr_id, "buy_now_items": [{"sku_id": p1_sku0, "quantity": 1}]}, headers=h).status_code == 422
    assert client.post("/api/v1/orders", json={"client_token": "no-addr", "buy_now_items": [{"sku_id": p1_sku0, "quantity": 1}]}, headers=h).status_code == 422
    assert _submit(client, h, token="bad-qty", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 0}]).status_code == 422
    assert _submit(client, h, token="bad-qty2", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 100}]).status_code == 422
    assert _submit(client, h, token="bad-note", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}], buyer_note="x" * 201).status_code == 422

    other_h = setup_buyer(client, "error-other@example.com")
    resp = _submit(client, other_h, token="other-addr", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}])
    assert resp.status_code == 404 and resp.json()["code"] == "ADDRESS_NOT_FOUND"

    resp = _submit(client, h, token="draft-sku", address_id=addr_id, buy_now_items=[{"sku_id": p4_sku, "quantity": 1}])
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"

    resp = _submit(client, h, token="missing-sku", address_id=addr_id, buy_now_items=[{"sku_id": 999999, "quantity": 1}])
    assert resp.status_code == 404 and resp.json()["code"] == "SKU_NOT_FOUND"

    # 多行中任一行库存不足 → 整单失败，已校验通过的 SKU 也不扣减
    resp = _submit(
        client,
        h,
        token="oob-1",
        address_id=addr_id,
        buy_now_items=[{"sku_id": p1_sku0, "quantity": 1}, {"sku_id": p1_sku3, "quantity": 31}],
    )
    assert resp.status_code == 409
    body = resp.json()
    assert body["code"] == "SKU_OUT_OF_STOCK"
    assert body["details"] == [
        {"sku_id": p1_sku3, "product_id": t["p1"], "title": "星海旅人 星野 亚克力立牌", "available": 30, "requested": 31}
    ]
    assert _count_orders(db) == 0
    assert sku_stock(db, p1_sku0) == 50
    assert sku_stock(db, p1_sku3) == 30
    assert db.scalar(select(func.count(InventoryLog.id))) == 0

    # 购物车中商品下架后提交失败
    client.post("/api/v1/cart/items", json={"sku_id": p2_sku, "quantity": 1}, headers=h)
    client.patch(f"/api/v1/admin/products/{t['p2']}/status", json={"status": "off_sale"}, headers=admin_h)
    resp = _submit(client, h, token="off-sale", address_id=addr_id)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    assert _count_orders(db) == 0
    assert sku_stock(db, p1_sku0) == 50

    # 失败不消耗幂等令牌：下架恢复后同 token 可正常下单
    client.patch(f"/api/v1/admin/products/{t['p2']}/status", json={"status": "on_sale"}, headers=admin_h)
    ok = _submit(client, h, token="off-sale", address_id=addr_id)
    assert ok.status_code == 201, ok.text
    assert ok.json()["items"][0]["sku_id"] == p2_sku
    assert sku_stock(db, p2_sku) == 9


def test_submit_order_unlimited_stock(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    product = create_product(
        client,
        admin_h,
        title="不限库存预售挂件",
        category_id=t["stand"],
        sale_mode="presale",
        presale_end_at=PRESALE_END_AT,
        estimated_ship_at=SHIP_DATE,
        skus=[{"price": 2000, "stock": 0, "unlimited_stock": True}],
        status="on_sale",
    )
    sku_id = product["skus"][0]["id"]

    resp = _submit(
        client, h, token="unlimited-1", address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": 5}]
    )
    assert resp.status_code == 201, resp.text
    detail = resp.json()
    assert detail["goods_amount"] == 10000
    assert detail["shipping_fee"] == 0  # 10000 ≥ 9900
    order = _order_row(db, detail["order_no"])
    [item] = _order_items(db, order.id)
    assert item.stock_deducted is False and item.restocked is False
    # 不扣减、不写流水
    assert sku_stock(db, sku_id) == 0
    assert _order_logs(db, order.id) == []

    # 取消不回补、不写流水
    resp = client.post(f"/api/v1/orders/{detail['order_no']}/cancel", headers=h)
    assert resp.status_code == 200
    assert resp.json()["status"] == "cancelled"
    assert sku_stock(db, sku_id) == 0
    assert _order_logs(db, order.id) == []
    assert _order_items(db, order.id)[0].restocked is False

    # 支付累加销量，库存仍不变
    order_no, paid = _make_paid_order(client, h, addr_id, sku_id, token="unlimited-2", qty=3)
    assert paid["status"] == "paid"
    assert sku_stock(db, sku_id) == 0
    assert product_sales(db, product["id"]) == 3


# --------------------------------------------------------------------------
# 支付 / 取消 / 收货 / 退款
# --------------------------------------------------------------------------
def test_pay_order(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800

    resp = _submit(
        client,
        h,
        token="pay-1",
        address_id=addr_id,
        buy_now_items=[{"sku_id": p1_sku0, "quantity": 2}, {"sku_id": p2_sku, "quantity": 1}],
    )
    assert resp.status_code == 201, resp.text
    order_no = resp.json()["order_no"]

    # 未登录不可支付
    assert client.post(f"/api/v1/orders/{order_no}/pay").status_code == 401

    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "paid"
    assert detail["paid_amount"] == 10800
    assert detail["payable_amount"] == 10800
    assert detail["payment_method"] == "mock"
    assert detail["paid_at"] is not None
    assert detail["allowed_actions"] == ["apply_refund"]
    assert detail["refund"] is None
    payment = detail["payment"]
    assert payment is not None
    assert PAYMENT_NO_RE.fullmatch(payment["payment_no"])
    assert TRANSACTION_ID_RE.fullmatch(payment["transaction_id"])
    assert payment["method"] == "mock"
    assert payment["status"] == "success"
    assert payment["paid_at"] is not None

    # 销量累加（目录数据集初始销量 p1=10、p2=100）
    assert product_sales(db, t["p1"]) == 12
    assert product_sales(db, t["p2"]) == 101
    order = _order_row(db, order_no)
    assert order.status == "paid" and order.paid_at is not None and order.paid_amount == 10800
    assert _count_payments(db) == 1
    assert sku_stock(db, p1_sku0) == 48  # 支付不再动库存

    # 重复支付 → 409，且不会重复写支付单 / 累加销量
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=h)
    assert resp.status_code == 409
    assert resp.json()["code"] == "ORDER_ALREADY_PAID"
    assert _count_payments(db) == 1
    assert product_sales(db, t["p1"]) == 12

    # 他人 / 不存在 / 未登录
    other_h = setup_buyer(client, "pay-other@example.com")
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=other_h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"
    resp = client.post("/api/v1/orders/AC000000000000000000/pay", headers=h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"

    # 已取消订单不可支付
    resp = _submit(client, h, token="pay-2", address_id=addr_id, buy_now_items=[{"sku_id": p2_sku, "quantity": 1}])
    cancelled_no = resp.json()["order_no"]
    client.post(f"/api/v1/orders/{cancelled_no}/cancel", headers=h)
    resp = client.post(f"/api/v1/orders/{cancelled_no}/pay", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert _count_payments(db) == 1

    # 列表 / 详情反映支付结果
    listing = client.get("/api/v1/orders", params={"status": "paid"}, headers=h).json()
    assert listing["total"] == 1
    row = listing["items"][0]
    assert row["order_no"] == order_no and row["paid_amount"] == 10800
    assert row["allowed_actions"] == ["apply_refund"]
    assert client.get(f"/api/v1/orders/{order_no}", headers=h).json()["status"] == "paid"


def test_pay_expired_order_closes_and_restocks(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 库存 50

    resp = _submit(client, h, token="expire-1", address_id=addr_id, buy_now_items=[{"sku_id": p1_sku0, "quantity": 5}])
    assert resp.status_code == 201
    order_no = resp.json()["order_no"]
    assert sku_stock(db, p1_sku0) == 45

    # 模拟已过支付截止时间（定时任务尚未扫描）
    set_order_fields(db, order_no, expire_at=utcnow() - timedelta(minutes=1))

    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=h)
    assert resp.status_code == 409
    assert resp.json()["code"] == "ORDER_EXPIRED"

    order = _order_row(db, order_no)
    assert order.status == "cancelled"
    assert order.cancelled_by == "system"
    assert order.cancel_reason == "超时未支付"
    assert order.cancelled_at is not None
    assert order.paid_at is None
    assert _count_payments(db) == 0
    # 库存已回补，并记录释放流水
    assert sku_stock(db, p1_sku0) == 50
    items = _order_items(db, order.id)
    assert items[0].restocked is True
    logs = _order_logs(db, order.id)
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -5, 45),
        ("order_release", 5, 50),
    ]
    assert logs[1].type == InventoryLogType.ORDER_RELEASE.value
    # 销量不受影响（初始 10）
    assert product_sales(db, t["p1"]) == 10

    detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert detail["status"] == "cancelled"
    assert detail["cancel_reason"] == "超时未支付"
    assert detail["cancelled_at"] is not None
    assert detail["allowed_actions"] == []
    assert detail["payment"] is None

    # 关闭后再次支付 → 非待支付
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"


def test_cancel_order(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 库存 50
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 库存 10

    def make_order(token: str, sku_id: int, qty: int = 1):
        resp = _submit(client, h, token=token, address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": qty}])
        assert resp.status_code == 201, resp.text
        return resp.json()["order_no"]

    # 1) 带原因取消
    order_no = make_order("cancel-1", p1_sku0, 2)
    assert sku_stock(db, p1_sku0) == 48
    resp = client.post(f"/api/v1/orders/{order_no}/cancel", json={"reason": "拍错了"}, headers=h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "cancelled"
    assert detail["cancel_reason"] == "拍错了"
    assert detail["cancelled_at"] is not None
    assert detail["allowed_actions"] == []
    order = _order_row(db, order_no)
    assert order.cancelled_by == "user"
    assert sku_stock(db, p1_sku0) == 50
    assert [(l.type, l.delta, l.stock_after) for l in _order_logs(db, order.id)] == [
        ("order_deduct", -2, 48),
        ("order_release", 2, 50),
    ]
    assert _order_items(db, order.id)[0].restocked is True

    # 重复取消 → 409
    resp = client.post(f"/api/v1/orders/{order_no}/cancel", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 2) 不传请求体取消（默认原因）
    order_no = make_order("cancel-2", p2_sku, 1)
    resp = client.post(f"/api/v1/orders/{order_no}/cancel", headers=h)
    assert resp.status_code == 200, resp.text
    assert resp.json()["cancel_reason"] == "买家取消"
    assert _order_row(db, order_no).cancelled_by == "user"
    assert sku_stock(db, p2_sku) == 10

    # 3) 原因超长 → 422
    order_no = make_order("cancel-3", p2_sku, 1)
    resp = client.post(f"/api/v1/orders/{order_no}/cancel", json={"reason": "x" * 201}, headers=h)
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"
    client.post(f"/api/v1/orders/{order_no}/cancel", headers=h)

    # 4) 已过期但未被扫描：按超时关闭处理并返回成功
    order_no = make_order("cancel-4", p1_sku0, 3)
    assert sku_stock(db, p1_sku0) == 47
    set_order_fields(db, order_no, expire_at=utcnow() - timedelta(seconds=5))
    resp = client.post(f"/api/v1/orders/{order_no}/cancel", json={"reason": "不想买了"}, headers=h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "cancelled"
    assert detail["cancel_reason"] == "超时未支付"
    assert _order_row(db, order_no).cancelled_by == "system"
    assert sku_stock(db, p1_sku0) == 50
    assert _order_logs(db, _order_row(db, order_no).id)[-1].type == "order_release"

    # 5) 已支付订单不可取消
    paid_no, _ = _make_paid_order(client, h, addr_id, p2_sku, token="cancel-paid")
    resp = client.post(f"/api/v1/orders/{paid_no}/cancel", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 6) 他人订单 / 不存在 → 404
    other_h = setup_buyer(client, "cancel-other@example.com")
    resp = client.post(f"/api/v1/orders/{paid_no}/cancel", headers=other_h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"
    resp = client.post("/api/v1/orders/AC000000000000000000/cancel", headers=h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"
    # 未登录
    assert client.post(f"/api/v1/orders/{paid_no}/cancel").status_code == 401


def test_confirm_receipt(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p2_sku = sku_ids_of(db, t["p2"])[0]

    order_no, _ = _make_paid_order(client, h, addr_id, p2_sku, token="receipt-1")
    # 待发货时不可确认收货
    resp = client.post(f"/api/v1/orders/{order_no}/confirm-receipt", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 模拟运营发货
    shipped_at = utcnow() - timedelta(hours=1)
    set_order_fields(
        db, order_no, status="shipped", shipped_at=shipped_at, tracking_company="顺丰速运", tracking_no="SF1234567890"
    )
    detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert detail["status"] == "shipped"
    assert detail["tracking"]["company"] == "顺丰速运"
    assert detail["tracking"]["tracking_no"] == "SF1234567890"
    assert detail["tracking"]["shipped_at"] is not None
    assert detail["allowed_actions"] == ["confirm_receipt"]
    assert detail["refund"] is None

    # 他人不可确认
    other_h = setup_buyer(client, "receipt-other@example.com")
    assert client.post(f"/api/v1/orders/{order_no}/confirm-receipt", headers=other_h).status_code == 404

    resp = client.post(f"/api/v1/orders/{order_no}/confirm-receipt", headers=h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "completed"
    assert detail["completed_at"] is not None
    assert detail["tracking"]["tracking_no"] == "SF1234567890"
    assert detail["allowed_actions"] == []
    assert _order_row(db, order_no).completed_at is not None

    # 终态不可重复确认
    resp = client.post(f"/api/v1/orders/{order_no}/confirm-receipt", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert client.post(f"/api/v1/orders/{order_no}/confirm-receipt").status_code == 401


def test_refund_application_flow(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800

    # 待支付订单不可申请退款
    pending = _submit(client, h, token="refund-pending", address_id=addr_id, buy_now_items=[{"sku_id": p2_sku, "quantity": 1}])
    pending_no = pending.json()["order_no"]
    resp = client.post(f"/api/v1/orders/{pending_no}/refund", json={"reason": "不想等了"}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    order_no, _ = _make_paid_order(client, h, addr_id, p2_sku, token="refund-paid")
    url = f"/api/v1/orders/{order_no}/refund"

    # 原因校验
    assert client.post(url, json={}, headers=h).status_code == 422
    assert client.post(url, json={"reason": "   "}, headers=h).status_code == 422
    assert client.post(url, json={"reason": "x" * 201}, headers=h).status_code == 422
    assert client.post(url, headers=h).status_code == 422
    assert client.post(url, json={"reason": "不想等了"}, headers=setup_buyer(client, "refund-other@example.com")).status_code == 404

    # 提交退款申请
    resp = client.post(url, json={"reason": " 不想等了 "}, headers=h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "paid"  # 订单状态仍为待发货
    assert detail["refund"]["status"] == "requested"
    assert detail["refund"]["reason"] == "不想等了"
    assert detail["refund"]["reject_reason"] is None
    assert detail["refund"]["amount"] == 0
    assert detail["refund"]["requested_at"] is not None
    assert detail["refund"]["reviewed_at"] is None
    assert detail["refund"]["refunded_at"] is None
    assert detail["allowed_actions"] == []

    # 重复申请 → 409
    resp = client.post(url, json={"reason": "再退一次"}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "REFUND_ALREADY_REQUESTED"

    # 模拟运营拒绝 → 可重新申请，旧的拒绝信息被清空
    set_order_fields(
        db, order_no, refund_status="rejected", refund_reject_reason="已进入打包流程", refund_reviewed_at=utcnow()
    )
    detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert detail["refund"]["status"] == "rejected"
    assert detail["refund"]["reject_reason"] == "已进入打包流程"
    assert detail["refund"]["reviewed_at"] is not None
    assert detail["allowed_actions"] == ["apply_refund"]

    resp = client.post(url, json={"reason": "还是想退"}, headers=h)
    assert resp.status_code == 200, resp.text
    refund = resp.json()["refund"]
    assert refund["status"] == "requested"
    assert refund["reason"] == "还是想退"
    assert refund["reject_reason"] is None
    assert refund["reviewed_at"] is None

    # 模拟运营通过：订单已退款终态，支付单同步为 refunded
    order = _order_row(db, order_no)
    order.payments[0].status = "refunded"
    db.commit()
    set_order_fields(
        db,
        order_no,
        status="refunded",
        refund_status="completed",
        refund_amount=order.payable_amount,
        refund_reviewed_at=utcnow(),
        refunded_at=utcnow(),
    )
    detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert detail["status"] == "refunded"
    assert detail["refund"]["status"] == "completed"
    assert detail["refund"]["amount"] == 2600
    assert detail["refund"]["refunded_at"] is not None
    assert detail["payment"]["status"] == "refunded"
    assert detail["allowed_actions"] == []

    resp = client.post(url, json={"reason": "再退一次"}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "REFUND_NOT_ALLOWED"


# --------------------------------------------------------------------------
# 订单列表 / 详情 / 超时扫描任务
# --------------------------------------------------------------------------
def test_order_list_filters_pagination_and_lazy_expiry(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 4500 库存 50
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 库存 10

    def pending(token: str, sku_id: int = p2_sku, qty: int = 1):
        resp = _submit(client, h, token=token, address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": qty}])
        assert resp.status_code == 201, resp.text
        return resp.json()["order_no"]

    # O1 待支付；O2 已支付；O3 已取消；O4 已发货；O5 已退款；O6 已完成
    o1 = pending("list-1")
    o2, _ = _make_paid_order(client, h, addr_id, p2_sku, token="list-2")
    o3 = pending("list-3")
    assert client.post(f"/api/v1/orders/{o3}/cancel", headers=h).status_code == 200
    o4, _ = _make_paid_order(client, h, addr_id, p2_sku, token="list-4")
    set_order_fields(db, o4, status="shipped", shipped_at=utcnow(), tracking_company="中通快递", tracking_no="ZT001")
    o5, _ = _make_paid_order(client, h, addr_id, p2_sku, token="list-5")
    set_order_fields(
        db, o5, status="refunded", refund_status="completed", refund_amount=2600, refunded_at=utcnow()
    )
    o6, _ = _make_paid_order(client, h, addr_id, p2_sku, token="list-6")
    set_order_fields(db, o6, status="completed", completed_at=utcnow())

    def list_orders(**params):
        resp = client.get("/api/v1/orders", params=params, headers=h)
        assert resp.status_code == 200, resp.text
        return resp.json()

    everything = list_orders()
    assert everything["total"] == 6
    assert len(everything["items"]) == 6
    assert everything["page"] == 1 and everything["page_size"] == 20
    assert [r["order_no"] for r in everything["items"]] == [o6, o5, o4, o3, o2, o1]  # 最新下单在前

    rows = {r["order_no"]: r for r in everything["items"]}
    assert rows[o1]["status"] == "pending_payment" and rows[o1]["allowed_actions"] == ["pay", "cancel"]
    assert rows[o2]["status"] == "paid" and rows[o2]["allowed_actions"] == ["apply_refund"]
    assert rows[o2]["paid_amount"] == 2600
    assert rows[o3]["status"] == "cancelled" and rows[o3]["allowed_actions"] == []
    assert rows[o4]["allowed_actions"] == ["confirm_receipt"]
    assert rows[o5]["status"] == "refunded" and rows[o5]["refund_status"] == "completed"
    assert rows[o6]["status"] == "completed"
    row = rows[o2]
    assert row["item_count"] == 1
    assert row["items_preview"] == [
        {
            "title": "月下茶会 千夏 圆形吧唧",
            "specs_text": "",
            "image_url": "/uploads/test/p2_1.png",
            "quantity": 1,
        }
    ]
    assert row["payable_amount"] == 2600
    assert row["created_at"].endswith("Z")

    # 状态筛选
    assert [r["order_no"] for r in list_orders(status="pending_payment")["items"]] == [o1]
    assert [r["order_no"] for r in list_orders(status="paid")["items"]] == [o2]
    assert [r["order_no"] for r in list_orders(status="shipped")["items"]] == [o4]
    assert [r["order_no"] for r in list_orders(status="completed")["items"]] == [o6]
    # 已取消与已退款合并为 closed 查询
    closed = list_orders(status="closed")
    assert closed["total"] == 2
    assert {r["order_no"] for r in closed["items"]} == {o3, o5}
    assert list_orders(status="all")["total"] == 6

    # 非法状态
    resp = client.get("/api/v1/orders", params={"status": "unknown"}, headers=h)
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"

    # 分页
    page1 = list_orders(page=1, page_size=2)
    page2 = list_orders(page=2, page_size=2)
    page4 = list_orders(page=4, page_size=2)
    assert page1["total"] == 6 and page1["page_size"] == 2
    assert len(page1["items"]) == 2 and len(page2["items"]) == 2
    assert {r["order_no"] for r in page1["items"]}.isdisjoint({r["order_no"] for r in page2["items"]})
    assert page4["items"] == [] and page4["total"] == 6
    assert client.get("/api/v1/orders", params={"page_size": 101}, headers=h).status_code == 422
    assert client.get("/api/v1/orders", params={"page": 0}, headers=h).status_code == 422

    # 多明细订单：items_preview 最多 2 条，item_count 为商品总件数
    resp = _submit(
        client,
        h,
        token="list-multi",
        address_id=addr_id,
        buy_now_items=[
            {"sku_id": _p1_skus(t)[0], "quantity": 2},
            {"sku_id": _p1_skus(t)[1], "quantity": 3},
            {"sku_id": _p1_skus(t)[2], "quantity": 1},
        ],
    )
    assert resp.status_code == 201, resp.text
    o7 = resp.json()["order_no"]
    row = next(r for r in list_orders()["items"] if r["order_no"] == o7)
    assert row["item_count"] == 6
    assert len(row["items_preview"]) == 2
    assert [p["quantity"] for p in row["items_preview"]] == [2, 3]

    # 详情：他人与不存在均 404
    other_h = setup_buyer(client, "list-other@example.com")
    resp = client.get(f"/api/v1/orders/{o1}", headers=other_h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"
    resp = client.get("/api/v1/orders/AC000000000000000000", headers=h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"
    assert client.get("/api/v1/orders", headers=other_h).json()["total"] == 0
    assert client.get("/api/v1/orders").status_code == 401
    assert client.get(f"/api/v1/orders/{o1}").status_code == 401

    # 列表懒关闭过期订单：O8 超时后不再出现在“待支付”，状态变 cancelled 且库存回补
    before_stock = sku_stock(db, p2_sku)
    o8 = pending("list-8", sku_id=p2_sku, qty=2)
    assert sku_stock(db, p2_sku) == before_stock - 2
    set_order_fields(db, o8, expire_at=utcnow() - timedelta(minutes=1))
    pending_list = list_orders(status="pending_payment")
    assert o8 not in [r["order_no"] for r in pending_list["items"]]
    order8 = _order_row(db, o8)
    assert order8.status == "cancelled" and order8.cancelled_by == "system"
    assert sku_stock(db, p2_sku) == before_stock
    detail = client.get(f"/api/v1/orders/{o8}", headers=h).json()
    assert detail["status"] == "cancelled" and detail["cancel_reason"] == "超时未支付"


def test_close_expired_orders_task(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    p1_sku0 = _p1_skus(t)[0]  # 库存 50
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 库存 10
    h2 = setup_buyer(client, "task-other@example.com")
    addr2 = make_address(client, h2)["id"]

    def make(headers, address_id, token, sku_id, qty):
        resp = _submit(client, headers, token=token, address_id=address_id, buy_now_items=[{"sku_id": sku_id, "quantity": qty}])
        assert resp.status_code == 201, resp.text
        return resp.json()["order_no"]

    a1 = make(h, addr_id, "task-a1", p1_sku0, 2)
    a2 = make(h, addr_id, "task-a2", p2_sku, 3)
    b1 = make(h2, addr2, "task-b1", p1_sku0, 4)
    alive = make(h, addr_id, "task-alive", p2_sku, 1)  # 未过期，不应被关闭
    assert sku_stock(db, p1_sku0) == 44
    assert sku_stock(db, p2_sku) == 6

    past = utcnow() - timedelta(minutes=1)
    for order_no in (a1, a2, b1):
        set_order_fields(db, order_no, expire_at=past)

    # 指定用户：只关闭该用户的过期订单
    closed = order_service.close_expired_orders(db, user_id=1)
    assert closed == 2
    assert _order_row(db, a1).status == "cancelled"
    assert _order_row(db, a2).status == "cancelled"
    assert _order_row(db, b1).status == "pending_payment"
    assert _order_row(db, alive).status == "pending_payment"
    assert sku_stock(db, p1_sku0) == 46  # a1 回补 2
    assert sku_stock(db, p2_sku) == 9  # a2 回补 3

    # 全量扫描：关闭剩余过期订单；重复执行幂等
    closed = order_service.close_expired_orders(db)
    assert closed == 1
    assert _order_row(db, b1).status == "cancelled"
    assert _order_row(db, b1).cancelled_by == "system"
    assert _order_row(db, b1).cancel_reason == "超时未支付"
    assert sku_stock(db, p1_sku0) == 50
    assert _order_row(db, alive).status == "pending_payment"
    assert order_service.close_expired_orders(db) == 0
    assert sku_stock(db, p1_sku0) == 50

    # 每笔订单各写一条释放流水，且只回补一次
    expected_stock_after = {a1: 46, a2: 9, b1: 50}
    for order_no, qty in ((a1, 2), (a2, 3), (b1, 4)):
        order = _order_row(db, order_no)
        release_logs = [l for l in _order_logs(db, order.id) if l.type == "order_release"]
        assert [(l.delta, l.stock_after) for l in release_logs] == [(qty, expected_stock_after[order_no])]
        assert all(i.restocked for i in _order_items(db, order.id))

    # 未过期订单不受影响
    assert sku_stock(db, p2_sku) == 9  # 只剩 alive 占用 1 件
    detail = client.get(f"/api/v1/orders/{alive}", headers=h).json()
    assert detail["status"] == "pending_payment" and detail["allowed_actions"] == ["pay", "cancel"]


def test_orders_reject_admin_token(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog, db)
    # 后台令牌访问前台订单 / 购物车 / 地址接口一律 401
    for method, path in (
        ("get", "/api/v1/orders"),
        ("post", "/api/v1/orders/preview"),
        ("get", "/api/v1/cart"),
        ("get", "/api/v1/addresses"),
    ):
        resp = getattr(client, method)(path, headers=admin_h, **({"json": {}} if method == "post" else {}))
        assert resp.status_code == 401, (path, resp.text)
        assert resp.json()["code"] == "AUTH_UNAUTHORIZED"

def test_presale_ended_blocks_preview_and_submit(client, catalog, db):
    t, _admin_h, h, addr_id = _ctx(client, catalog, db)
    sku_id = _p1_skus(t)[0]

    # 截单前：加购并创建一笔待支付订单
    add = client.post("/api/v1/cart/items", json={"sku_id": sku_id, "quantity": 1}, headers=h)
    assert add.status_code == 200, add.text
    created = _submit(
        client, h, token="presale-before", address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": 1}]
    )
    assert created.status_code == 201, created.text
    order_no = created.json()["order_no"]

    # 到达截单时刻（读时派生，不改商品状态）
    product = db.get(Product, t["p1"])
    product.presale_end_at = utcnow() - timedelta(minutes=1)
    db.commit()
    detail = client.get(f"/api/v1/products/{t['p1']}").json()
    assert detail["presale_ended"] is True

    # 试算：立即购买与购物车两种来源均返回 409 PRESALE_ENDED
    resp = _preview(client, h, address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": 1}])
    assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED"
    details = resp.json()["details"]
    assert len(details) == 1
    assert details[0]["sku_id"] == sku_id and details[0]["presale_end_at"].endswith("Z")
    assert set(details[0].keys()) == {"sku_id", "presale_end_at"}

    resp = _preview(client, h, address_id=addr_id)
    assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED"

    # 提交订单同样拒绝：不产生订单、不消耗幂等令牌、不删购物车项、不占用库存
    count_before = _count_orders(db)
    resp = _submit(
        client, h, token="presale-ended", address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": 1}]
    )
    assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED"
    resp = _submit(client, h, token="presale-ended-cart", address_id=addr_id)
    assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED"
    assert _count_orders(db) == count_before
    assert sku_stock(db, sku_id) == 49  # 仅截单前那笔订单占用 1 件
    cart = client.get("/api/v1/cart", headers=h).json()
    assert len(cart["items"]) == 1 and cart["items"][0]["invalid_reason"] == "presale_ended"

    # 截单前已提交但未付款的订单：仍可正常支付，不因截单提前关闭
    paid = client.post(f"/api/v1/orders/{order_no}/pay", headers=h)
    assert paid.status_code == 200 and paid.json()["status"] == "paid"

    # 延长截单时间后恢复购买；失败请求未消耗的 client_token 可复用
    product = db.get(Product, t["p1"])
    product.presale_end_at = utcnow() + timedelta(days=1)
    db.commit()
    resp = _preview(client, h, address_id=addr_id, buy_now_items=[{"sku_id": sku_id, "quantity": 1}])
    assert resp.status_code == 200, resp.text
    resp = _submit(client, h, token="presale-ended-cart", address_id=addr_id)
    assert resp.status_code == 201, resp.text
    assert resp.json()["items"][0]["sku_id"] == sku_id
