from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.core.errors import AppError
from app.core.timeutil import iso_utc, utcnow
from app.db.session import SessionLocal
from app.models.admin import AdminAuditLog, AdminUser
from app.schemas.admin_ops import AdminAccountUpdate
from app.services import admin_account_service
from app.services.dashboard_service import SHANGHAI_TZ
from tests.helpers import (
    OPERATOR_PASSWORD,
    USER_PASSWORD,
    create_admin,
    login_admin,
    login_user,
    make_address,
    register_user,
    set_order_fields,
    setup_buyer,
    sku_ids_of,
)


# --------------------------------------------------------------------------
# 测试工具
# --------------------------------------------------------------------------
def _p1_skus(t) -> list[int]:
    return [s["id"] for s in t["p1_skus"]]


def _p2_sku(db, t) -> int:
    return sku_ids_of(db, t["p2"])[0]


def _buyer_ctx(client, catalog, email: str = "alice@example.com"):
    t, admin_h = catalog
    h = setup_buyer(client, email)
    addr_id = make_address(client, h)["id"]
    return t, admin_h, h, addr_id


def _submit(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    resp = client.post(
        "/api/v1/orders",
        json={
            "client_token": token,
            "address_id": address_id,
            "buy_now_items": [{"sku_id": sku_id, "quantity": qty}],
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["order_no"]


def _pay(client, headers, order_no: str) -> dict:
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _paid(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    order_no = _submit(client, headers, address_id, sku_id, token, qty)
    _pay(client, headers, order_no)
    return order_no


def _ship(client, admin_h, order_no: str) -> None:
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/ship",
        json={"tracking_company": "顺丰速运", "tracking_no": "SF-100"},
        headers=admin_h,
    )
    assert resp.status_code == 200, resp.text


def _audit(db, action: str) -> list[AdminAuditLog]:
    db.expire_all()
    return list(
        db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == action).order_by(AdminAuditLog.id)).all()
    )


# ==========================================================================
# 仪表盘
# ==========================================================================
def test_dashboard_overview_metrics_and_ranges(client, catalog, db):
    t, admin_h, h, aid = _buyer_ctx(client, catalog)
    p1 = _p1_skus(t)
    p2 = _p2_sku(db, t)
    now = utcnow()

    # A：paid 9800；B：completed 6200；C：refunded 5300（不计 GMV）；D：待支付 2600；E：paid+退款审核中 4000
    a = _paid(client, h, aid, p1[0], "dash-a", qty=2)
    b = _paid(client, h, aid, p2, "dash-b", qty=3)
    _ship(client, admin_h, b)
    assert client.post(f"/api/v1/admin/orders/{b}/complete", headers=admin_h).status_code == 200
    c = _paid(client, h, aid, p1[2], "dash-c", qty=1)
    assert client.post(f"/api/v1/orders/{c}/refund", json={"reason": "不想要了"}, headers=h).status_code == 200
    assert (
        client.post(
            f"/api/v1/admin/orders/{c}/refund/approve", json={"restock": False}, headers=admin_h
        ).status_code
        == 200
    )
    e = _paid(client, h, aid, p1[1], "dash-e", qty=1)
    assert client.post(f"/api/v1/orders/{e}/refund", json={"reason": "等等"}, headers=h).status_code == 200
    d = _submit(client, h, aid, p2, "dash-d", qty=1)

    today = utcnow().astimezone(SHANGHAI_TZ).date()
    resp = client.get("/api/v1/admin/dashboard/overview", headers=admin_h)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["range"] == "today"
    assert body["gmv"] == 20000  # 9800 + 6200 + 4000（退款审核中仍为 paid）
    assert body["paid_order_count"] == 3
    assert body["avg_order_value"] == 6666  # 20000 // 3
    assert body["pending_ship_count"] == 2  # A + E
    assert body["refund_requested_count"] == 1
    # 目录数据集：p3 售罄 SKU(0) + p4 草稿 SKU(5) + p5 下架 SKU(5)，均满足「启用且 stock ≤ 5」
    assert body["low_stock_sku_count"] == 3
    assert body["on_sale_product_count"] == 3
    assert body["sales_trend"] == [{"date": today.isoformat(), "gmv": 20000, "order_count": 3}]
    assert body["status_distribution"] == [
        {"status": "pending_payment", "count": 1},
        {"status": "paid", "count": 2},
        {"status": "shipped", "count": 0},
        {"status": "completed", "count": 1},
        {"status": "cancelled", "count": 0},
        {"status": "refunded", "count": 1},
    ]
    assert body["top_products"] == [
        {"product_id": t["p1"], "title": "星海旅人 星野 亚克力立牌", "sold_quantity": 3, "gmv": 12200},
        {"product_id": t["p2"], "title": "月下茶会 千夏 圆形吧唧", "sold_quantity": 3, "gmv": 5400},
    ]

    # 7 天：日期升序、含今天在内补零
    r7 = client.get("/api/v1/admin/dashboard/overview", params={"range": "7d"}, headers=admin_h).json()
    assert r7["range"] == "7d"
    assert r7["gmv"] == 20000 and r7["paid_order_count"] == 3 and r7["avg_order_value"] == 6666
    trend7 = r7["sales_trend"]
    assert len(trend7) == 7
    dates7 = [p["date"] for p in trend7]
    assert dates7 == sorted(dates7) and len(set(dates7)) == 7
    assert dates7[0] == (today - timedelta(days=6)).isoformat()
    assert dates7[-1] == today.isoformat()
    assert trend7[-1] == {"date": today.isoformat(), "gmv": 20000, "order_count": 3}
    assert all(p["gmv"] == 0 and p["order_count"] == 0 for p in trend7[:-1])
    # 实时指标与状态分布不受范围影响
    for key in (
        "pending_ship_count",
        "refund_requested_count",
        "low_stock_sku_count",
        "on_sale_product_count",
        "status_distribution",
    ):
        assert r7[key] == body[key]

    # 30 天
    r30 = client.get("/api/v1/admin/dashboard/overview", params={"range": "30d"}, headers=admin_h).json()
    assert len(r30["sales_trend"]) == 30 and r30["gmv"] == 20000
    # 非法范围
    assert (
        client.get("/api/v1/admin/dashboard/overview", params={"range": "90d"}, headers=admin_h).status_code
        == 422
    )

    # 调整 paid_at：B 改到 2 天前，A 改到 8 天前
    set_order_fields(db, b, paid_at=now - timedelta(days=2))
    set_order_fields(db, a, paid_at=now - timedelta(days=8))

    today_body = client.get("/api/v1/admin/dashboard/overview", headers=admin_h).json()
    assert today_body["gmv"] == 4000 and today_body["paid_order_count"] == 1
    assert today_body["sales_trend"] == [{"date": today.isoformat(), "gmv": 4000, "order_count": 1}]
    assert today_body["top_products"] == [
        {"product_id": t["p1"], "title": "星海旅人 星野 亚克力立牌", "sold_quantity": 1, "gmv": 3200}
    ]

    d7 = client.get("/api/v1/admin/dashboard/overview", params={"range": "7d"}, headers=admin_h).json()
    assert d7["gmv"] == 10200 and d7["paid_order_count"] == 2
    t7 = {p["date"]: p for p in d7["sales_trend"]}
    day = lambda n: (today - timedelta(days=n)).isoformat()  # noqa: E731
    assert t7[day(0)] == {"date": day(0), "gmv": 4000, "order_count": 1}
    assert t7[day(2)] == {"date": day(2), "gmv": 6200, "order_count": 1}
    assert t7[day(1)]["gmv"] == 0 and t7[day(6)]["gmv"] == 0
    assert [p["product_id"] for p in d7["top_products"]] == [t["p2"], t["p1"]]

    # 8 天前的 A 只进入 30d
    d30 = client.get("/api/v1/admin/dashboard/overview", params={"range": "30d"}, headers=admin_h).json()
    assert d30["gmv"] == 20000 and d30["paid_order_count"] == 3
    t30 = {p["date"]: p for p in d30["sales_trend"]}
    assert t30[day(8)] == {"date": day(8), "gmv": 9800, "order_count": 1}

    # 低库存阈值来自站点设置
    resp = client.put(
        "/api/v1/admin/settings", json={"settings": {"shop.low_stock_threshold": 6}}, headers=admin_h
    )
    assert resp.status_code == 200, resp.text
    # 阈值提到 6 后，p2 SKU（10 - 3 - 1 = 6）也计入 → 3 + 1 = 4
    assert (
        client.get("/api/v1/admin/dashboard/overview", headers=admin_h).json()["low_stock_sku_count"] == 4
    )


def test_admin_ops_permissions(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client, "perm@example.com")
    protected = [
        "/api/v1/admin/accounts",
        "/api/v1/admin/audit-logs",
        "/api/v1/admin/audit-logs/actions",
    ]
    operator_ok = [
        "/api/v1/admin/dashboard/overview",
        "/api/v1/admin/customers",
        "/api/v1/admin/banners",
        "/api/v1/admin/announcements",
    ]
    for path in [*operator_ok, *protected]:
        assert client.get(path).status_code == 401, path
        resp = client.get(path, headers=h)
        assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED", path

    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    for path in operator_ok:
        assert client.get(path, headers=op).status_code == 200, path
    for path in protected:
        resp = client.get(path, headers=op)
        assert resp.status_code == 403 and resp.json()["code"] == "AUTH_FORBIDDEN", path


# ==========================================================================
# 用户管理
# ==========================================================================
def test_admin_customers_list_detail_and_status(client, catalog, db):
    t, admin_h = catalog
    p1 = _p1_skus(t)
    p2 = _p2_sku(db, t)

    h_alice = setup_buyer(client, "alice@example.com")
    aid_a = make_address(client, h_alice)["id"]
    _paid(client, h_alice, aid_a, p2, "cust-o1")  # 2600
    _paid(client, h_alice, aid_a, p1[0], "cust-o2", qty=2)  # 9800
    o3 = _submit(client, h_alice, aid_a, p2, "cust-o3")
    assert client.post(f"/api/v1/orders/{o3}/cancel", json={"reason": "不想要了"}, headers=h_alice).status_code == 200

    h_bob = setup_buyer(client, "bob@example.com")
    aid_b = make_address(client, h_bob)["id"]
    o4 = _submit(client, h_bob, aid_b, p2, "cust-o4")

    resp = client.get("/api/v1/admin/customers", headers=admin_h)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 2 and body["page"] == 1 and body["page_size"] == 20
    # 最近注册在前
    assert [i["email"] for i in body["items"]] == ["bob@example.com", "alice@example.com"]
    by_email = {i["email"]: i for i in body["items"]}
    alice, bob = by_email["alice@example.com"], by_email["bob@example.com"]
    assert set(alice) == {
        "id",
        "email",
        "nickname",
        "phone",
        "status",
        "order_count",
        "total_paid_amount",
        "last_login_at",
        "created_at",
    }
    assert alice["nickname"] == "alice" and alice["phone"] is None and alice["status"] == "active"
    assert alice["order_count"] == 2  # 已取消不计
    assert alice["total_paid_amount"] == 12400
    assert alice["last_login_at"] is not None and alice["created_at"].endswith("Z")
    assert bob["order_count"] == 1 and bob["total_paid_amount"] == 0

    # 关键词：邮箱 / 昵称
    assert [i["email"] for i in client.get("/api/v1/admin/customers", params={"keyword": "alice"}, headers=admin_h).json()["items"]] == ["alice@example.com"]
    assert [i["email"] for i in client.get("/api/v1/admin/customers", params={"keyword": "bob"}, headers=admin_h).json()["items"]] == ["bob@example.com"]
    assert client.get("/api/v1/admin/customers", params={"keyword": "nomatch"}, headers=admin_h).json()["total"] == 0
    # 状态筛选
    assert client.get("/api/v1/admin/customers", params={"status": "all"}, headers=admin_h).json()["total"] == 2
    assert client.get("/api/v1/admin/customers", params={"status": "disabled"}, headers=admin_h).json()["total"] == 0
    assert client.get("/api/v1/admin/customers", params={"status": "active"}, headers=admin_h).json()["total"] == 2
    # 分页
    page2 = client.get("/api/v1/admin/customers", params={"page": 2, "page_size": 1}, headers=admin_h).json()
    assert page2["total"] == 2 and [i["email"] for i in page2["items"]] == ["alice@example.com"]
    assert client.get("/api/v1/admin/customers", params={"status": "frozen"}, headers=admin_h).status_code == 422

    # 详情
    resp = client.get(f"/api/v1/admin/customers/{alice['id']}", headers=admin_h)
    assert resp.status_code == 200 and resp.json() == alice
    resp = client.get("/api/v1/admin/customers/999999", headers=admin_h)
    assert resp.status_code == 404 and resp.json()["code"] == "USER_NOT_FOUND"

    # 禁用：旧令牌立即失效、无法登录、历史订单不受影响
    bob_id = bob["id"]
    url = f"/api/v1/admin/customers/{bob_id}/status"
    resp = client.put(url, json={"status": "disabled"}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    disabled = resp.json()
    assert disabled["status"] == "disabled" and disabled["order_count"] == 1 and disabled["email"] == "bob@example.com"
    resp = client.get("/api/v1/orders", headers=h_bob)
    assert resp.status_code == 403 and resp.json()["code"] == "ACCOUNT_DISABLED"
    resp = client.post("/api/v1/auth/login", json={"email": "bob@example.com", "password": USER_PASSWORD})
    assert resp.status_code == 403 and resp.json()["code"] == "ACCOUNT_DISABLED"
    assert client.get(f"/api/v1/admin/orders/{o4}", headers=admin_h).json()["status"] == "pending_payment"
    assert [i["email"] for i in client.get("/api/v1/admin/customers", params={"status": "disabled"}, headers=admin_h).json()["items"]] == ["bob@example.com"]
    assert [i["email"] for i in client.get("/api/v1/admin/customers", params={"status": "active"}, headers=admin_h).json()["items"]] == ["alice@example.com"]

    logs = _audit(db, "customer.status")
    assert len(logs) == 1
    assert logs[0].target_type == "user" and logs[0].target_id == str(bob_id)
    assert logs[0].admin_username == "admin"
    assert logs[0].detail == {"email": "bob@example.com", "from": "active", "to": "disabled"}

    # 重新启用后可继续使用
    resp = client.put(url, json={"status": "active"}, headers=admin_h)
    assert resp.status_code == 200 and resp.json()["status"] == "active"
    assert client.get("/api/v1/orders", headers=h_bob).status_code == 200
    # 状态未变化不写日志
    assert client.put(url, json={"status": "active"}, headers=admin_h).status_code == 200
    assert len(_audit(db, "customer.status")) == 2

    # 非法状态 / 不存在
    assert client.put(url, json={"status": "frozen"}, headers=admin_h).status_code == 422
    assert client.put("/api/v1/admin/customers/999999/status", json={"status": "disabled"}, headers=admin_h).status_code == 404
    # 运营可启停
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    resp = client.put(url, json={"status": "disabled"}, headers=op)
    assert resp.status_code == 200 and resp.json()["status"] == "disabled"
    logs = _audit(db, "customer.status")
    assert logs[-1].admin_username == "operator"


# ==========================================================================
# 轮播图
# ==========================================================================
def test_admin_banners_crud_and_public_window(client, catalog, db):
    t, admin_h = catalog
    assert client.get("/api/v1/admin/banners", headers=admin_h).json() == []

    # 创建校验
    bad = [
        {},
        {"title": "", "image_url": "/uploads/test/a.png"},
        {"title": "x" * 41, "image_url": "/uploads/test/a.png"},
        {"title": "x"},
        {"title": "x", "image_url": "a.png"},
        {"title": "x", "image_url": "ftp://a.png"},
        {"title": "x", "image_url": "/a.png", "link_url": "products"},
        {"title": "x", "image_url": "/a.png", "link_url": "ftp://x"},
        {"title": "x", "image_url": "/a.png", "sort_order": -1},
        {"title": "x", "image_url": "/a.png", "sort_order": 10000},
    ]
    for body in bad:
        r = client.post("/api/v1/admin/banners", json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    # 时间窗：开始必须早于结束
    r = client.post(
        "/api/v1/admin/banners",
        json={"title": "时间窗", "image_url": "/a.png", "start_at": "2026-12-10T00:00:00Z", "end_at": "2026-12-01T00:00:00Z"},
        headers=admin_h,
    )
    assert r.status_code == 422 and r.json()["details"][0]["field"] == "end_at"
    r = client.post(
        "/api/v1/admin/banners",
        json={"title": "时间窗", "image_url": "/a.png", "start_at": "2026-12-01T00:00:00Z", "end_at": "2026-12-01T00:00:00Z"},
        headers=admin_h,
    )
    assert r.status_code == 422
    assert client.get("/api/v1/admin/banners", headers=admin_h).json() == []

    now0 = utcnow().replace(microsecond=0)
    start_dt = now0 - timedelta(days=1)
    end_dt = now0 + timedelta(days=1)
    start, end = iso_utc(start_dt), iso_utc(end_dt)

    r = client.post(
        "/api/v1/admin/banners",
        json={"title": " 上新活动 ", "image_url": "/uploads/test/b1.png", "link_url": "/products", "sort_order": 2, "start_at": start, "end_at": end},
        headers=admin_h,
    )
    assert r.status_code == 201, r.text
    b1 = r.json()
    assert b1["title"] == "上新活动" and b1["image_url"] == "/uploads/test/b1.png" and b1["link_url"] == "/products"
    assert b1["sort_order"] == 2 and b1["is_active"] is True
    assert b1["start_at"] == start and b1["end_at"] == end
    assert b1["created_at"].endswith("Z") and b1["updated_at"].endswith("Z")
    assert set(b1) == {"id", "title", "image_url", "link_url", "sort_order", "is_active", "start_at", "end_at", "created_at", "updated_at"}

    r = client.post("/api/v1/admin/banners", json={"title": "B2", "image_url": "/uploads/test/b2.png", "link_url": "  ", "sort_order": 0}, headers=admin_h)
    assert r.status_code == 201
    b2 = r.json()
    assert b2["link_url"] is None and b2["start_at"] is None and b2["is_active"] is True
    r = client.post("/api/v1/admin/banners", json={"title": "B3", "image_url": "https://cdn.example.com/b3.png", "link_url": "https://example.com/act", "sort_order": 0}, headers=admin_h)
    assert r.status_code == 201
    b3 = r.json()
    assert b3["link_url"] == "https://example.com/act"
    r = client.post("/api/v1/admin/banners", json={"title": "停用项", "image_url": "/uploads/test/b4.png", "is_active": False}, headers=admin_h)
    assert r.status_code == 201
    b4 = r.json()
    assert b4["is_active"] is False

    # 列表按 sort_order, id 升序
    listing = client.get("/api/v1/admin/banners", headers=admin_h).json()
    assert [b["id"] for b in listing] == [b2["id"], b3["id"], b4["id"], b1["id"]]
    assert client.get(f"/api/v1/admin/banners/{b1['id']}", headers=admin_h).json() == b1
    resp404 = client.get("/api/v1/admin/banners/999999", headers=admin_h)
    assert resp404.status_code == 404 and resp404.json()["code"] == "BANNER_NOT_FOUND"

    # 前台只展示启用且在时间窗内的项
    pub = client.get("/api/v1/banners").json()
    assert [b["id"] for b in pub] == [b2["id"], b3["id"], b1["id"]]
    assert set(pub[0]) == {"id", "title", "image_url", "link_url"}

    # 创建审计
    logs = _audit(db, "banner.create")
    assert len(logs) == 4
    assert logs[0].target_type == "banner" and logs[0].target_id == str(b1["id"])
    assert logs[0].admin_username == "admin"
    assert logs[0].detail == {"title": "上新活动", "is_active": True, "sort_order": 2}

    # 修改校验
    url = f"/api/v1/admin/banners/{b1['id']}"
    for body in ({}, {"title": None}, {"image_url": None}, {"link_url": "bad"}, {"sort_order": None}, {"is_active": None}):
        r = client.patch(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    # 仅改 end_at 到 start_at 之前：与既有 start_at 组合校验
    too_early = iso_utc(now0 - timedelta(days=2))
    r = client.patch(url, json={"end_at": too_early}, headers=admin_h)
    assert r.status_code == 422 and r.json()["details"][0]["field"] == "end_at"
    assert client.get(url, headers=admin_h).json()["end_at"] == end

    # 正常修改
    r = client.patch(url, json={"title": "改名活动", "link_url": None, "sort_order": 5, "is_active": False}, headers=admin_h)
    assert r.status_code == 200, r.text
    u = r.json()
    assert u["title"] == "改名活动" and u["link_url"] is None and u["sort_order"] == 5 and u["is_active"] is False
    assert u["start_at"] == start and u["end_at"] == end  # 未提供的字段保持不变
    # 清空时间窗
    r = client.patch(url, json={"start_at": None, "end_at": None}, headers=admin_h)
    assert r.status_code == 200 and r.json()["start_at"] is None and r.json()["end_at"] is None
    # 停用后前台不可见
    assert b1["id"] not in [b["id"] for b in client.get("/api/v1/banners").json()]

    ups = _audit(db, "banner.update")
    assert len(ups) == 2
    assert ups[0].detail == {
        "title": {"from": "上新活动", "to": "改名活动"},
        "link_url": {"from": "/products", "to": None},
        "sort_order": {"from": 2, "to": 5},
        "is_active": {"from": True, "to": False},
    }
    assert ups[1].detail == {"start_at": {"from": start, "to": None}, "end_at": {"from": end, "to": None}}
    # 无变化不写日志
    assert client.patch(url, json={"title": "改名活动"}, headers=admin_h).status_code == 200
    assert len(_audit(db, "banner.update")) == 2

    # 运营可新增 / 删除；删除后 404
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    r = client.post("/api/v1/admin/banners", json={"title": "运营建的", "image_url": "/uploads/test/op.png"}, headers=op)
    assert r.status_code == 201
    op_banner = r.json()
    assert client.delete(f"/api/v1/admin/banners/{op_banner['id']}", headers=op).status_code == 204
    assert client.delete(f"/api/v1/admin/banners/{b4['id']}", headers=admin_h).status_code == 204
    for method in ("get", "delete"):
        resp = getattr(client, method)(f"/api/v1/admin/banners/{b4['id']}", headers=admin_h)
        assert resp.status_code == 404 and resp.json()["code"] == "BANNER_NOT_FOUND"
    assert client.patch(f"/api/v1/admin/banners/{b4['id']}", json={"title": "x"}, headers=admin_h).status_code == 404

    dels = _audit(db, "banner.delete")
    assert [d.target_id for d in dels] == [str(op_banner["id"]), str(b4["id"])]
    assert dels[0].admin_username == "operator" and dels[1].detail == {"title": "停用项"}


def test_admin_banner_time_window_visibility(client, catalog, db):
    t, admin_h = catalog
    now0 = utcnow().replace(microsecond=0)
    start = iso_utc(now0 + timedelta(days=1))
    end = iso_utc(now0 + timedelta(days=3))
    r = client.post(
        "/api/v1/admin/banners",
        json={"title": "未开始", "image_url": "/uploads/test/future.png", "start_at": start, "end_at": end},
        headers=admin_h,
    )
    assert r.status_code == 201
    bid = r.json()["id"]
    assert bid not in [b["id"] for b in client.get("/api/v1/banners").json()]
    assert bid in [b["id"] for b in client.get("/api/v1/admin/banners", headers=admin_h).json()]

    # 开始时间改到现在之前 → 前台出现
    r = client.patch(
        f"/api/v1/admin/banners/{bid}",
        json={"start_at": iso_utc(now0 - timedelta(minutes=5))},
        headers=admin_h,
    )
    assert r.status_code == 200, r.text
    assert bid in [b["id"] for b in client.get("/api/v1/banners").json()]

    # 结束时间改到过去 → 前台消失
    r = client.patch(
        f"/api/v1/admin/banners/{bid}",
        json={"end_at": iso_utc(now0 - timedelta(minutes=1))},
        headers=admin_h,
    )
    assert r.status_code == 200
    assert bid not in [b["id"] for b in client.get("/api/v1/banners").json()]


def test_admin_banner_active_limit(client, catalog, db):
    t, admin_h = catalog
    ids = []
    for i in range(10):
        r = client.post(
            "/api/v1/admin/banners",
            json={"title": f"轮播{i}", "image_url": f"/uploads/test/l{i}.png"},
            headers=admin_h,
        )
        assert r.status_code == 201, r.text
        ids.append(r.json()["id"])

    # 第 11 个启用项不可创建
    r = client.post(
        "/api/v1/admin/banners",
        json={"title": "超出", "image_url": "/uploads/test/x.png", "is_active": True},
        headers=admin_h,
    )
    assert r.status_code == 409 and r.json()["code"] == "BANNER_LIMIT_EXCEEDED"
    # 停用项可以创建
    r = client.post(
        "/api/v1/admin/banners",
        json={"title": "第11个停用", "image_url": "/uploads/test/x.png", "is_active": False},
        headers=admin_h,
    )
    assert r.status_code == 201
    extra = r.json()
    # 启用第 11 个 → 409
    r = client.patch(f"/api/v1/admin/banners/{extra['id']}", json={"is_active": True}, headers=admin_h)
    assert r.status_code == 409 and r.json()["code"] == "BANNER_LIMIT_EXCEEDED"
    assert client.get(f"/api/v1/admin/banners/{extra['id']}", headers=admin_h).json()["is_active"] is False
    # 已启用项改标题不受上限影响
    r = client.patch(f"/api/v1/admin/banners/{ids[0]}", json={"title": "改名"}, headers=admin_h)
    assert r.status_code == 200 and r.json()["title"] == "改名"
    # 停用一个后可再启用
    assert client.patch(f"/api/v1/admin/banners/{ids[0]}", json={"is_active": False}, headers=admin_h).status_code == 200
    r = client.patch(f"/api/v1/admin/banners/{extra['id']}", json={"is_active": True}, headers=admin_h)
    assert r.status_code == 200 and r.json()["is_active"] is True
    assert len(client.get("/api/v1/admin/banners", headers=admin_h).json()) == 11
    assert len(client.get("/api/v1/banners").json()) == 10


# ==========================================================================
# 公告
# ==========================================================================
def test_admin_announcements_crud_and_scheduling(client, catalog, db):
    t, admin_h = catalog
    assert client.get("/api/v1/admin/announcements", headers=admin_h).json()["total"] == 0

    bad = [
        {},
        {"title": "", "content": "x"},
        {"title": "x" * 61, "content": "x"},
        {"title": "x", "content": ""},
        {"title": "x", "content": "   "},
        {"title": "x", "content": "a" * 20001},
        {"title": "x"},
    ]
    for body in bad:
        r = client.post("/api/v1/admin/announcements", json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    assert client.get("/api/v1/admin/announcements", headers=admin_h).json()["total"] == 0

    now0 = utcnow().replace(microsecond=0)
    future = iso_utc(now0 + timedelta(days=1))
    content1 = "## 正文\n正文关键词"
    r = client.post(
        "/api/v1/admin/announcements",
        json={"title": " 排期公告 ", "content": content1, "is_pinned": True, "published_at": future},
        headers=admin_h,
    )
    assert r.status_code == 201, r.text
    a1 = r.json()
    assert a1["title"] == "排期公告" and a1["content"] == content1
    assert a1["is_pinned"] is True and a1["is_active"] is True and a1["published_at"] == future
    assert a1["created_at"].endswith("Z") and a1["updated_at"].endswith("Z")
    assert set(a1) == {"id", "title", "content", "is_pinned", "is_active", "published_at", "created_at", "updated_at"}

    r = client.post("/api/v1/admin/announcements", json={"title": "普通公告", "content": "今天上线"}, headers=admin_h)
    assert r.status_code == 201
    a2 = r.json()
    assert a2["is_active"] is True and a2["is_pinned"] is False and a2["published_at"].endswith("Z")
    r = client.post("/api/v1/admin/announcements", json={"title": "停用公告", "content": "内容", "is_active": False}, headers=admin_h)
    assert r.status_code == 201
    a3 = r.json()

    # 前台可见性：仅启用且已到发布时间
    pub = client.get("/api/v1/announcements").json()
    assert [i["id"] for i in pub["items"]] == [a2["id"]] and pub["total"] == 1
    assert client.get(f"/api/v1/announcements/{a1['id']}").status_code == 404
    assert client.get(f"/api/v1/announcements/{a3['id']}").status_code == 404
    # 后台可见全部（含未启用 / 未到发布时间）
    assert client.get(f"/api/v1/admin/announcements/{a1['id']}", headers=admin_h).json() == a1
    resp404 = client.get("/api/v1/admin/announcements/999999", headers=admin_h)
    assert resp404.status_code == 404 and resp404.json()["code"] == "ANNOUNCEMENT_NOT_FOUND"

    # 列表：置顶优先，支持关键词（标题 / 正文）与状态筛选
    body = client.get("/api/v1/admin/announcements", headers=admin_h).json()
    assert body["total"] == 3
    assert [i["id"] for i in body["items"]] == [a1["id"], a3["id"], a2["id"]]
    assert [i["id"] for i in client.get("/api/v1/admin/announcements", params={"keyword": "排期"}, headers=admin_h).json()["items"]] == [a1["id"]]
    assert [i["id"] for i in client.get("/api/v1/admin/announcements", params={"keyword": "正文关键词"}, headers=admin_h).json()["items"]] == [a1["id"]]
    assert client.get("/api/v1/admin/announcements", params={"keyword": "不存在"}, headers=admin_h).json()["total"] == 0
    assert {i["id"] for i in client.get("/api/v1/admin/announcements", params={"is_active": False}, headers=admin_h).json()["items"]} == {a3["id"]}
    assert {i["id"] for i in client.get("/api/v1/admin/announcements", params={"is_active": True}, headers=admin_h).json()["items"]} == {a1["id"], a2["id"]}

    # 创建审计
    creates = _audit(db, "announcement.create")
    assert len(creates) == 3
    assert creates[0].detail == {
        "title": "排期公告",
        "is_pinned": True,
        "is_active": True,
        "published_at": future,
    }

    # 修改校验
    url1 = f"/api/v1/admin/announcements/{a1['id']}"
    for payload in ({}, {"title": None}, {"content": None}, {"is_pinned": None}, {"is_active": None}, {"published_at": None}, {"content": "   "}):
        r = client.patch(url1, json=payload, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", payload

    # 发布时间改到过去 → 前台立刻可见（置顶在前）
    past = iso_utc(now0 - timedelta(hours=1))
    r = client.patch(url1, json={"published_at": past, "title": "已发布公告"}, headers=admin_h)
    assert r.status_code == 200, r.text
    u = r.json()
    assert u["title"] == "已发布公告" and u["published_at"] == past
    pub = client.get("/api/v1/announcements").json()
    assert [i["id"] for i in pub["items"]] == [a1["id"], a2["id"]]
    assert client.get(f"/api/v1/announcements/{a1['id']}").status_code == 200

    # 改正文 / 取消置顶 / 停用 → 前台隐藏
    r = client.patch(url1, json={"content": "新的正文", "is_pinned": False, "is_active": False}, headers=admin_h)
    assert r.status_code == 200
    assert r.json()["content"] == "新的正文" and r.json()["is_pinned"] is False and r.json()["is_active"] is False
    assert a1["id"] not in [i["id"] for i in client.get("/api/v1/announcements").json()["items"]]
    # 无变化不写日志
    assert client.patch(url1, json={"title": "已发布公告"}, headers=admin_h).status_code == 200

    ups = _audit(db, "announcement.update")
    assert len(ups) == 2
    assert ups[0].detail == {
        "title": {"from": "排期公告", "to": "已发布公告"},
        "published_at": {"from": future, "to": past},
    }
    assert ups[1].detail == {
        "content": {"from_length": len(content1), "to_length": len("新的正文")},
        "is_pinned": {"from": True, "to": False},
        "is_active": {"from": True, "to": False},
    }

    # 删除
    assert client.delete(f"/api/v1/admin/announcements/{a3['id']}", headers=admin_h).status_code == 204
    for method, kwargs in (("get", {}), ("delete", {}), ("patch", {"json": {"title": "x"}})):
        resp = getattr(client, method)(f"/api/v1/admin/announcements/{a3['id']}", headers=admin_h, **kwargs)
        assert resp.status_code == 404 and resp.json()["code"] == "ANNOUNCEMENT_NOT_FOUND"
    dels = _audit(db, "announcement.delete")
    assert len(dels) == 1 and dels[0].detail == {"title": "停用公告"}

    # 运营可管理公告
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    r = client.post("/api/v1/admin/announcements", json={"title": "运营公告", "content": "内容"}, headers=op)
    assert r.status_code == 201


# ==========================================================================
# 管理员账号
# ==========================================================================
def test_admin_accounts_management_and_guards(client, catalog, db):
    t, admin_h = catalog
    resp = client.get("/api/v1/admin/accounts", headers=admin_h)
    assert resp.status_code == 200, resp.text
    accounts = resp.json()
    assert len(accounts) == 1
    me_account = accounts[0]
    assert set(me_account) == {"id", "username", "display_name", "role", "status", "last_login_at", "created_at"}
    assert me_account["username"] == "admin" and me_account["role"] == "super_admin" and me_account["status"] == "active"
    assert me_account["last_login_at"] is not None
    admin_id = me_account["id"]

    base = {"username": "operator1", "display_name": "运营一号", "password": "Oper@123456", "role": "operator"}
    bad = [
        {**base, "username": "abc"},
        {**base, "username": "a" * 21},
        {**base, "username": "bad name"},
        {**base, "username": "中文名"},
        {**base, "username": "ab-cd"},
        {**base, "display_name": ""},
        {**base, "display_name": "名" * 31},
        {**base, "password": "short1"},
        {**base, "password": "allletters"},
        {**base, "password": "12345678"},
        {**base, "role": "admin"},
        {**base, "status": "frozen"},
        {k: v for k, v in base.items() if k != "password"},
    ]
    for body in bad:
        r = client.post("/api/v1/admin/accounts", json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body

    r = client.post("/api/v1/admin/accounts", json=base, headers=admin_h)
    assert r.status_code == 201, r.text
    op1 = r.json()
    assert set(op1) == {"id", "username", "display_name", "role", "status", "last_login_at", "created_at"}
    assert op1["username"] == "operator1" and op1["display_name"] == "运营一号" and op1["role"] == "operator"
    assert op1["status"] == "active" and op1["last_login_at"] is None
    # 重名
    r = client.post("/api/v1/admin/accounts", json={**base, "display_name": "另一个"}, headers=admin_h)
    assert r.status_code == 409 and r.json()["code"] == "ADMIN_USERNAME_EXISTS"
    # 创建停用账号
    r = client.post(
        "/api/v1/admin/accounts",
        json={"username": "sleepy", "display_name": "休眠账号", "password": "Sleep@12345", "role": "operator", "status": "disabled"},
        headers=admin_h,
    )
    assert r.status_code == 201 and r.json()["status"] == "disabled"
    r = client.post("/api/v1/admin/auth/login", json={"username": "sleepy", "password": "Sleep@12345"})
    assert r.status_code == 403 and r.json()["code"] == "ACCOUNT_DISABLED"
    # 审计不泄露密码
    logs = _audit(db, "admin_account.create")
    assert len(logs) == 2
    assert logs[0].detail == {"username": "operator1", "display_name": "运营一号", "role": "operator", "status": "active"}
    assert "Oper@123456" not in str(logs[0].detail)

    # 运营角色不能访问账号 / 日志，但业务接口正常
    op_h = login_admin(client, "operator1", "Oper@123456")
    for method, path in (
        ("get", "/api/v1/admin/accounts"),
        ("post", "/api/v1/admin/accounts"),
        ("patch", f"/api/v1/admin/accounts/{op1['id']}"),
        ("put", f"/api/v1/admin/accounts/{op1['id']}/password"),
        ("get", "/api/v1/admin/audit-logs"),
        ("get", "/api/v1/admin/audit-logs/actions"),
        ("get", "/api/v1/admin/audit-logs/1"),
    ):
        kwargs = {"json": {}} if method in ("post", "patch", "put") else {}
        r = getattr(client, method)(path, headers=op_h, **kwargs)
        assert r.status_code == 403 and r.json()["code"] == "AUTH_FORBIDDEN", (method, path)
    assert client.get("/api/v1/admin/dashboard/overview", headers=op_h).status_code == 200

    # 编辑校验
    url = f"/api/v1/admin/accounts/{op1['id']}"
    for body in ({}, {"display_name": None}, {"display_name": ""}, {"role": None}, {"status": None}, {"role": "boss"}):
        r = client.patch(url, json=body, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", body
    # 改显示名 + 升为超管
    r = client.patch(url, json={"display_name": "运营改名", "role": "super_admin"}, headers=admin_h)
    assert r.status_code == 200 and r.json()["display_name"] == "运营改名" and r.json()["role"] == "super_admin"
    # 禁用 → 旧令牌立即失效、无法登录
    r = client.patch(url, json={"status": "disabled"}, headers=admin_h)
    assert r.status_code == 200 and r.json()["status"] == "disabled"
    r = client.get("/api/v1/admin/dashboard/overview", headers=op_h)
    assert r.status_code == 403 and r.json()["code"] == "ACCOUNT_DISABLED"
    r = client.post("/api/v1/admin/auth/login", json={"username": "operator1", "password": "Oper@123456"})
    assert r.status_code == 403 and r.json()["code"] == "ACCOUNT_DISABLED"
    # 还原为启用运营
    r = client.patch(url, json={"role": "operator", "status": "active"}, headers=admin_h)
    assert r.status_code == 200 and r.json()["role"] == "operator" and r.json()["status"] == "active"
    # 无变化不写日志
    assert client.patch(url, json={"display_name": "运营改名"}, headers=admin_h).status_code == 200

    ups = _audit(db, "admin_account.update")
    assert len(ups) == 3
    assert ups[0].detail == {
        "display_name": {"from": "运营一号", "to": "运营改名"},
        "role": {"from": "operator", "to": "super_admin"},
    }
    assert ups[1].detail == {"status": {"from": "active", "to": "disabled"}}
    assert ups[2].detail == {
        "role": {"from": "super_admin", "to": "operator"},
        "status": {"from": "disabled", "to": "active"},
    }

    # 不能禁用 / 降级自己（改显示名允许）
    me = f"/api/v1/admin/accounts/{admin_id}"
    for body in ({"role": "operator"}, {"status": "disabled"}):
        r = client.patch(me, json=body, headers=admin_h)
        assert r.status_code == 409 and r.json()["code"] == "CANNOT_MODIFY_SELF", body
    r = client.patch(me, json={"display_name": "店主"}, headers=admin_h)
    assert r.status_code == 200 and r.json()["display_name"] == "店主" and r.json()["role"] == "super_admin"
    # 不存在
    assert client.patch("/api/v1/admin/accounts/999999", json={"display_name": "x"}, headers=admin_h).status_code == 404
    assert client.put("/api/v1/admin/accounts/999999/password", json={"new_password": "Newpass123"}, headers=admin_h).status_code == 404

    # 仅剩一个启用超管时服务层兜底拒绝降级（API 路径会先被 CANNOT_MODIFY_SELF 拦截）
    with SessionLocal() as s:
        actor = s.get(AdminUser, op1["id"])
        assert actor is not None
        with pytest.raises(AppError) as excinfo:
            admin_account_service.update_account(s, admin_id, AdminAccountUpdate(role="operator"), actor, None)
        assert excinfo.value.status_code == 409 and excinfo.value.code == "LAST_SUPER_ADMIN"

    # 重置密码：弱密码 422，成功后旧令牌与旧密码失效
    pw_url = f"/api/v1/admin/accounts/{op1['id']}/password"
    for weak in ("short1", "abcdefgh", "12345678"):
        r = client.put(pw_url, json={"new_password": weak}, headers=admin_h)
        assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR", weak
    assert client.put(pw_url, json={"new_password": "Newpass123"}, headers=admin_h).status_code == 204
    r = client.get("/api/v1/admin/dashboard/overview", headers=op_h)
    assert r.status_code == 401 and r.json()["code"] == "AUTH_TOKEN_INVALID"
    r = client.post("/api/v1/admin/auth/login", json={"username": "operator1", "password": "Oper@123456"})
    assert r.status_code == 401 and r.json()["code"] == "AUTH_INVALID_CREDENTIALS"
    op_new = login_admin(client, "operator1", "Newpass123")
    assert client.get("/api/v1/admin/dashboard/overview", headers=op_new).status_code == 200
    resets = _audit(db, "admin_account.password_reset")
    assert len(resets) == 1 and resets[0].detail == {"username": "operator1"}


# ==========================================================================
# 操作日志
# ==========================================================================
def test_admin_audit_logs_query_detail_and_actions(client, catalog, db):
    t, admin_h = catalog
    # 追加有代表性的日志
    r = client.post(
        "/api/v1/admin/accounts",
        json={"username": "audit_op", "display_name": "日志运营", "password": "Oper@123456", "role": "operator"},
        headers=admin_h,
    )
    assert r.status_code == 201
    op_id = r.json()["id"]
    op_h = login_admin(client, "audit_op", "Oper@123456")
    r = client.post("/api/v1/admin/banners", json={"title": "日志轮播", "image_url": "/uploads/test/log.png"}, headers=op_h)
    assert r.status_code == 201
    banner_id = r.json()["id"]
    r = client.put("/api/v1/admin/settings", json={"settings": {"shop.shipping_fee": 900}}, headers=admin_h)
    assert r.status_code == 200, r.text

    db.expire_all()
    total_logs = int(db.scalar(select(func.count(AdminAuditLog.id))) or 0)
    assert total_logs >= 10

    resp = client.get("/api/v1/admin/audit-logs", params={"page_size": 100}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == total_logs and len(body["items"]) == total_logs
    latest = body["items"][0]
    assert set(latest) == {
        "id",
        "created_at",
        "admin_id",
        "admin_username",
        "action",
        "target_type",
        "target_id",
        "detail",
        "ip",
    }
    assert latest["action"] == "settings.update" and latest["admin_username"] == "admin"
    assert latest["detail"]["changes"] == {"shop.shipping_fee": {"from": 800, "to": 900}}
    ids = [i["id"] for i in body["items"]]
    assert ids == sorted(ids, reverse=True)

    # 动作筛选
    r = client.get("/api/v1/admin/audit-logs", params={"action": "banner.create", "page_size": 100}, headers=admin_h).json()
    assert r["total"] == 1 and r["items"][0]["action"] == "banner.create"
    banner_log = r["items"][0]
    assert banner_log["admin_username"] == "audit_op" and banner_log["admin_id"] == op_id
    assert banner_log["target_type"] == "banner" and banner_log["target_id"] == str(banner_id)
    assert banner_log["detail"] == {"title": "日志轮播", "is_active": True, "sort_order": 0}
    # 操作人筛选
    r = client.get("/api/v1/admin/audit-logs", params={"admin_id": op_id, "page_size": 100}, headers=admin_h).json()
    assert r["total"] == 2 and all(i["admin_id"] == op_id for i in r["items"])
    assert {i["action"] for i in r["items"]} == {"auth.login", "banner.create"}
    # 组合筛选
    r = client.get("/api/v1/admin/audit-logs", params={"admin_id": op_id, "action": "banner.create"}, headers=admin_h).json()
    assert r["total"] == 1
    # 时间范围
    assert client.get("/api/v1/admin/audit-logs", params={"date_from": "2099-01-01T00:00:00Z"}, headers=admin_h).json()["total"] == 0
    assert client.get("/api/v1/admin/audit-logs", params={"date_to": "2000-01-01T00:00:00Z"}, headers=admin_h).json()["total"] == 0
    assert (
        client.get(
            "/api/v1/admin/audit-logs",
            params={"date_from": "2000-01-01T00:00:00Z", "date_to": "2099-01-01T00:00:00Z", "page_size": 100},
            headers=admin_h,
        ).json()["total"]
        == total_logs
    )
    resp = client.get(
        "/api/v1/admin/audit-logs",
        params={"date_from": "2099-01-01T00:00:00Z", "date_to": "2000-01-01T00:00:00Z"},
        headers=admin_h,
    )
    assert resp.status_code == 422 and resp.json()["details"][0]["field"] == "date_to"
    # 分页
    p1 = client.get("/api/v1/admin/audit-logs", params={"page": 1, "page_size": 5}, headers=admin_h).json()
    p2 = client.get("/api/v1/admin/audit-logs", params={"page": 2, "page_size": 5}, headers=admin_h).json()
    assert p1["total"] == total_logs and len(p1["items"]) == 5 and len(p2["items"]) == 5
    assert {i["id"] for i in p1["items"]}.isdisjoint({i["id"] for i in p2["items"]})

    # 详情
    resp = client.get(f"/api/v1/admin/audit-logs/{banner_log['id']}", headers=admin_h)
    assert resp.status_code == 200 and resp.json() == banner_log
    resp404 = client.get("/api/v1/admin/audit-logs/999999", headers=admin_h)
    assert resp404.status_code == 404 and resp404.json()["code"] == "NOT_FOUND"

    # 动作枚举（含中文名称，按预定义顺序，不重复）
    actions = client.get("/api/v1/admin/audit-logs/actions", headers=admin_h).json()
    assert isinstance(actions, list) and len(actions) >= 8
    amap = {a["action"]: a["label"] for a in actions}
    assert len(amap) == len(actions)
    assert amap["auth.login"] == "后台登录"
    assert amap["banner.create"] == "新增轮播图"
    assert amap["settings.update"] == "修改站点设置"
    assert amap["admin_account.create"] == "新建管理员"
    for expected in ("product.create", "category.create", "character.create", "tag.create"):
        assert expected in amap
    # 未出现过的动作不列出
    assert "order.ship" not in amap

    # 仅超管可访问
    assert client.get("/api/v1/admin/audit-logs", headers=op_h).status_code == 403
    assert client.get(f"/api/v1/admin/audit-logs/{banner_log['id']}", headers=op_h).status_code == 403
    assert client.get("/api/v1/admin/audit-logs/actions", headers=op_h).status_code == 403
