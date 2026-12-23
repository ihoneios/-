from __future__ import annotations

from sqlalchemy import select

from app.core.rate_limit import login_limiter
from app.models.enums import UserStatus
from app.models.user import User
from tests.helpers import USER_PASSWORD, create_admin, login_admin, register_user


def test_register_login_refresh_and_profile(client, db):
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": "NewUser@Example.com", "password": "Abcd1234", "nickname": "  小新  "},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["expires_in"] == 7200
    assert data["user"]["email"] == "newuser@example.com"
    assert data["user"]["nickname"] == "小新"
    assert data["user"]["created_at"].endswith("Z")

    headers = {"Authorization": f"Bearer {data['access_token']}"}
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "newuser@example.com"

    # 修改昵称
    patched = client.patch("/api/v1/users/me", json={"nickname": "新名字"}, headers=headers)
    assert patched.status_code == 200
    assert patched.json()["nickname"] == "新名字"

    # 刷新令牌
    refreshed = client.post("/api/v1/auth/refresh", json={"refresh_token": data["refresh_token"]})
    assert refreshed.status_code == 200
    new_pair = refreshed.json()
    assert new_pair["access_token"] and new_pair["refresh_token"]
    assert "user" not in new_pair

    # 刷新令牌不能当访问令牌用
    bad = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {data['refresh_token']}"})
    assert bad.status_code == 401
    assert bad.json()["code"] == "AUTH_TOKEN_INVALID"


def test_register_default_nickname(client):
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": "abcdefghijklmnopqrstuvwxyz@example.com", "password": "Abcd1234"},
    )
    assert resp.status_code == 201
    assert resp.json()["user"]["nickname"] == "abcdefghijklmnopqrst"


def test_register_duplicate_email_case_insensitive(client):
    register_user(client, "dup@example.com")
    resp = client.post("/api/v1/auth/register", json={"email": "DUP@example.com", "password": "Abcd1234"})
    assert resp.status_code == 409
    assert resp.json()["code"] == "EMAIL_ALREADY_REGISTERED"


def test_register_validation_errors(client):
    resp = client.post("/api/v1/auth/register", json={"email": "not-an-email", "password": "Abcd1234"})
    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"
    assert any(d["field"] == "email" for d in resp.json()["details"])

    for weak in ("short1", "alllettersonly", "12345678", "a1"):
        resp = client.post("/api/v1/auth/register", json={"email": "weak@example.com", "password": weak})
        assert resp.status_code == 422, weak
        assert resp.json()["code"] == "VALIDATION_ERROR"
        assert any(d["field"] == "password" for d in resp.json()["details"])

    resp = client.post("/api/v1/auth/register", json={"email": "long@example.com", "password": "a1" * 20})
    assert resp.status_code == 422


def test_login_wrong_password_then_lockout(client):
    register_user(client, "lock@example.com")
    for _ in range(4):
        resp = client.post("/api/v1/auth/login", json={"email": "lock@example.com", "password": "WrongPass1"})
        assert resp.status_code == 401
        assert resp.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    # 第 5 次失败触发锁定
    resp = client.post("/api/v1/auth/login", json={"email": "lock@example.com", "password": "WrongPass1"})
    assert resp.status_code == 401

    locked = client.post("/api/v1/auth/login", json={"email": "lock@example.com", "password": USER_PASSWORD})
    assert locked.status_code == 429
    assert locked.json()["code"] == "RATE_LIMITED"
    assert "Retry-After" in locked.headers

    # 登录失败提示不泄露邮箱是否存在
    unknown = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Whatever1"})
    assert unknown.status_code == 401
    assert unknown.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    login_limiter.clear()


def test_disabled_user_cannot_login_and_existing_token_is_rejected(client, db):
    register_user(client, "ban@example.com")
    headers = {"Authorization": "Bearer " + client.post(
        "/api/v1/auth/login", json={"email": "ban@example.com", "password": USER_PASSWORD}
    ).json()["access_token"]}
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200

    user = db.scalar(select(User).where(User.email == "ban@example.com"))
    user.status = UserStatus.DISABLED.value
    db.commit()

    resp = client.post("/api/v1/auth/login", json={"email": "ban@example.com", "password": USER_PASSWORD})
    assert resp.status_code == 403
    assert resp.json()["code"] == "ACCOUNT_DISABLED"

    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 403
    assert me.json()["code"] == "ACCOUNT_DISABLED"


def test_change_password_invalidates_old_tokens(client):
    pair = register_user(client, "pwd@example.com")
    headers = {"Authorization": f"Bearer {pair['access_token']}"}

    wrong = client.put(
        "/api/v1/users/me/password",
        json={"old_password": "NotMyPass1", "new_password": "NewPass123"},
        headers=headers,
    )
    assert wrong.status_code == 401
    assert wrong.json()["code"] == "AUTH_INVALID_CREDENTIALS"

    ok = client.put(
        "/api/v1/users/me/password",
        json={"old_password": USER_PASSWORD, "new_password": "NewPass123"},
        headers=headers,
    )
    assert ok.status_code == 204

    # 旧访问令牌、旧刷新令牌全部失效
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    old_refresh = client.post("/api/v1/auth/refresh", json={"refresh_token": pair["refresh_token"]})
    assert old_refresh.status_code == 401

    # 旧密码不可登录，新密码可登录
    old_login = client.post("/api/v1/auth/login", json={"email": "pwd@example.com", "password": USER_PASSWORD})
    assert old_login.status_code == 401
    new_login = client.post("/api/v1/auth/login", json={"email": "pwd@example.com", "password": "NewPass123"})
    assert new_login.status_code == 200


def test_token_scopes_are_isolated(client, db):
    create_admin(db)
    admin_headers = login_admin(client)
    pair = register_user(client, "scope@example.com")
    user_headers = {"Authorization": f"Bearer {pair['access_token']}"}

    # 未登录
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/admin/auth/me").status_code == 401

    # 前台令牌访问后台、后台令牌访问前台均被拒绝
    assert client.get("/api/v1/admin/auth/me", headers=user_headers).status_code == 401
    assert client.get("/api/v1/auth/me", headers=admin_headers).status_code == 401

    assert client.get("/api/v1/admin/auth/me", headers=admin_headers).status_code == 200
    assert client.get("/api/v1/auth/me", headers=user_headers).status_code == 200

    # 篡改令牌
    tampered = {"Authorization": user_headers["Authorization"] + "x"}
    assert client.get("/api/v1/auth/me", headers=tampered).status_code == 401
