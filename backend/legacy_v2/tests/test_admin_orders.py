from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.timeutil import utcnow
from app.models.admin import AdminAuditLog, AdminUser
from app.models.trade import InventoryLog, Order, OrderItem
from tests.helpers import (
    OPERATOR_PASSWORD,
    create_admin,
    login_admin,
    login_user,
    make_address,
    product_sales,
    register_user,
    set_order_fields,
    setup_buyer,
    sku_ids_of,
    sku_stock,
)


# --------------------------------------------------------------------------
# 测试工具
# --------------------------------------------------------------------------
def _p1_skus(t) -> list[int]:
    return [s["id"] for s in t["p1_skus"]]


def _p2_sku(db, t) -> int:
    return sku_ids_of(db, t["p2"])[0]


def _ctx(client, catalog, email: str = "buyer@example.com") -> tuple[dict, dict, dict, int]:
    """目录数据 + 管理员令牌 + 已登录买家（一条默认地址），返回 (t, admin_h, buyer_h, address_id)。"""
    t, admin_h = catalog
    h = setup_buyer(client, email)
    addr = make_address(client, h)
    return t, admin_h, h, addr["id"]


def _submit_order(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    resp = client.post(
        "/api/v1/orders",
        json={"client_token": token, "address_id": address_id, "buy_now_items": [{"sku_id": sku_id, "quantity": qty}]},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["order_no"]


def _paid_order(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    order_no = _submit_order(client, headers, address_id, sku_id, token, qty)
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=headers)
    assert resp.status_code == 200, resp.text
    return order_no


def _apply_refund(client, headers, order_no: str, reason: str = "不想等了"):
    return client.post(f"/api/v1/orders/{order_no}/refund", json={"reason": reason}, headers=headers)


def _ship(client, admin_h, order_no: str, company: str = "顺丰速运", tracking_no: str = "SF-100"):
    return client.post(
        f"/api/v1/admin/orders/{order_no}/ship",
        json={"tracking_company": company, "tracking_no": tracking_no},
        headers=admin_h,
    )


def _admin_detail(client, admin_h, order_no: str) -> dict:
    resp = client.get(f"/api/v1/admin/orders/{order_no}", headers=admin_h)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _admin_list(client, admin_h, **params) -> dict:
    resp = client.get("/api/v1/admin/orders", params=params, headers=admin_h)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _order_nos(client, admin_h, **params) -> set[str]:
    body = _admin_list(client, admin_h, page_size=100, **params)
    return {item["order_no"] for item in body["items"]}


def _audit_rows(db, action: str) -> list[AdminAuditLog]:
    db.expire_all()
    return list(
        db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == action).order_by(AdminAuditLog.id)).all()
    )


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


def _admin_id(db, username: str = "admin") -> int:
    db.expire_all()
    return int(db.scalar(select(AdminUser.id).where(AdminUser.username == username)))


def _seed_orders(client, catalog, db):
    """构造覆盖各状态与各筛选维度的 8 笔订单（买家 1 七笔，买家 2 一笔）。"""
    t, admin_h = catalog
    p1s = _p1_skus(t)
    p2 = _p2_sku(db, t)

    h = setup_buyer(client, "buyer@example.com")
    addr_id = make_address(client, h)["id"]

    out: dict[str, str] = {}
    out["pending"] = _submit_order(client, h, addr_id, p2, "seed-pending", qty=2)
    out["paid"] = _paid_order(client, h, addr_id, p1s[0], "seed-paid", qty=1)
    out["refund_req"] = _paid_order(client, h, addr_id, p2, "seed-refund-req", qty=1)
    assert _apply_refund(client, h, out["refund_req"], "不想等了").status_code == 200

    out["completed"] = _paid_order(client, h, addr_id, p1s[1], "seed-completed", qty=1)
    assert _ship(client, admin_h, out["completed"], "顺丰速运", "SF-100").status_code == 200
    assert client.post(f"/api/v1/admin/orders/{out['completed']}/complete", headers=admin_h).status_code == 200

    out["shipped"] = _paid_order(client, h, addr_id, p1s[2], "seed-shipped", qty=1)
    assert _ship(client, admin_h, out["shipped"], "中通快递", "ZT200").status_code == 200

    out["cancelled"] = _submit_order(client, h, addr_id, p2, "seed-cancelled", qty=1)
    r = client.post(
        f"/api/v1/admin/orders/{out['cancelled']}/close", json={"reason": "用户要求取消"}, headers=admin_h
    )
    assert r.status_code == 200, r.text

    out["refunded"] = _paid_order(client, h, addr_id, p1s[3], "seed-refunded", qty=1)
    assert _apply_refund(client, h, out["refunded"], "拍错了").status_code == 200
    r = client.post(
        f"/api/v1/admin/orders/{out['refunded']}/refund/approve", json={"restock": True}, headers=admin_h
    )
    assert r.status_code == 200, r.text

    h2 = setup_buyer(client, "buyer2@example.com")
    addr2 = make_address(client, h2, receiver_name="千夏", phone="13900009999")
    out["other_buyer"] = _submit_order(client, h2, addr2["id"], p1s[0], "seed-other", qty=1)

    return out, h, h2, admin_h


# --------------------------------------------------------------------------
# 列表
# --------------------------------------------------------------------------
def test_admin_order_list_states_and_summary(client, catalog, db):
    out, h, _, admin_h = _seed_orders(client, catalog, db)

    body = _admin_list(client, admin_h)
    assert body["total"] == 8 and body["page"] == 1 and body["page_size"] == 20
    assert body["summary"] == {"pending_ship": 2, "refund_requested": 1}

    # 默认按创建时间倒序，最新一笔（买家 2）在最前
    assert body["items"][0]["order_no"] == out["other_buyer"]
    assert len(body["items"]) == 8

    # 列表项字段与 allowed_actions
    by_no = {item["order_no"]: item for item in body["items"]}
    paid_item = by_no[out["paid"]]
    assert paid_item["status"] == "paid" and paid_item["refund_status"] == "none"
    assert paid_item["user"] == {"id": paid_item["user"]["id"], "email": "buyer@example.com", "nickname": "buyer"}
    assert paid_item["items_summary"] == [
        {
            "title": "星海旅人 星野 亚克力立牌",
            "specs_text": "星野 / 立牌",
            "image_url": "/uploads/test/p1_1.png",
            "quantity": 1,
        }
    ]
    assert paid_item["item_count"] == 1
    assert paid_item["payable_amount"] == 4500 + 800
    assert paid_item["paid_amount"] == 4500 + 800
    assert paid_item["created_at"].endswith("Z") and paid_item["paid_at"] is not None
    assert paid_item["allowed_actions"] == ["ship"]

    assert by_no[out["refund_req"]]["allowed_actions"] == ["approve_refund", "reject_refund"]
    assert by_no[out["pending"]]["allowed_actions"] == ["close"]
    assert by_no[out["pending"]]["paid_at"] is None
    assert by_no[out["pending"]]["item_count"] == 2
    assert by_no[out["shipped"]]["allowed_actions"] == ["complete"]
    assert by_no[out["completed"]]["allowed_actions"] == []
    assert by_no[out["cancelled"]]["allowed_actions"] == []
    assert by_no[out["refunded"]]["allowed_actions"] == []
    assert by_no[out["refunded"]]["status"] == "refunded"
    assert by_no[out["refunded"]]["refund_status"] == "completed"
    assert by_no[out["cancelled"]]["refund_status"] == "none"

    # 状态筛选
    assert _order_nos(client, admin_h, status="all") == set(out.values())
    assert _order_nos(client, admin_h, status="pending_payment") == {out["pending"], out["other_buyer"]}
    assert _order_nos(client, admin_h, status="paid") == {out["paid"], out["refund_req"]}
    assert _order_nos(client, admin_h, status="shipped") == {out["shipped"]}
    assert _order_nos(client, admin_h, status="completed") == {out["completed"]}
    assert _order_nos(client, admin_h, status="cancelled") == {out["cancelled"]}
    assert _order_nos(client, admin_h, status="refunded") == {out["refunded"]}
    assert _order_nos(client, admin_h, status="closed") == {out["cancelled"], out["refunded"]}

    # 退款状态筛选
    assert _order_nos(client, admin_h, refund_status="requested") == {out["refund_req"]}
    assert _order_nos(client, admin_h, refund_status="completed") == {out["refunded"]}
    assert _order_nos(client, admin_h, refund_status="rejected") == set()
    assert _order_nos(client, admin_h, refund_status="none") == {
        out["pending"],
        out["paid"],
        out["completed"],
        out["shipped"],
        out["cancelled"],
        out["other_buyer"],
    }
    assert len(_order_nos(client, admin_h, refund_status="all")) == 8

    # 组合筛选：已支付且退款审核中
    filtered = _admin_list(client, admin_h, status="paid", refund_status="requested")
    assert filtered["total"] == 1 and filtered["items"][0]["order_no"] == out["refund_req"]
    # summary 不受筛选条件影响
    assert filtered["summary"] == {"pending_ship": 2, "refund_requested": 1}

    # 非法枚举
    resp = client.get("/api/v1/admin/orders", params={"status": "unknown"}, headers=admin_h)
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"
    resp = client.get(
        "/api/v1/admin/orders", params={"refund_status": "unknown"}, headers=admin_h
    )
    assert resp.status_code == 422


def test_admin_order_list_keyword_time_and_pagination(client, catalog, db):
    out, h, h2, admin_h = _seed_orders(client, catalog, db)

    # 订单号关键词
    assert _order_nos(client, admin_h, keyword=out["paid"]) == {out["paid"]}
    # 收货人姓名 / 手机号关键词
    assert _order_nos(client, admin_h, keyword="千夏") == {out["other_buyer"]}
    assert _order_nos(client, admin_h, keyword="13900009999") == {out["other_buyer"]}
    assert _order_nos(client, admin_h, keyword="1390000") == {out["other_buyer"]}
    # 默认买家收货人“星野”命中其余 7 笔
    assert len(_order_nos(client, admin_h, keyword="星野")) == 7
    assert _order_nos(client, admin_h, keyword="no-such-keyword") == set()

    # 商品名称关键词
    assert _order_nos(client, admin_h, product_keyword="月下茶会") == {
        out["pending"],
        out["refund_req"],
        out["cancelled"],
    }
    assert _order_nos(client, admin_h, product_keyword="并不存在的商品") == set()

    # 买家用户 ID
    buyer1_id = _admin_detail(client, admin_h, out["paid"])["user"]["id"]
    buyer2_id = _admin_detail(client, admin_h, out["other_buyer"])["user"]["id"]
    assert buyer1_id != buyer2_id
    assert len(_order_nos(client, admin_h, user_id=buyer1_id)) == 7
    assert _order_nos(client, admin_h, user_id=buyer2_id) == {out["other_buyer"]}

    # 下单时间范围
    assert len(_order_nos(client, admin_h, created_from="2000-01-01T00:00:00Z", created_to="2099-01-01T00:00:00Z")) == 8
    assert _order_nos(client, admin_h, created_to="2000-01-01T00:00:00Z") == set()
    assert _order_nos(client, admin_h, created_from="2099-01-01T00:00:00Z") == set()
    # 不带时区按 UTC 处理
    assert len(_order_nos(client, admin_h, created_from="2000-01-01T00:00:00")) == 8

    resp = client.get(
        "/api/v1/admin/orders",
        params={"created_from": "2099-01-01T00:00:00Z", "created_to": "2000-01-01T00:00:00Z"},
        headers=admin_h,
    )
    assert resp.status_code == 422 and resp.json()["code"] == "VALIDATION_ERROR"
    assert resp.json()["details"][0]["field"] == "created_to"

    # 分页
    p1 = _admin_list(client, admin_h, page=1, page_size=3)
    p2 = _admin_list(client, admin_h, page=2, page_size=3)
    p3 = _admin_list(client, admin_h, page=3, page_size=3)
    p4 = _admin_list(client, admin_h, page=4, page_size=3)
    assert p1["total"] == p2["total"] == p3["total"] == 8
    assert [len(p["items"]) for p in (p1, p2, p3, p4)] == [3, 3, 2, 0]
    assert p1["page"] == 1 and p2["page"] == 2 and p4["page"] == 4
    seen = [i["order_no"] for p in (p1, p2, p3) for i in p["items"]]
    assert len(seen) == 8 and len(set(seen)) == 8 and seen[0] == out["other_buyer"]
    # 越界分页参数
    assert client.get("/api/v1/admin/orders", params={"page": 0}, headers=admin_h).status_code == 422
    assert client.get("/api/v1/admin/orders", params={"page_size": 101}, headers=admin_h).status_code == 422


def test_admin_order_list_permissions(client, catalog, db):
    out, h, _, admin_h = _seed_orders(client, catalog, db)
    # 未登录
    assert client.get("/api/v1/admin/orders").status_code == 401
    # 买家令牌不能访问后台接口
    resp = client.get("/api/v1/admin/orders", headers=h)
    assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED"
    assert client.get(f"/api/v1/admin/orders/{out['paid']}", headers=h).status_code == 401
    # 运营角色可以查看订单
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    body = _admin_list(client, op)
    assert body["total"] == 8
    detail = _admin_detail(client, op, out["paid"])
    assert detail["order_no"] == out["paid"]


# --------------------------------------------------------------------------
# 详情
# --------------------------------------------------------------------------
def test_admin_order_detail_shape_and_not_found(client, catalog, db):
    t, admin_h = catalog
    p1_skus = _p1_skus(t)
    register_user(client, "buyer@example.com", nickname="小星")
    h = login_user(client, "buyer@example.com")
    addr = make_address(client, h)
    order_no = _paid_order(client, h, addr["id"], p1_skus[0], "detail-1", qty=2)

    detail = _admin_detail(client, admin_h, order_no)
    assert detail["status"] == "paid"
    assert detail["refund_status"] == "none"
    assert detail["goods_amount"] == 9000 and detail["shipping_fee"] == 800
    assert detail["payable_amount"] == 9800 and detail["paid_amount"] == 9800
    assert detail["payment_method"] == "mock"
    assert detail["receiver"] == {
        "name": "星野",
        "phone": "13800001234",
        "province": "上海市",
        "city": "上海市",
        "district": "徐汇区",
        "detail": "某某路 1 号 101 室",
    }
    assert detail["buyer_note"] is None and detail["tracking"] is None and detail["refund"] is None
    assert detail["expire_at"].endswith("Z") and detail["created_at"].endswith("Z")
    assert detail["paid_at"] is not None
    assert detail["shipped_at"] is None and detail["completed_at"] is None and detail["cancelled_at"] is None
    assert detail["cancel_reason"] is None and detail["cancelled_by"] is None
    assert detail["admin_note"] is None

    # 后台专属字段
    assert detail["user"] == {"id": detail["user"]["id"], "email": "buyer@example.com", "nickname": "小星"}
    assert len(detail["payments"]) == 1
    payment = detail["payments"][0]
    assert payment == {
        "payment_no": detail["payment"]["payment_no"],
        "method": "mock",
        "status": "success",
        "amount": 9800,
        "transaction_id": detail["payment"]["transaction_id"],
        "paid_at": detail["paid_at"],
    }
    assert detail["allowed_actions"] == ["ship"]

    # 明细
    assert len(detail["items"]) == 1
    item = detail["items"][0]
    assert item["sku_id"] == p1_skus[0] and item["product_id"] == t["p1"]
    assert item["title"] == "星海旅人 星野 亚克力立牌"
    assert item["specs_text"] == "星野 / 立牌"
    assert item["image_url"] == "/uploads/test/p1_1.png"
    assert item["product_type"] == "doujin" and item["sale_mode"] == "presale"
    assert item["unit_price"] == 4500 and item["quantity"] == 2 and item["subtotal"] == 9000
    assert item["estimated_ship_at"] is not None

    # 不存在
    resp = client.get("/api/v1/admin/orders/AC000000000000000000", headers=admin_h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"


# --------------------------------------------------------------------------
# 发货
# --------------------------------------------------------------------------
def test_admin_ship_order_rules(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    p2 = _p2_sku(db, t)

    # 待支付订单不可发货
    pending = _submit_order(client, h, addr_id, p2, "ship-pending")
    resp = _ship(client, admin_h, pending)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 退款审核中的订单不可发货（仅可审核退款）
    refund_req = _paid_order(client, h, addr_id, p2, "ship-refund-req")
    assert _apply_refund(client, h, refund_req).status_code == 200
    assert _admin_detail(client, admin_h, refund_req)["allowed_actions"] == [
        "approve_refund",
        "reject_refund",
    ]
    resp = _ship(client, admin_h, refund_req)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert "退款" in resp.json()["message"]

    # 参数校验
    order_no = _paid_order(client, h, addr_id, p1_skus[0], "ship-ok")
    url = f"/api/v1/admin/orders/{order_no}/ship"
    for body in (
        {},
        {"tracking_company": "顺丰速运"},
        {"tracking_no": "SF-100"},
        {"tracking_company": "", "tracking_no": "SF-100"},
        {"tracking_company": "顺丰速运", "tracking_no": ""},
        {"tracking_company": "  ", "tracking_no": "SF-100"},
        {"tracking_company": "仓" * 31, "tracking_no": "SF-100"},
        {"tracking_company": "顺丰速运", "tracking_no": "SF 100"},
        {"tracking_company": "顺丰速运", "tracking_no": "SF#100"},
        {"tracking_company": "顺丰速运", "tracking_no": "运单100"},
        {"tracking_company": "顺丰速运", "tracking_no": "1" * 41},
    ):
        r = client.post(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    assert _admin_detail(client, admin_h, order_no)["status"] == "paid"

    # 发货成功（前后空格会被去除）
    resp = client.post(
        url, json={"tracking_company": " 顺丰速运 ", "tracking_no": " SF-123456-A "}, headers=admin_h
    )
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "shipped"
    assert detail["tracking"] == {
        "company": "顺丰速运",
        "tracking_no": "SF-123456-A",
        "shipped_at": detail["shipped_at"],
    }
    assert detail["shipped_at"] is not None and detail["completed_at"] is None
    assert detail["paid_at"] is not None
    assert detail["allowed_actions"] == ["complete"]
    assert _order_row(db, order_no).tracking_no == "SF-123456-A"

    # 审计日志
    logs = _audit_rows(db, "order.ship")
    assert len(logs) == 1
    assert logs[0].target_type == "order" and logs[0].target_id == order_no
    assert logs[0].admin_username == "admin"
    assert logs[0].detail == {"tracking_company": "顺丰速运", "tracking_no": "SF-123456-A"}

    # 重复发货
    resp = _ship(client, admin_h, order_no, "中通快递", "ZT-1")
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert _admin_detail(client, admin_h, order_no)["tracking"]["tracking_no"] == "SF-123456-A"

    # 运营可发货
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    order2 = _paid_order(client, h, addr_id, p1_skus[1], "ship-op")
    resp = _ship(client, op, order2, "圆通速递", "YT-9")
    assert resp.status_code == 200 and resp.json()["status"] == "shipped"
    logs = _audit_rows(db, "order.ship")
    assert [l.admin_username for l in logs] == ["admin", "operator"]

    # 买家令牌不可调用
    resp = _ship(client, h, order2)
    assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED"

    # 不存在的订单
    resp = _ship(client, admin_h, "AC000000000000000000")
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"


# --------------------------------------------------------------------------
# 退款审核
# --------------------------------------------------------------------------
def test_admin_approve_refund_restock_sales_rollback(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    sku_id = p1_skus[0]  # 4500 分 库存 50 初始销量 10
    order_no = _paid_order(client, h, addr_id, sku_id, "refund-ok", qty=2)
    # 9000 + 800 运费 = 9800；下单扣 2 件，支付累加销量 2
    assert sku_stock(db, sku_id) == 48
    assert product_sales(db, t["p1"]) == 12

    # 未申请退款时不可审核
    resp = client.post(f"/api/v1/admin/orders/{order_no}/refund/approve", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "REFUND_NOT_REQUESTED"
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/refund/reject", json={"reason": "无申请"}, headers=admin_h
    )
    assert resp.status_code == 409 and resp.json()["code"] == "REFUND_NOT_REQUESTED"

    assert _apply_refund(client, h, order_no, "等太久了").status_code == 200
    detail = _admin_detail(client, admin_h, order_no)
    assert detail["status"] == "paid" and detail["refund_status"] == "requested"
    assert detail["refund"] == {
        "status": "requested",
        "reason": "等太久了",
        "reject_reason": None,
        "amount": 0,
        "requested_at": detail["refund"]["requested_at"],
        "reviewed_at": None,
        "refunded_at": None,
    }
    assert detail["refund"]["requested_at"] is not None
    assert detail["allowed_actions"] == ["approve_refund", "reject_refund"]

    # 审核通过：不传 body 默认回补库存
    resp = client.post(f"/api/v1/admin/orders/{order_no}/refund/approve", headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "refunded" and detail["refund_status"] == "completed"
    assert detail["allowed_actions"] == []
    assert detail["refund"]["status"] == "completed"
    assert detail["refund"]["reason"] == "等太久了"
    assert detail["refund"]["reject_reason"] is None
    assert detail["refund"]["amount"] == 9800
    assert detail["refund"]["reviewed_at"] is not None
    assert detail["refund"]["refunded_at"] is not None
    assert detail["refund"]["requested_at"] == detail["refund"]["reviewed_at"] or (
        detail["refund"]["requested_at"] <= detail["refund"]["reviewed_at"]
    )
    assert detail["payment"]["status"] == "refunded"
    assert [p["status"] for p in detail["payments"]] == ["refunded"]
    assert detail["shipped_at"] is None and detail["cancelled_at"] is None

    # 库存回补、销量回退
    assert sku_stock(db, sku_id) == 50
    assert product_sales(db, t["p1"]) == 10
    order = _order_row(db, order_no)
    assert all(item.restocked for item in _order_items(db, order.id))
    assert _order_row(db, order_no).refund_amount == 9800

    # 库存流水：占用 -2 → 退款回补 +2，记录操作人
    logs = _order_logs(db, order.id)
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -2, 48),
        ("refund_restock", 2, 50),
    ]
    assert logs[0].operator_admin_id is None
    assert logs[1].operator_admin_id == _admin_id(db)
    assert "退款" in (logs[1].note or "")

    # 审计日志
    audit = _audit_rows(db, "order.refund_approve")
    assert len(audit) == 1
    assert audit[0].target_id == order_no and audit[0].admin_username == "admin"
    assert audit[0].detail["restock"] is True and audit[0].detail["amount"] == 9800

    # 已退款订单不可重复审核 / 发货 / 关闭 / 完成
    for method, path, body in (
        ("post", "refund/approve", None),
        ("post", "refund/reject", {"reason": "再拒"}),
        ("post", "ship", {"tracking_company": "顺丰速运", "tracking_no": "SF-1"}),
        ("post", "close", {"reason": "关闭"}),
        ("post", "complete", None),
    ):
        kwargs = {"json": body} if body is not None else {}
        resp = getattr(client, method)(f"/api/v1/admin/orders/{order_no}/{path}", headers=admin_h, **kwargs)
        assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED", path

    # 库存与销量未被再次改动
    assert sku_stock(db, sku_id) == 50 and product_sales(db, t["p1"]) == 10


def test_admin_approve_refund_without_restock(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    sku_id = p1_skus[1]  # 3200 分 库存 60
    order_no = _paid_order(client, h, addr_id, sku_id, "refund-norestock", qty=1)
    assert sku_stock(db, sku_id) == 59 and product_sales(db, t["p1"]) == 11

    assert _apply_refund(client, h, order_no, "拍多了").status_code == 200
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/refund/approve", json={"restock": False}, headers=admin_h
    )
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "refunded" and detail["refund"]["amount"] == 3200 + 800
    assert detail["payment"]["status"] == "refunded"

    # 不回补库存，但销量仍回退
    assert sku_stock(db, sku_id) == 59
    assert product_sales(db, t["p1"]) == 10
    order = _order_row(db, order_no)
    assert all(item.restocked is False for item in _order_items(db, order.id))
    logs = _order_logs(db, order.id)
    assert [(l.type, l.delta) for l in logs] == [("order_deduct", -1)]
    audit = _audit_rows(db, "order.refund_approve")
    assert audit[0].detail["restock"] is False


def test_admin_reject_refund_and_reapply(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    p2 = _p2_sku(db, t)

    # 待支付订单不可审核
    pending = _submit_order(client, h, addr_id, p2, "reject-pending")
    resp = client.post(
        f"/api/v1/admin/orders/{pending}/refund/reject", json={"reason": "无"}, headers=admin_h
    )
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    resp = client.post(f"/api/v1/admin/orders/{pending}/refund/approve", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    order_no = _paid_order(client, h, addr_id, p2, "reject-ok")
    # 前面待支付订单占 1 件，本单再扣 1 件，库存 10 → 8
    assert sku_stock(db, p2) == 8 and product_sales(db, t["p2"]) == 101
    assert _apply_refund(client, h, order_no, "不想要了").status_code == 200

    # 拒绝原因校验
    url = f"/api/v1/admin/orders/{order_no}/refund/reject"
    for body in ({}, {"reason": ""}, {"reason": "   "}, {"reason": "啊" * 201}):
        r = client.post(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    assert _admin_detail(client, admin_h, order_no)["refund_status"] == "requested"

    # 拒绝成功
    resp = client.post(url, json={"reason": " 商品已进入生产排期 "}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "paid" and detail["refund_status"] == "rejected"
    assert detail["refund"]["status"] == "rejected"
    assert detail["refund"]["reason"] == "不想要了"
    assert detail["refund"]["reject_reason"] == "商品已进入生产排期"
    assert detail["refund"]["amount"] == 0
    assert detail["refund"]["reviewed_at"] is not None
    assert detail["refund"]["refunded_at"] is None
    # 拒绝后可发货，支付单仍为成功，库存 / 销量不变
    assert detail["allowed_actions"] == ["ship"]
    assert detail["payment"]["status"] == "success"
    assert sku_stock(db, p2) == 8 and product_sales(db, t["p2"]) == 101
    audit = _audit_rows(db, "order.refund_reject")
    assert len(audit) == 1 and audit[0].detail == {"reason": "商品已进入生产排期"}

    # 无待审核申请时再次拒绝
    resp = client.post(url, json={"reason": "再来一次"}, headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "REFUND_NOT_REQUESTED"

    # 被拒后买家可重新申请，拒绝信息清空
    resp = _apply_refund(client, h, order_no, "还是想退")
    assert resp.status_code == 200, resp.text
    refund = resp.json()["refund"]
    assert refund["status"] == "requested" and refund["reason"] == "还是想退"
    assert refund["reject_reason"] is None and refund["reviewed_at"] is None
    detail = _admin_detail(client, admin_h, order_no)
    assert detail["allowed_actions"] == ["approve_refund", "reject_refund"]

    # 再次拒绝后发货可通过（回到正常待发货流程）
    resp = client.post(url, json={"reason": "第二次拒绝"}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["refund_status"] == "rejected"
    resp = _ship(client, admin_h, order_no, "韵达快递", "YD-1")
    assert resp.status_code == 200 and resp.json()["status"] == "shipped"

    # 已发货订单不可再审核退款
    resp = client.post(f"/api/v1/admin/orders/{order_no}/refund/approve", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    resp = client.post(url, json={"reason": "已发货"}, headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"


# --------------------------------------------------------------------------
# 关闭待支付订单
# --------------------------------------------------------------------------
def test_admin_close_pending_order(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    p2 = _p2_sku(db, t)

    order_no = _submit_order(client, h, addr_id, p2, "close-1", qty=2)
    assert sku_stock(db, p2) == 8
    url = f"/api/v1/admin/orders/{order_no}/close"
    for body in ({}, {"reason": ""}, {"reason": "   "}, {"reason": "长" * 201}):
        r = client.post(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    assert _admin_detail(client, admin_h, order_no)["status"] == "pending_payment"

    resp = client.post(url, json={"reason": " 买家电话要求取消 "}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "cancelled"
    assert detail["cancelled_by"] == "admin"
    assert detail["cancel_reason"] == "买家电话要求取消"
    assert detail["cancelled_at"] is not None
    assert detail["allowed_actions"] == []
    assert detail["paid_at"] is None and detail["refund"] is None
    assert sku_stock(db, p2) == 10
    order = _order_row(db, order_no)
    assert order.cancelled_by == "admin"
    assert all(item.restocked for item in _order_items(db, order.id))
    logs = _order_logs(db, order.id)
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -2, 8),
        ("order_release", 2, 10),
    ]
    assert logs[1].operator_admin_id == _admin_id(db)
    assert "运营关闭" in (logs[1].note or "")
    assert _admin_detail(client, admin_h, order_no)["status"] == "cancelled"

    # 审计
    audit = _audit_rows(db, "order.close")
    assert len(audit) == 1 and audit[0].detail == {"reason": "买家电话要求取消"}
    assert audit[0].target_id == order_no

    # 已关闭不可再次关闭 / 发货 / 完成 / 审核退款
    resp = client.post(url, json={"reason": "再关一次"}, headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert sku_stock(db, p2) == 10
    assert len(_order_logs(db, order.id)) == 2
    resp = _ship(client, admin_h, order_no)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    resp = client.post(f"/api/v1/admin/orders/{order_no}/complete", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 已支付订单不可关闭
    paid_no = _paid_order(client, h, addr_id, p1_skus[0], "close-paid")
    resp = client.post(f"/api/v1/admin/orders/{paid_no}/close", json={"reason": "关闭"}, headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert _admin_detail(client, admin_h, paid_no)["status"] == "paid"


def test_admin_expired_pending_order_auto_closed_on_view(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p2 = _p2_sku(db, t)
    order_no = _submit_order(client, h, addr_id, p2, "expired-1", qty=1)
    assert sku_stock(db, p2) == 9
    set_order_fields(db, order_no, expire_at=utcnow() - timedelta(minutes=1))

    # 后台查看时顺带关闭已过期订单，按系统超时处理
    detail = _admin_detail(client, admin_h, order_no)
    assert detail["status"] == "cancelled"
    assert detail["cancelled_by"] == "system"
    assert detail["cancel_reason"] == "超时未支付"
    assert detail["allowed_actions"] == []
    assert sku_stock(db, p2) == 10
    order = _order_row(db, order_no)
    logs = _order_logs(db, order.id)
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -1, 9),
        ("order_release", 1, 10),
    ]
    # 系统关单不记操作人
    assert logs[1].operator_admin_id is None
    assert _audit_rows(db, "order.close") == []

    # 已自动关闭的订单运营不能再关闭
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/close", json={"reason": "手动关"}, headers=admin_h
    )
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 后台列表同样推动过期订单关闭
    pending_no = _submit_order(client, h, addr_id, p2, "expired-2", qty=1)
    set_order_fields(db, pending_no, expire_at=utcnow() - timedelta(minutes=1))
    body = _admin_list(client, admin_h, status="pending_payment")
    assert pending_no not in {i["order_no"] for i in body["items"]}
    assert _order_row(db, pending_no).status == "cancelled"
    assert _order_row(db, pending_no).cancelled_by == "system"


# --------------------------------------------------------------------------
# 完成订单
# --------------------------------------------------------------------------
def test_admin_complete_order(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)

    pending = _submit_order(client, h, addr_id, p1_skus[0], "complete-pending")
    resp = client.post(f"/api/v1/admin/orders/{pending}/complete", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    order_no = _paid_order(client, h, addr_id, p1_skus[0], "complete-paid")
    resp = client.post(f"/api/v1/admin/orders/{order_no}/complete", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    assert _ship(client, admin_h, order_no, "顺丰速运", "SF-300").status_code == 200
    resp = client.post(f"/api/v1/admin/orders/{order_no}/complete", headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "completed"
    assert detail["completed_at"] is not None
    assert detail["shipped_at"] is not None
    assert detail["tracking"]["tracking_no"] == "SF-300"
    assert detail["allowed_actions"] == []
    audit = _audit_rows(db, "order.complete")
    assert len(audit) == 1 and audit[0].target_id == order_no and audit[0].admin_username == "admin"

    # 重复完成
    resp = client.post(f"/api/v1/admin/orders/{order_no}/complete", headers=admin_h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    assert _order_row(db, order_no).completed_at is not None

    # 买家端点：已完成后不可再申请退款 / 确认收货 / 取消
    assert _apply_refund(client, h, order_no).status_code == 409
    resp = client.post(f"/api/v1/orders/{order_no}/confirm-receipt", headers=h)
    assert resp.status_code == 409


# --------------------------------------------------------------------------
# 内部备注
# --------------------------------------------------------------------------
def test_admin_order_note(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    order_no = _paid_order(client, h, addr_id, p1_skus[0], "note-1")
    url = f"/api/v1/admin/orders/{order_no}/note"

    # 写入（去除首尾空白）
    resp = client.patch(url, json={"admin_note": "  已确认地址  "}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["admin_note"] == "已确认地址"
    assert detail["status"] == "paid" and detail["allowed_actions"] == ["ship"]

    # 反复编辑
    resp = client.patch(url, json={"admin_note": "补充：需要气泡袋"}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["admin_note"] == "补充：需要气泡袋"

    # 空字符串 / null 清除
    resp = client.patch(url, json={"admin_note": ""}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["admin_note"] is None
    resp = client.patch(url, json={"admin_note": None}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["admin_note"] is None

    # 校验：字段缺失、超长
    for body in ({}, {"admin_note": "长" * 501}, {"admin_note": 123}):
        r = client.patch(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    # 恰好 500 字可保存
    resp = client.patch(url, json={"admin_note": "a" * 500}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["admin_note"] == "a" * 500

    # 审计日志：每次写入一条，含前后值
    logs = _audit_rows(db, "order.note")
    assert len(logs) == 5
    assert all(l.target_id == order_no and l.admin_username == "admin" for l in logs)
    assert logs[0].detail == {"from": None, "to": "已确认地址"}
    assert logs[1].detail == {"from": "已确认地址", "to": "补充：需要气泡袋"}
    assert logs[3].detail == {"from": None, "to": None}
    assert logs[4].detail == {"from": None, "to": "a" * 500}

    # 任意状态均可备注（已取消订单）
    pending = _submit_order(client, h, addr_id, _p2_sku(db, t), "note-2")
    assert client.post(
        f"/api/v1/admin/orders/{pending}/close", json={"reason": "关闭"}, headers=admin_h
    ).status_code == 200
    resp = client.patch(
        f"/api/v1/admin/orders/{pending}/note", json={"admin_note": "已电话沟通"}, headers=admin_h
    )
    assert resp.status_code == 200 and resp.json()["admin_note"] == "已电话沟通"

    # 运营可修改备注；买家令牌不可
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    resp = client.patch(url, json={"admin_note": "运营备注"}, headers=op)
    assert resp.status_code == 200 and resp.json()["admin_note"] == "运营备注"
    resp = client.patch(url, json={"admin_note": "买家改"}, headers=h)
    assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED"
    assert _order_row(db, order_no).admin_note == "运营备注"

    # 不存在的订单
    resp = client.patch("/api/v1/admin/orders/AC000000000000000000/note", json={"admin_note": "x"}, headers=admin_h)
    assert resp.status_code == 404 and resp.json()["code"] == "ORDER_NOT_FOUND"


# --------------------------------------------------------------------------
# 库存流水
# --------------------------------------------------------------------------
def test_admin_inventory_logs(client, catalog, db):
    t, admin_h, h, addr_id = _ctx(client, catalog)
    p1_skus = _p1_skus(t)
    p2 = _p2_sku(db, t)
    admin_id = _admin_id(db)

    # 1) 下单占用 -2（系统，无操作人）
    paid_no = _paid_order(client, h, addr_id, p1_skus[0], "inv-paid", qty=2)
    # 2) 退款通过回补 +2（运营 admin）
    assert _apply_refund(client, h, paid_no, "不想要了").status_code == 200
    r = client.post(f"/api/v1/admin/orders/{paid_no}/refund/approve", headers=admin_h)
    assert r.status_code == 200
    # 3) 运营关闭待支付订单：占用 -2 → 释放 +2
    close_no = _submit_order(client, h, addr_id, p2, "inv-close", qty=2)
    r = client.post(f"/api/v1/admin/orders/{close_no}/close", json={"reason": "缺货"}, headers=admin_h)
    assert r.status_code == 200
    # 4) 人工调整库存 60 → 55（admin_adjust -5）
    r = client.patch(
        f"/api/v1/admin/skus/{p1_skus[1]}/stock", json={"stock": 55, "note": "盘点修正"}, headers=admin_h
    )
    assert r.status_code == 200, r.text

    resp = client.get("/api/v1/admin/inventory-logs", headers=admin_h)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 5 and body["page"] == 1 and body["page_size"] == 20
    assert len(body["items"]) == 5
    items = body["items"]

    # 每条字段齐全，时间统一 Z 结尾
    for item in items:
        assert set(item) == {
            "id",
            "created_at",
            "type",
            "delta",
            "stock_after",
            "note",
            "sku",
            "order_no",
            "operator",
        }
        assert item["created_at"].endswith("Z")
        assert set(item["sku"]) == {"id", "specs_text", "product"}
        assert set(item["sku"]["product"]) == {"id", "title"}

    # 默认按时间倒序（人工调整最新，排第一）
    assert items[0]["type"] == "admin_adjust"
    assert items[0]["delta"] == -5 and items[0]["stock_after"] == 55
    assert items[0]["note"] == "盘点修正"
    assert items[0]["sku"] == {
        "id": p1_skus[1],
        "specs_text": "星野 / 挂件",
        "product": {"id": t["p1"], "title": "星海旅人 星野 亚克力立牌"},
    }
    assert items[0]["order_no"] is None
    assert items[0]["operator"] == {"id": admin_id, "username": "admin"}

    # 退款回补流水
    ps = [i for i in items if i["type"] == "refund_restock"]
    assert len(ps) == 1
    ps_item = ps[0]
    assert ps_item["delta"] == 2 and ps_item["stock_after"] == 50
    assert ps_item["order_no"] == paid_no
    assert ps_item["operator"] == {"id": admin_id, "username": "admin"}
    assert ps_item["sku"]["id"] == p1_skus[0] and ps_item["sku"]["specs_text"] == "星野 / 立牌"
    assert "退款" in (ps_item["note"] or "")

    # 系统下单流水无操作人
    deducts = [i for i in items if i["type"] == "order_deduct"]
    assert len(deducts) == 2
    paid_deduct = [i for i in deducts if i["order_no"] == paid_no][0]
    assert paid_deduct["delta"] == -2 and paid_deduct["stock_after"] == 48
    assert paid_deduct["operator"] is None
    assert paid_deduct["note"] == "下单占用库存"

    # 运营关闭释放流水
    releases = [i for i in items if i["type"] == "order_release"]
    assert len(releases) == 1
    release = releases[0]
    assert release["order_no"] == close_no and release["delta"] == 2 and release["stock_after"] == 10
    assert release["operator"] == {"id": admin_id, "username": "admin"}
    assert release["sku"]["product"]["id"] == t["p2"]

    # 筛选：按 SKU
    body = client.get("/api/v1/admin/inventory-logs", params={"sku_id": p1_skus[0]}, headers=admin_h).json()
    assert body["total"] == 2
    assert {i["type"] for i in body["items"]} == {"order_deduct", "refund_restock"}
    # 按商品
    body = client.get("/api/v1/admin/inventory-logs", params={"product_id": t["p2"]}, headers=admin_h).json()
    assert body["total"] == 2
    assert {i["order_no"] for i in body["items"]} == {close_no}
    # 按订单号
    body = client.get("/api/v1/admin/inventory-logs", params={"order_no": paid_no}, headers=admin_h).json()
    assert body["total"] == 2
    assert [i["type"] for i in body["items"]] == ["refund_restock", "order_deduct"]
    # 按类型
    body = client.get("/api/v1/admin/inventory-logs", params={"type": "refund_restock"}, headers=admin_h).json()
    assert body["total"] == 1 and body["items"][0]["order_no"] == paid_no
    body = client.get("/api/v1/admin/inventory-logs", params={"type": "admin_adjust"}, headers=admin_h).json()
    assert body["total"] == 1 and body["items"][0]["delta"] == -5

    # 时间范围
    body = client.get(
        "/api/v1/admin/inventory-logs",
        params={"date_from": "2000-01-01T00:00:00Z", "date_to": "2099-01-01T00:00:00Z"},
        headers=admin_h,
    ).json()
    assert body["total"] == 5
    assert client.get(
        "/api/v1/admin/inventory-logs", params={"date_to": "2000-01-01T00:00:00Z"}, headers=admin_h
    ).json()["total"] == 0
    assert client.get(
        "/api/v1/admin/inventory-logs", params={"date_from": "2099-01-01T00:00:00Z"}, headers=admin_h
    ).json()["total"] == 0
    resp = client.get(
        "/api/v1/admin/inventory-logs",
        params={"date_from": "2099-01-01T00:00:00Z", "date_to": "2000-01-01T00:00:00Z"},
        headers=admin_h,
    )
    assert resp.status_code == 422 and resp.json()["details"][0]["field"] == "date_to"

    # 分页
    p1 = client.get("/api/v1/admin/inventory-logs", params={"page": 1, "page_size": 2}, headers=admin_h).json()
    p2 = client.get("/api/v1/admin/inventory-logs", params={"page": 2, "page_size": 2}, headers=admin_h).json()
    p3 = client.get("/api/v1/admin/inventory-logs", params={"page": 3, "page_size": 2}, headers=admin_h).json()
    assert (p1["total"], len(p1["items"])) == (5, 2)
    assert (p2["total"], len(p2["items"])) == (5, 2)
    assert (p3["total"], len(p3["items"])) == (5, 1)
    ids = [i["id"] for p in (p1, p2, p3) for i in p["items"]]
    assert len(set(ids)) == 5

    # 非法参数
    assert client.get("/api/v1/admin/inventory-logs", params={"type": "bad"}, headers=admin_h).status_code == 422
    assert client.get("/api/v1/admin/inventory-logs", params={"sku_id": 0}, headers=admin_h).status_code == 422
    # 权限
    assert client.get("/api/v1/admin/inventory-logs").status_code == 401
    resp = client.get("/api/v1/admin/inventory-logs", headers=h)
    assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED"
