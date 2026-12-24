"""后台数据看板 A05 与用户运营 A38–A40 测试。"""
from __future__ import annotations

from sqlalchemy import select, text

from app.models.audit import AdminAuditLog
from app.models.enums import UserRole, UserStatus
from app.models.user import User
from tests.helpers import (
    admin_headers,
    buyer_headers,
    create_admin,
    create_buyer,
    create_category,
    create_product,
)

PREFIX = "/api/v1"


def _setup(client, db):
    buyer = create_buyer(db, email="buyer@example.com", nickname="小星")
    create_admin(db, display_name="店主")
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    p1 = create_product(db, leaf.id, title="现货 A", stock=20, price=3500)
    p2 = create_product(db, leaf.id, title="现货 B", status="off_sale", stock=2, price=1000)
    return buyer, p1, p2


def test_dashboard_overview_metrics_and_ranges(client, db):
    _, p1, p2 = _setup(client, db)
    ah = admin_headers(client)
    bh = buyer_headers(client)

    r = client.post(
        f"{PREFIX}/addresses",
        json={
            "receiver_name": "星野",
            "phone": "13800001234",
            "province": "上海市",
            "city": "上海市",
            "district": "徐汇区",
            "detail": "某某路 1 号",
        },
        headers=bh,
    )
    address_id = r.json()["id"]
    sku_id = db.execute(text("SELECT id FROM product_skus WHERE product_id = :pid"), {"pid": p1.id}).scalar_one()
    order = client.post(
        f"{PREFIX}/orders",
        json={
            "address_id": address_id,
            "buy_now_items": [{"sku_id": sku_id, "quantity": 2}],
            "client_token": "tok-dash-001",
        },
        headers=bh,
    ).json()
    client.post(f"{PREFIX}/orders/{order['order_no']}/pay", headers=bh)

    today = client.get(f"{PREFIX}/admin/dashboard/overview?range=today", headers=ah).json()
    assert today["product_count"] == 2
    assert today["on_sale_product_count"] == 1
    assert today["order_count"] == today["paid_order_count"] == 1
    assert today["gmv"] == 7800  # 商品 7000 + 运费 800（未达包邮门槛 9900）
    assert today["avg_order_value"] == 7800
    assert today["pending_ship_count"] == 1
    assert today["low_stock_sku_count"] == 1  # 启用 SKU 库存 ≤5 均提醒（含下架商品 B）
    assert len(today["sales_trend"]) == 1
    assert today["sales_trend"][0]["gmv"] == 7800
    assert today["top_products"][0]["product_id"] == p1.id
    assert today["top_products"][0]["sold_quantity"] == 2
    assert today["top_products"][0]["gmv"] == 7000  # Top 商品 GMV 按明细小计

    week = client.get(f"{PREFIX}/admin/dashboard/overview?range=7d", headers=ah).json()
    assert len(week["sales_trend"]) == 7
    assert sum(point["gmv"] for point in week["sales_trend"]) == 7800
    status = {item["status"]: item["count"] for item in week["status_distribution"]}
    assert status["paid"] == 1
    assert client.get(f"{PREFIX}/admin/dashboard/overview?range=30d", headers=ah).json()["range"] == "30d"


def test_customers_list_detail_status_and_admin_exclusion(client, db):
    buyer = create_buyer(db, email="buyer@example.com", nickname="小星")
    create_admin(db, display_name="店主")
    ah = admin_headers(client)
    bh = buyer_headers(client)

    listed = client.get(f"{PREFIX}/admin/customers", headers=ah).json()
    assert listed["total"] == 1  # 后台账号不出现在买家列表
    assert listed["items"][0]["id"] == buyer.id
    assert listed["items"][0]["order_count"] == 0
    assert listed["items"][0]["total_paid_amount"] == 0

    detail = client.get(f"{PREFIX}/admin/customers/{buyer.id}", headers=ah).json()
    assert detail["email"] == "buyer@example.com"

    # 不能把后台账号当买家查询或启停
    admins = db.scalars(select(User).where(User.role == UserRole.SUPER_ADMIN.value)).all()
    assert client.get(f"{PREFIX}/admin/customers/{admins[0].id}", headers=ah).json()["code"] == "USER_NOT_FOUND"
    assert client.put(
        f"{PREFIX}/admin/customers/{admins[0].id}/status", json={"status": "disabled"}, headers=ah
    ).json()["code"] == "USER_NOT_FOUND"

    # 禁用买家 → 写审计且旧令牌失效
    r = client.put(
        f"{PREFIX}/admin/customers/{buyer.id}/status", json={"status": "disabled"}, headers=ah
    )
    assert r.status_code == 200 and r.json()["status"] == UserStatus.DISABLED.value
    assert client.get(f"{PREFIX}/auth/me", headers=bh).json()["code"] in ("AUTH_TOKEN_INVALID", "ACCOUNT_DISABLED")
    db.expire_all()
    assert "customer.status" in set(db.scalars(select(AdminAuditLog.action)).all())
    assert client.get(f"{PREFIX}/admin/customers", headers=bh).status_code == 401
