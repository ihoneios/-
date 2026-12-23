from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.defaults import DEFAULT_SETTINGS
from app.core.timeutil import utcnow
from app.models.audit import AdminAuditLog
from app.models.content import SiteSetting
from tests.helpers import (
    OPERATOR_PASSWORD,
    admin_headers,
    create_admin,
)

PREFIX = "/api/v1"


def _banner(**overrides):
    data = {
        "title": "星海旅人 新刊预售",
        "eyebrow": "NEW RELEASE",
        "sub_copy": "限量特典开启",
        "theme": "A",
        "link_type": "presale",
        "link_url": "/presale",
        "sort_order": 0,
        "is_active": True,
    }
    data.update(overrides)
    return data


def test_admin_banners_crud_limits_and_audit(client, db):
    create_admin(db)
    headers = admin_headers(client)

    bad_link = client.post(
        f"{PREFIX}/admin/banners", json=_banner(link_type="external", link_url="/presale"), headers=headers
    )
    assert bad_link.status_code == 422 and bad_link.json()["code"] == "VALIDATION_ERROR"
    bad_window = client.post(
        f"{PREFIX}/admin/banners",
        json=_banner(start_at=(utcnow() + timedelta(days=2)).isoformat(),
                     end_at=(utcnow() + timedelta(days=1)).isoformat()),
        headers=headers,
    )
    assert bad_window.status_code == 422

    created = client.post(f"{PREFIX}/admin/banners", json=_banner(), headers=headers)
    assert created.status_code == 201, created.text
    bid = created.json()["id"]
    assert created.json()["theme"] == "A" and "image_url" not in created.json()

    patched = client.patch(
        f"{PREFIX}/admin/banners/{bid}",
        json={"title": "改标题", "start_at": (utcnow() + timedelta(days=1)).isoformat()},
        headers=headers,
    )
    assert patched.status_code == 200 and patched.json()["title"] == "改标题"
    assert patched.json()["start_at"] is not None
    cleared = client.patch(
        f"{PREFIX}/admin/banners/{bid}", json={"start_at": None}, headers=headers
    )
    assert cleared.status_code == 200 and cleared.json()["start_at"] is None
    assert client.get(f"{PREFIX}/admin/banners/{bid}", headers=headers).status_code == 200

    # 同时启用上限 5、总数上限 10
    for i in range(4):
        assert client.post(
            f"{PREFIX}/admin/banners", json=_banner(title=f"启用 {i}", sort_order=i + 1), headers=headers
        ).status_code == 201
    over_active = client.post(
        f"{PREFIX}/admin/banners", json=_banner(title="第 6 条启用"), headers=headers
    )
    assert over_active.status_code == 409 and over_active.json()["code"] == "BANNER_LIMIT_EXCEEDED"
    for i in range(5):
        assert client.post(
            f"{PREFIX}/admin/banners",
            json=_banner(title=f"停用 {i}", is_active=False, sort_order=i + 6),
            headers=headers,
        ).status_code == 201
    over_total = client.post(
        f"{PREFIX}/admin/banners", json=_banner(title="第 11 条"), headers=headers
    )
    assert over_total.status_code == 409 and over_total.json()["code"] == "BANNER_LIMIT_EXCEEDED"

    assert client.delete(f"{PREFIX}/admin/banners/{bid}", headers=headers).status_code == 204
    assert client.get(f"{PREFIX}/admin/banners/{bid}", headers=headers).json()["code"] == "BANNER_NOT_FOUND"
    db.expire_all()
    actions = set(db.scalars(select(AdminAuditLog.action)).all())
    assert {"banner.create", "banner.update", "banner.delete"} <= actions


def test_admin_announcements_crud_and_audit(client, db):
    create_admin(db)
    headers = admin_headers(client)

    created = client.post(
        f"{PREFIX}/admin/announcements",
        json={"title": "上线公告", "content": "欢迎光临", "is_pinned": True},
        headers=headers,
    )
    assert created.status_code == 201 and created.json()["is_pinned"] is True
    aid = created.json()["id"]
    assert client.get(f"{PREFIX}/announcements").json()["total"] == 1

    patched = client.patch(
        f"{PREFIX}/admin/announcements/{aid}", json={"content": "更新后的正文", "is_active": False}, headers=headers
    )
    assert patched.status_code == 200 and patched.json()["content"] == "更新后的正文"
    assert client.get(f"{PREFIX}/announcements").json()["total"] == 0
    assert client.get(f"{PREFIX}/admin/announcements", params={"is_active": "false"}, headers=headers).json()["total"] == 1
    assert client.get(f"{PREFIX}/admin/announcements/{aid}", headers=headers).status_code == 200

    assert client.delete(f"{PREFIX}/admin/announcements/{aid}", headers=headers).status_code == 204
    assert client.get(f"{PREFIX}/admin/announcements/{aid}", headers=headers).json()["code"] == "ANNOUNCEMENT_NOT_FOUND"
    db.expire_all()
    actions = set(db.scalars(select(AdminAuditLog.action)).all())
    assert {"announcement.create", "announcement.update", "announcement.delete"} <= actions


def test_admin_settings_super_admin_only_and_validation(client, db):
    create_admin(db)
    create_admin(db, username="operator", password=OPERATOR_PASSWORD, role="operator", display_name="小运营")
    super_headers = admin_headers(client)
    op_headers = admin_headers(client, "operator", OPERATOR_PASSWORD)

    assert client.get(f"{PREFIX}/admin/settings", headers=op_headers).json() == DEFAULT_SETTINGS
    forbidden = client.put(
        f"{PREFIX}/admin/settings", json={"settings": {"shop.shipping_fee": 1000}}, headers=op_headers
    )
    assert forbidden.status_code == 403 and forbidden.json()["code"] == "AUTH_FORBIDDEN"

    invalid = client.put(
        f"{PREFIX}/admin/settings",
        json={"settings": {"shop.shipping_fee": -1, "unknown.key": "x"}},
        headers=super_headers,
    )
    assert invalid.status_code == 422 and invalid.json()["code"] == "SETTING_INVALID"
    assert {item["key"] for item in invalid.json()["details"]} == {"shop.shipping_fee", "unknown.key"}
    assert db.scalar(select(SiteSetting).where(SiteSetting.key == "shop.shipping_fee")) is None

    ok = client.put(
        f"{PREFIX}/admin/settings",
        json={"settings": {"shop.shipping_fee": 1000, "site.name": "星海小铺"}},
        headers=super_headers,
    )
    assert ok.status_code == 200 and ok.json()["shop.shipping_fee"] == 1000
    public = client.get(f"{PREFIX}/settings/public").json()
    assert public["shipping_fee"] == 1000 and public["site_name"] == "星海小铺"
    db.expire_all()
    row = db.get(SiteSetting, "shop.shipping_fee")
    assert row.value_json == 1000 and row.updated_by is not None
    assert db.scalar(select(AdminAuditLog.action).where(AdminAuditLog.action == "settings.update").limit(1)) == "settings.update"
