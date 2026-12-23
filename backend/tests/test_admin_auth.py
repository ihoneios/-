"""阶段二：后台认证 A01–A04 + 角色 / 令牌域 + 审计落库。"""
from __future__ import annotations

from app.models.audit import AdminAuditLog
from app.models.enums import UserRole, UserStatus
from app.models.user import User
from tests.helpers import (
    fresh_user,
    ADMIN_PASSWORD,
    BUYER_PASSWORD,
    OPERATOR_PASSWORD,
    bearer,
    create_admin,
    create_buyer,
    login_admin,
)

PREFIX = "/api/v1"


def test_admin_login_and_me_uses_users_table_with_display_name(client, db):
    admin = create_admin(db, username="boss", display_name="大店主")
    body = login_admin(client, "boss", ADMIN_PASSWORD)
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 7200
    assert body["admin"] == {
        "id": admin.id,
        "username": "boss",
        "display_name": "大店主",
        "role": "super_admin",
        "status": "active",
        "created_at": body["admin"]["created_at"],
        "last_login_at": body["admin"]["last_login_at"],
    }
    assert body["admin"]["last_login_at"] is not None

    me = client.get(f"{PREFIX}/admin/auth/me", headers=bearer(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["display_name"] == "大店主"

    db.expire_all()
    log = db.query(AdminAuditLog).filter(AdminAuditLog.action == "auth.login").one()
    assert log.admin_id == admin.id
    assert log.admin_username == "boss"
    assert log.detail_json == {"username": "boss"}


def test_operator_login_and_buyer_cannot_login_admin(client, db):
    create_admin(db, username="op1", password=OPERATOR_PASSWORD, role=UserRole.OPERATOR.value, display_name="小运营")
    create_buyer(db, email="buyer@example.com")
    op = login_admin(client, "op1", OPERATOR_PASSWORD)
    assert op["admin"]["role"] == "operator"
    assert op["admin"]["display_name"] == "小运营"

    buyer_as_admin = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": "buyer@example.com", "password": BUYER_PASSWORD}
    )
    assert buyer_as_admin.status_code == 401
    assert buyer_as_admin.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    wrong = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": "op1", "password": "Wrong@123"}
    )
    assert wrong.status_code == 401
    assert wrong.json()["code"] == "AUTH_INVALID_CREDENTIALS"


def test_disabled_admin_cannot_login_or_reuse_token(client, db):
    admin = create_admin(db, username="boss")
    pair = login_admin(client, "boss")
    admin.status = UserStatus.DISABLED.value
    db.commit()

    me = client.get(f"{PREFIX}/admin/auth/me", headers=bearer(pair["access_token"]))
    assert me.status_code == 403
    assert me.json()["code"] == "ACCOUNT_DISABLED"
    assert "超级管理员" in me.json()["message"]

    r = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": "boss", "password": ADMIN_PASSWORD}
    )
    assert r.status_code == 403
    assert r.json()["code"] == "ACCOUNT_DISABLED"


def test_admin_refresh_scope_isolation(client, db):
    create_admin(db, username="boss")
    create_buyer(db)
    pair = login_admin(client, "boss")
    refreshed = client.post(
        f"{PREFIX}/admin/auth/refresh", json={"refresh_token": pair["refresh_token"]}
    )
    assert refreshed.status_code == 200
    assert set(refreshed.json()) == {"access_token", "refresh_token", "token_type", "expires_in"}
    assert client.get(
        f"{PREFIX}/admin/auth/me", headers=bearer(refreshed.json()["access_token"])
    ).status_code == 200

    buyer_pair = client.post(
        f"{PREFIX}/auth/login", json={"email": "buyer@example.com", "password": BUYER_PASSWORD}
    ).json()
    assert client.post(
        f"{PREFIX}/admin/auth/refresh", json={"refresh_token": buyer_pair["refresh_token"]}
    ).json()["code"] == "AUTH_TOKEN_INVALID"


def test_admin_change_password_invalidates_tokens_and_writes_audit(client, db):
    admin = create_admin(db, username="op1", password=OPERATOR_PASSWORD, role=UserRole.OPERATOR.value)
    pair = login_admin(client, "op1", OPERATOR_PASSWORD)
    headers = bearer(pair["access_token"])

    wrong = client.put(
        f"{PREFIX}/admin/auth/password",
        json={"old_password": "Wrong@123", "new_password": "NewAdmin@2026"},
        headers=headers,
    )
    assert wrong.status_code == 401
    assert wrong.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    ok = client.put(
        f"{PREFIX}/admin/auth/password",
        json={"old_password": OPERATOR_PASSWORD, "new_password": "NewAdmin@2026"},
        headers=headers,
    )
    assert ok.status_code == 204
    assert fresh_user(db, admin.id).token_version == 1
    assert client.get(f"{PREFIX}/admin/auth/me", headers=headers).json()["code"] == "AUTH_TOKEN_INVALID"
    assert client.post(
        f"{PREFIX}/admin/auth/refresh", json={"refresh_token": pair["refresh_token"]}
    ).status_code == 401
    assert login_admin(client, "op1", "NewAdmin@2026")["admin"]["id"] == admin.id

    db.expire_all()
    logs = db.query(AdminAuditLog).filter(AdminAuditLog.action == "auth.password_change").all()
    assert len(logs) == 1
    assert logs[0].admin_id == admin.id


def test_admin_login_rate_limit(client, db):
    create_admin(db, username="boss")
    for _ in range(5):
        r = client.post(
            f"{PREFIX}/admin/auth/login", json={"username": "boss", "password": "Wrong@123"}
        )
        assert r.status_code == 401
    locked = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": "boss", "password": ADMIN_PASSWORD}
    )
    assert locked.status_code == 429
    assert locked.json()["code"] == "RATE_LIMITED"
    assert int(locked.headers["Retry-After"]) > 0
