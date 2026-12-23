"""阶段二：管理员账号 A53–A56 与操作日志 A57–A59（仅超管）。"""
from __future__ import annotations

import pytest

from app.models.audit import AdminAuditLog
from app.models.enums import UserRole, UserStatus
from app.models.user import User
from tests.helpers import fresh_user, ADMIN_PASSWORD, OPERATOR_PASSWORD, bearer, create_admin, create_buyer, login_admin

PREFIX = "/api/v1"

NEW_ACCOUNT = {
    "username": "ops_new",
    "display_name": "新运营",
    "password": "NewOps@2026",
    "role": "operator",
}


def _super_headers(client):
    return bearer(login_admin(client, "boss", ADMIN_PASSWORD)["access_token"])


def test_operator_and_buyer_cannot_access_super_admin_routes(client, db):
    create_admin(db, username="boss")
    create_admin(db, username="op1", password=OPERATOR_PASSWORD, role=UserRole.OPERATOR.value)
    create_buyer(db)

    op_token = login_admin(client, "op1", OPERATOR_PASSWORD)["access_token"]
    buyer_token = client.post(
        f"{PREFIX}/auth/login", json={"email": "buyer@example.com", "password": "Demo@123456"}
    ).json()["access_token"]

    super_paths = [
        ("GET", f"{PREFIX}/admin/accounts", None),
        ("POST", f"{PREFIX}/admin/accounts", NEW_ACCOUNT),
        ("PATCH", f"{PREFIX}/admin/accounts/1", {"display_name": "改"}),
        ("PUT", f"{PREFIX}/admin/accounts/1/password", {"new_password": "NewOps@2026"}),
        ("GET", f"{PREFIX}/admin/audit-logs", None),
        ("GET", f"{PREFIX}/admin/audit-logs/1", None),
        ("GET", f"{PREFIX}/admin/audit-logs/actions", None),
    ]
    for method, path, payload in super_paths:
        r = client.request(method, path, json=payload, headers=bearer(op_token))
        assert r.status_code == 403, (method, path, r.text)
        assert r.json()["code"] == "AUTH_FORBIDDEN"
        no_token = client.request(method, path, json=payload)
        assert no_token.status_code == 401
        assert no_token.json()["code"] == "AUTH_UNAUTHORIZED"
        buyer_r = client.request(method, path, json=payload, headers=bearer(buyer_token))
        assert buyer_r.status_code == 401
        assert buyer_r.json()["code"] == "AUTH_UNAUTHORIZED"


def test_accounts_crud_username_rules_and_audit(client, db):
    create_admin(db, username="boss", display_name="店主")
    create_admin(db, username="op1", password=OPERATOR_PASSWORD, role=UserRole.OPERATOR.value)
    headers = _super_headers(client)

    listed = client.get(f"{PREFIX}/admin/accounts", headers=headers)
    assert listed.status_code == 200
    assert [a["username"] for a in listed.json()] == ["boss", "op1"]
    assert listed.json()[0]["display_name"] == "店主"

    created = client.post(f"{PREFIX}/admin/accounts", json=NEW_ACCOUNT, headers=headers)
    assert created.status_code == 201, created.text
    account = created.json()
    assert account["username"] == "ops_new"
    assert account["display_name"] == "新运营"
    assert account["role"] == "operator"
    assert account["status"] == "active"
    row = fresh_user(db, account["id"])
    assert row.role == UserRole.OPERATOR.value
    assert row.email is None
    assert row.nickname == "新运营"

    dup = client.post(f"{PREFIX}/admin/accounts", json=NEW_ACCOUNT, headers=headers)
    assert dup.status_code == 409
    assert dup.json()["code"] == "ADMIN_USERNAME_EXISTS"

    bad_name = client.post(
        f"{PREFIX}/admin/accounts", json={**NEW_ACCOUNT, "username": "a-b"}, headers=headers
    )
    assert bad_name.status_code == 422
    weak_pwd = client.post(
        f"{PREFIX}/admin/accounts", json={**NEW_ACCOUNT, "password": "abcdefgh"}, headers=headers
    )
    assert weak_pwd.status_code == 422

    updated = client.patch(
        f"{PREFIX}/admin/accounts/{account['id']}",
        json={"display_name": "运营小新", "status": "disabled"},
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["display_name"] == "运营小新"
    assert updated.json()["status"] == "disabled"
    assert fresh_user(db, account["id"]).token_version == 1  # 禁用递增版本

    db.expire_all()
    assert db.query(AdminAuditLog).filter(AdminAuditLog.action == "admin_account.create").count() == 1
    db.expire_all()
    assert db.query(AdminAuditLog).filter(AdminAuditLog.action == "admin_account.update").count() == 1

    not_found = client.patch(
        f"{PREFIX}/admin/accounts/99999", json={"display_name": "无"}, headers=headers
    )
    assert not_found.status_code == 404
    assert not_found.json()["code"] == "NOT_FOUND"


def test_cannot_modify_self_and_last_super_admin(client, db):
    create_admin(db, username="boss", display_name="店主")
    headers = _super_headers(client)
    boss = db.query(User).filter(User.username == "boss").one()

    self_role = client.patch(
        f"{PREFIX}/admin/accounts/{boss.id}", json={"role": "operator"}, headers=headers
    )
    assert self_role.status_code == 409
    assert self_role.json()["code"] == "CANNOT_MODIFY_SELF"

    self_status = client.patch(
        f"{PREFIX}/admin/accounts/{boss.id}", json={"status": "disabled"}, headers=headers
    )
    assert self_status.status_code == 409
    assert self_status.json()["code"] == "CANNOT_MODIFY_SELF"

    self_name = client.patch(
        f"{PREFIX}/admin/accounts/{boss.id}", json={"display_name": "大店主"}, headers=headers
    )
    assert self_name.status_code == 200
    assert self_name.json()["display_name"] == "大店主"

    second = client.post(
        f"{PREFIX}/admin/accounts",
        json={"username": "boss2", "display_name": "二号店主", "password": "Boss2@2026", "role": "super_admin"},
        headers=headers,
    )
    assert second.status_code == 201
    boss2_id = second.json()["id"]

    # 由 boss2 禁用 boss，使 boss2 成为唯一启用的超管
    boss2_headers = bearer(login_admin(client, "boss2", "Boss2@2026")["access_token"])
    assert client.patch(
        f"{PREFIX}/admin/accounts/{boss.id}", json={"status": "disabled"}, headers=boss2_headers
    ).status_code == 200

    # HTTP 层对「修改自己」优先报 CANNOT_MODIFY_SELF；服务层保护「末位启用超管」不被禁用 / 降级
    self_disable = client.patch(
        f"{PREFIX}/admin/accounts/{boss2_id}", json={"status": "disabled"}, headers=boss2_headers
    )
    assert self_disable.status_code == 409
    assert self_disable.json()["code"] == "CANNOT_MODIFY_SELF"

    from app.core.errors import AppError
    from app.schemas.admin_ops import AdminAccountUpdate
    from app.services import admin_account_service

    # 服务层测试「末位启用超管」：以运营身份作调用方（绕过 HTTP 超管依赖），
    # 阻止任何会让启用超管归零的变更；旧版测试同样在服务层覆盖此保护。
    actor = create_admin(db, username="op_last", role=UserRole.OPERATOR.value)
    for payload in ({"status": "disabled"}, {"role": "operator"}):
        with pytest.raises(AppError) as excinfo:
            admin_account_service.update_account(
                db, boss2_id, AdminAccountUpdate(**payload), actor, None
            )
        db.rollback()
        assert excinfo.value.status_code == 409
        assert excinfo.value.code == "LAST_SUPER_ADMIN"


def test_reset_password_invalidates_target_tokens_and_writes_audit(client, db):
    create_admin(db, username="boss")
    op = create_admin(db, username="op1", password=OPERATOR_PASSWORD, role=UserRole.OPERATOR.value)
    op_token = login_admin(client, "op1", OPERATOR_PASSWORD)["access_token"]
    headers = _super_headers(client)

    r = client.put(
        f"{PREFIX}/admin/accounts/{op.id}/password",
        json={"new_password": "Reset@2026"},
        headers=headers,
    )
    assert r.status_code == 204
    assert fresh_user(db, op.id).token_version == 1
    assert client.get(
        f"{PREFIX}/admin/auth/me", headers=bearer(op_token)
    ).json()["code"] == "AUTH_TOKEN_INVALID"
    assert login_admin(client, "op1", "Reset@2026")["admin"]["id"] == op.id

    db.expire_all()
    log = db.query(AdminAuditLog).filter(
        AdminAuditLog.action == "admin_account.password_reset"
    ).one()
    assert log.target_id == str(op.id)
    assert log.detail_json == {"username": "op1"}


def test_demote_super_admin_invalidates_old_token_and_enforces_role(client, db):
    boss = create_admin(db, username="boss")
    boss2 = create_admin(db, username="boss2", password="Boss2@2026", display_name="二号店主")
    boss2_token = login_admin(client, "boss2", "Boss2@2026")["access_token"]
    headers = _super_headers(client)

    r = client.patch(
        f"{PREFIX}/admin/accounts/{boss2.id}", json={"role": "operator"}, headers=headers
    )
    assert r.status_code == 200, r.text
    assert client.get(
        f"{PREFIX}/admin/auth/me", headers=bearer(boss2_token)
    ).json()["code"] == "AUTH_TOKEN_INVALID"  # 降级递增 token_version

    new_pair = login_admin(client, "boss2", "Boss2@2026")
    assert new_pair["admin"]["role"] == "operator"
    assert client.get(
        f"{PREFIX}/admin/accounts", headers=bearer(new_pair["access_token"])
    ).status_code == 403  # 以数据库当前角色为准，不信旧令牌里的 role
    assert boss.role == UserRole.SUPER_ADMIN.value


def test_audit_logs_filters_detail_and_actions(client, db):
    boss = create_admin(db, username="boss")
    headers = _super_headers(client)  # 会产生一条 auth.login
    created = client.post(
        f"{PREFIX}/admin/accounts", json=NEW_ACCOUNT, headers=headers
    ).json()

    page = client.get(
        f"{PREFIX}/admin/audit-logs",
        params={"admin_id": boss.id, "action": "admin_account.create", "page": 1, "page_size": 10},
        headers=headers,
    )
    assert page.status_code == 200, page.text
    body = page.json()
    assert body["total"] == 1
    assert body["page"] == 1 and body["page_size"] == 10
    item = body["items"][0]
    assert item["admin_username"] == "boss"
    assert item["target_id"] == str(created["id"])
    assert item["detail"]["username"] == "ops_new"
    assert "detail_json" not in item

    detail = client.get(f"{PREFIX}/admin/audit-logs/{item['id']}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["detail"] == item["detail"]

    actions = client.get(f"{PREFIX}/admin/audit-logs/actions", headers=headers)
    assert actions.status_code == 200
    labels = {a["action"]: a["label"] for a in actions.json()}
    assert labels["auth.login"] == "后台登录"
    assert labels["admin_account.create"] == "新建管理员"

    bad_range = client.get(
        f"{PREFIX}/admin/audit-logs",
        params={"date_from": "2026-12-23T10:00:00Z", "date_to": "2026-12-22T10:00:00Z"},
        headers=headers,
    )
    assert bad_range.status_code == 422
    assert bad_range.json()["code"] == "VALIDATION_ERROR"

    missing = client.get(f"{PREFIX}/admin/audit-logs/99999", headers=headers)
    assert missing.status_code == 404
    assert missing.json()["code"] == "NOT_FOUND"
