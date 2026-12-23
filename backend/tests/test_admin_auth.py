from __future__ import annotations

from sqlalchemy import select

from app.models.admin import AdminAuditLog
from tests.helpers import (
    ADMIN_PASSWORD,
    OPERATOR_PASSWORD,
    create_admin,
    login_admin,
)


def test_admin_login_me_and_audit_log(client, db):
    create_admin(db, "admin", ADMIN_PASSWORD, "super_admin", "店主")

    bad = client.post("/api/v1/admin/auth/login", json={"username": "admin", "password": "WrongPass1"})
    assert bad.status_code == 401
    assert bad.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    resp = client.post("/api/v1/admin/auth/login", json={"username": "admin", "password": ADMIN_PASSWORD})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["admin"]["username"] == "admin"
    assert data["admin"]["role"] == "super_admin"
    assert data["token_type"] == "bearer"

    headers = {"Authorization": f"Bearer {data['access_token']}"}
    me = client.get("/api/v1/admin/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["display_name"] == "店主"

    logs = db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "auth.login")).all()
    assert len(logs) == 1
    assert logs[0].admin_username == "admin"
    assert logs[0].target_type == "admin_user"

    # 刷新令牌
    refreshed = client.post("/api/v1/admin/auth/refresh", json={"refresh_token": data["refresh_token"]})
    assert refreshed.status_code == 200
    assert refreshed.json()["access_token"]

    # 前台 refresh 接口不接受后台刷新令牌
    wrong_scope = client.post("/api/v1/auth/refresh", json={"refresh_token": data["refresh_token"]})
    assert wrong_scope.status_code == 401


def test_disabled_admin_cannot_login(client, db):
    create_admin(db, "ghost", ADMIN_PASSWORD, "operator", status="disabled")
    resp = client.post("/api/v1/admin/auth/login", json={"username": "ghost", "password": ADMIN_PASSWORD})
    assert resp.status_code == 403
    assert resp.json()["code"] == "ACCOUNT_DISABLED"


def test_admin_password_change_invalidates_old_token(client, db):
    create_admin(db, "admin", ADMIN_PASSWORD, "super_admin")
    headers = login_admin(client)

    wrong = client.put(
        "/api/v1/admin/auth/password",
        json={"old_password": "Nope12345", "new_password": "NewAdmin123"},
        headers=headers,
    )
    assert wrong.status_code == 401

    ok = client.put(
        "/api/v1/admin/auth/password",
        json={"old_password": ADMIN_PASSWORD, "new_password": "NewAdmin123"},
        headers=headers,
    )
    assert ok.status_code == 204

    assert client.get("/api/v1/admin/auth/me", headers=headers).status_code == 401
    old_login = client.post("/api/v1/admin/auth/login", json={"username": "admin", "password": ADMIN_PASSWORD})
    assert old_login.status_code == 401
    new_login = client.post("/api/v1/admin/auth/login", json={"username": "admin", "password": "NewAdmin123"})
    assert new_login.status_code == 200

    logs = db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "auth.password_change")).all()
    assert len(logs) == 1


def test_operator_can_access_catalog_admin_but_not_settings_write(client, db):
    create_admin(db, "admin", ADMIN_PASSWORD, "super_admin")
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op_headers = login_admin(client, "operator", OPERATOR_PASSWORD)

    assert client.get("/api/v1/admin/auth/me", headers=op_headers).json()["role"] == "operator"
    # 运营可读设置、可管商品分类
    assert client.get("/api/v1/admin/settings", headers=op_headers).status_code == 200
    assert client.get("/api/v1/admin/categories", headers=op_headers).status_code == 200

    # 但修改设置需要超级管理员
    denied = client.put("/api/v1/admin/settings", json={"settings": {"shop.shipping_fee": 1000}}, headers=op_headers)
    assert denied.status_code == 403
    assert denied.json()["code"] == "AUTH_FORBIDDEN"


def test_user_token_cannot_access_admin(client):
    pair = client.post(
        "/api/v1/auth/register", json={"email": "plain@example.com", "password": "Abcd1234"}
    ).json()
    headers = {"Authorization": f"Bearer {pair['access_token']}"}
    resp = client.get("/api/v1/admin/products", headers=headers)
    assert resp.status_code == 401
