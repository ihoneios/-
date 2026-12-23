from __future__ import annotations

from sqlalchemy import select

from app.models.admin import AdminAuditLog
from tests.helpers import OPERATOR_PASSWORD, create_admin, login_admin


def test_admin_settings_get_defaults_and_update(client, db):
    create_admin(db)
    h = login_admin(client)

    got = client.get("/api/v1/admin/settings", headers=h)
    assert got.status_code == 200
    defaults = got.json()
    assert defaults["site.name"] == "次元小铺"
    assert defaults["shop.shipping_fee"] == 800
    assert defaults["shop.free_shipping_threshold"] == 9900
    assert defaults["shop.order_timeout_minutes"] == 15
    assert defaults["shop.low_stock_threshold"] == 5
    assert set(defaults) == {
        "site.name",
        "site.logo_url",
        "shop.shipping_fee",
        "shop.free_shipping_threshold",
        "shop.order_timeout_minutes",
        "shop.low_stock_threshold",
        "shop.disclaimer",
        "shop.contact",
        "shop.icp_no",
        "shop.presale_notice",
    }

    r = client.put(
        "/api/v1/admin/settings",
        json={
            "settings": {
                "site.name": "  星屑集市  ",
                "shop.shipping_fee": 1200,
                "shop.free_shipping_threshold": 0,
                "shop.order_timeout_minutes": 30,
                "shop.low_stock_threshold": 3,
                "site.logo_url": "/uploads/logo.png",
                "shop.icp_no": "沪ICP备00000000号-1",
                "shop.presale_notice": "预售商品截单后按付款顺序发货。",
            }
        },
        headers=h,
    )
    assert r.status_code == 200, r.text
    updated = r.json()
    assert updated["site.name"] == "星屑集市"
    assert updated["shop.shipping_fee"] == 1200
    assert updated["shop.free_shipping_threshold"] == 0
    assert updated["shop.order_timeout_minutes"] == 30
    assert updated["shop.low_stock_threshold"] == 3
    assert updated["shop.presale_notice"] == "预售商品截单后按付款顺序发货。"

    public = client.get("/api/v1/settings/public").json()
    assert public["site_name"] == "星屑集市"
    assert public["shipping_fee"] == 1200
    assert public["free_shipping_threshold"] == 0
    assert public["logo_url"] == "/uploads/logo.png"
    assert public["icp_no"] == "沪ICP备00000000号-1"
    assert public["presale_notice"] == "预售商品截单后按付款顺序发货。"

    # 审计日志记录了变更前后值
    logs = db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "settings.update")).all()
    assert len(logs) == 1
    changes = logs[0].detail["changes"]
    assert changes["shop.shipping_fee"] == {"from": 800, "to": 1200}
    assert changes["shop.order_timeout_minutes"] == {"from": 15, "to": 30}

    # 无实际变化不写日志
    client.put("/api/v1/admin/settings", json={"settings": {"shop.shipping_fee": 1200}}, headers=h)
    assert len(db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "settings.update")).all()) == 1


def test_admin_settings_validation(client, db):
    create_admin(db)
    h = login_admin(client)

    def put(settings_payload: dict):
        return client.put("/api/v1/admin/settings", json={"settings": settings_payload}, headers=h)

    cases = [
        {"shop.shipping_fee": -1},
        {"shop.shipping_fee": 50001},
        {"shop.shipping_fee": "800"},
        {"shop.shipping_fee": True},
        {"shop.free_shipping_threshold": -5},
        {"shop.order_timeout_minutes": 3},
        {"shop.order_timeout_minutes": 121},
        {"shop.low_stock_threshold": 1000},
        {"shop.low_stock_threshold": 1.5},
        {"site.name": ""},
        {"site.name": "x" * 31},
        {"site.logo_url": "javascript:alert(1)"},
        {"shop.disclaimer": "x" * 2001},
        {"shop.contact": "x" * 201},
        {"shop.icp_no": "x" * 51},
        {"shop.presale_notice": "x" * 2001},
    ]
    for payload in cases:
        r = put(payload)
        assert r.status_code == 422, payload
        assert r.json()["code"] == "SETTING_INVALID", payload
        assert r.json()["details"][0]["key"] == next(iter(payload))

    # 未知配置项
    r = put({"shop.unknown": 1})
    assert r.status_code == 422 and r.json()["code"] == "SETTING_INVALID"

    # 多个非法项一次性返回
    r = put({"shop.shipping_fee": -1, "shop.order_timeout_minutes": 999})
    assert r.status_code == 422
    assert {d["key"] for d in r.json()["details"]} == {"shop.shipping_fee", "shop.order_timeout_minutes"}
    # 整体不生效
    assert client.get("/api/v1/admin/settings", headers=h).json()["shop.shipping_fee"] == 800

    # 缺少 settings 字段
    assert client.put("/api/v1/admin/settings", json={}, headers=h).status_code == 422


def test_operator_read_only_settings(client, db):
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)
    assert client.get("/api/v1/admin/settings", headers=op).status_code == 200
    r = client.put("/api/v1/admin/settings", json={"settings": {"site.name": "改名"}}, headers=op)
    assert r.status_code == 403 and r.json()["code"] == "AUTH_FORBIDDEN"
    assert client.get("/api/v1/admin/settings", headers=op).json()["site.name"] == "次元小铺"

    # 未登录不可读写
    assert client.get("/api/v1/admin/settings").status_code == 401
    assert client.put("/api/v1/admin/settings", json={"settings": {}}).status_code == 401
