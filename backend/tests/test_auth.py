"""阶段二：前台认证与账户 U01–U06 + 登录 / 注册限流 + 令牌域隔离。"""
from __future__ import annotations

from app.core.rate_limit import login_limiter, register_limiter
from app.models.enums import UserRole, UserStatus
from app.models.user import User
from tests.helpers import fresh_user, ADMIN_PASSWORD, BUYER_PASSWORD, bearer, create_admin, create_buyer, login_buyer

PREFIX = "/api/v1"


def test_register_creates_buyer_and_returns_token_pair(client, db):
    resp = client.post(
        f"{PREFIX}/auth/register",
        json={"email": " New.Star@Example.com ", "password": "Star@2026", "nickname": " 星屑 "},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 7200
    assert body["access_token"] and body["refresh_token"]
    assert body["user"]["email"] == "new.star@example.com"
    assert body["user"]["nickname"] == "星屑"
    assert body["user"]["status"] == "active"

    user = fresh_user(db, body["user"]["id"])
    assert user.role == UserRole.USER.value
    assert user.username is None
    assert user.token_version == 0
    assert user.password_hash != "Star@2026"

    me = client.get(f"{PREFIX}/auth/me", headers=bearer(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["id"] == user.id
    assert me.json()["created_at"].endswith("Z")


def test_register_nickname_default_and_ignores_role_in_payload(client, db):
    resp = client.post(
        f"{PREFIX}/auth/register",
        json={
            "email": "longprefixname@example.com",
            "password": "Star@2026",
            "role": "super_admin",
            "status": "disabled",
            "token_version": 99,
        },
    )
    assert resp.status_code == 201, resp.text
    user = fresh_user(db, resp.json()["user"]["id"])
    assert user.role == UserRole.USER.value
    assert user.status == UserStatus.ACTIVE.value
    assert user.token_version == 0
    assert user.nickname == "longprefixname"


def test_register_validation_and_duplicate_email(client, db):
    bad = client.post(
        f"{PREFIX}/auth/register",
        json={"email": "a@example.com", "password": "onlyletters"},
    )
    assert bad.status_code == 422
    assert bad.json()["code"] == "VALIDATION_ERROR"
    assert bad.json()["details"]

    create_buyer(db, email="dup@example.com")
    dup = client.post(
        f"{PREFIX}/auth/register",
        json={"email": "DUP@Example.com", "password": "Star@2026"},
    )
    assert dup.status_code == 409
    assert dup.json()["code"] == "EMAIL_ALREADY_REGISTERED"


def test_login_normalizes_email_and_rejects_bad_password(client, db):
    create_buyer(db, email="case@example.com")
    ok = client.post(
        f"{PREFIX}/auth/login",
        json={"email": "  CASE@Example.com ", "password": BUYER_PASSWORD},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["user"]["email"] == "case@example.com"

    bad = client.post(
        f"{PREFIX}/auth/login",
        json={"email": "case@example.com", "password": "Wrong@12345"},
    )
    assert bad.status_code == 401
    assert bad.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    missing = client.post(
        f"{PREFIX}/auth/login",
        json={"email": "nobody@example.com", "password": BUYER_PASSWORD},
    )
    assert missing.status_code == 401
    assert missing.json()["code"] == "AUTH_INVALID_CREDENTIALS"


def test_disabled_account_cannot_login_or_reuse_token(client, db):
    user = create_buyer(db)
    pair = login_buyer(client)
    user.status = UserStatus.DISABLED.value
    db.commit()

    r = client.get(f"{PREFIX}/auth/me", headers=bearer(pair["access_token"]))
    assert r.status_code == 403
    assert r.json()["code"] == "ACCOUNT_DISABLED"
    disabled_login = client.post(
        f"{PREFIX}/auth/login", json={"email": user.email, "password": BUYER_PASSWORD}
    )
    assert disabled_login.status_code == 403
    assert disabled_login.json()["code"] == "ACCOUNT_DISABLED"


def test_token_version_bump_invalidates_access_and_refresh(client, db):
    create_buyer(db)
    pair = login_buyer(client)
    user = fresh_user(db, pair["user"]["id"])
    user.token_version += 1
    db.commit()

    me = client.get(f"{PREFIX}/auth/me", headers=bearer(pair["access_token"]))
    assert me.status_code == 401
    assert me.json()["code"] == "AUTH_TOKEN_INVALID"

    refresh = client.post(f"{PREFIX}/auth/refresh", json={"refresh_token": pair["refresh_token"]})
    assert refresh.status_code == 401
    assert refresh.json()["code"] == "AUTH_TOKEN_INVALID"


def test_refresh_rotates_pair_and_enforces_type_and_scope(client, db):
    create_buyer(db)
    pair = login_buyer(client)
    refreshed = client.post(f"{PREFIX}/auth/refresh", json={"refresh_token": pair["refresh_token"]})
    assert refreshed.status_code == 200
    body = refreshed.json()
    assert set(body) == {"access_token", "refresh_token", "token_type", "expires_in"}
    assert body["access_token"] != pair["access_token"]
    assert client.get(f"{PREFIX}/auth/me", headers=bearer(body["access_token"])).status_code == 200

    wrong_type = client.post(f"{PREFIX}/auth/refresh", json={"refresh_token": pair["access_token"]})
    assert wrong_type.status_code == 401
    assert wrong_type.json()["code"] == "AUTH_TOKEN_INVALID"

    admin = create_admin(db, username="boss", password=ADMIN_PASSWORD)
    admin_pair = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": admin.username, "password": ADMIN_PASSWORD}
    ).json()
    wrong_scope = client.post(
        f"{PREFIX}/auth/refresh", json={"refresh_token": admin_pair["refresh_token"]}
    )
    assert wrong_scope.status_code == 401
    assert wrong_scope.json()["code"] == "AUTH_TOKEN_INVALID"


def test_update_profile_and_change_password(client, db):
    create_buyer(db)
    pair = login_buyer(client)
    headers = bearer(pair["access_token"])

    updated = client.patch(f"{PREFIX}/users/me", json={"nickname": "新昵称"}, headers=headers)
    assert updated.status_code == 200
    assert updated.json()["nickname"] == "新昵称"
    assert fresh_user(db, pair["user"]["id"]).nickname == "新昵称"

    empty = client.patch(f"{PREFIX}/users/me", json={"nickname": "   "}, headers=headers)
    assert empty.status_code == 422

    wrong_old = client.put(
        f"{PREFIX}/users/me/password",
        json={"old_password": "Wrong@123", "new_password": "NewPass@2026"},
        headers=headers,
    )
    assert wrong_old.status_code == 401
    assert wrong_old.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    weak = client.put(
        f"{PREFIX}/users/me/password",
        json={"old_password": BUYER_PASSWORD, "new_password": "12345678"},
        headers=headers,
    )
    assert weak.status_code == 422

    changed = client.put(
        f"{PREFIX}/users/me/password",
        json={"old_password": BUYER_PASSWORD, "new_password": "NewPass@2026"},
        headers=headers,
    )
    assert changed.status_code == 204
    assert fresh_user(db, pair["user"]["id"]).token_version == 1

    assert client.get(f"{PREFIX}/auth/me", headers=headers).json()["code"] == "AUTH_TOKEN_INVALID"
    assert client.post(
        f"{PREFIX}/auth/refresh", json={"refresh_token": pair["refresh_token"]}
    ).json()["code"] == "AUTH_TOKEN_INVALID"
    assert client.post(
        f"{PREFIX}/auth/login", json={"email": pair["user"]["email"], "password": "NewPass@2026"}
    ).status_code == 200


def test_scope_isolation_and_missing_or_malformed_token(client, db):
    create_buyer(db)
    create_admin(db, username="boss", password=ADMIN_PASSWORD)
    user_pair = login_buyer(client)
    admin_pair = client.post(
        f"{PREFIX}/admin/auth/login", json={"username": "boss", "password": ADMIN_PASSWORD}
    ).json()

    no_token = client.get(f"{PREFIX}/auth/me")
    assert no_token.status_code == 401
    assert no_token.json()["code"] == "AUTH_UNAUTHORIZED"

    malformed = client.get(f"{PREFIX}/auth/me", headers={"Authorization": "Bearer not-a-jwt"})
    assert malformed.status_code == 401
    assert malformed.json()["code"] == "AUTH_TOKEN_INVALID"

    user_on_admin = client.get(f"{PREFIX}/admin/auth/me", headers=bearer(user_pair["access_token"]))
    assert user_on_admin.status_code == 401
    assert user_on_admin.json()["code"] == "AUTH_UNAUTHORIZED"

    admin_on_user = client.get(f"{PREFIX}/auth/me", headers=bearer(admin_pair["access_token"]))
    assert admin_on_user.status_code == 401
    assert admin_on_user.json()["code"] == "AUTH_UNAUTHORIZED"


def test_login_rate_limit_account_and_ip(client, db):
    create_buyer(db, email="victim@example.com")
    create_buyer(db, email="other@example.com")
    for _ in range(5):
        r = client.post(
            f"{PREFIX}/auth/login", json={"email": "victim@example.com", "password": "Wrong@123"}
        )
        assert r.status_code == 401

    locked = client.post(
        f"{PREFIX}/auth/login", json={"email": "victim@example.com", "password": BUYER_PASSWORD}
    )
    assert locked.status_code == 429
    assert locked.json()["code"] == "RATE_LIMITED"
    assert int(locked.headers["Retry-After"]) > 0

    # IP 维度同样被锁定：换正确账号也不能从同一 IP 继续尝试
    other = client.post(
        f"{PREFIX}/auth/login", json={"email": "other@example.com", "password": BUYER_PASSWORD}
    )
    assert other.status_code == 429

    login_limiter.clear()
    assert client.post(
        f"{PREFIX}/auth/login", json={"email": "victim@example.com", "password": BUYER_PASSWORD}
    ).status_code == 200


def test_register_rate_limit(client, db):
    for i in range(10):
        r = client.post(
            f"{PREFIX}/auth/register",
            json={"email": f"u{i}@example.com", "password": "Star@2026"},
        )
        assert r.status_code == 201, r.text
    blocked = client.post(
        f"{PREFIX}/auth/register",
        json={"email": "u10@example.com", "password": "Star@2026"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"
    register_limiter.clear()
