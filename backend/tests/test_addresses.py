"""收货地址 U23–U27 测试（API.md §2.4）。"""
from __future__ import annotations

from tests.helpers import buyer_headers, create_buyer

PAYLOAD = {
    "receiver_name": "星野",
    "phone": "13800001234",
    "province": "上海市",
    "city": "上海市",
    "district": "徐汇区",
    "detail": "某某路 1 号 101 室",
    "postal_code": "200030",
}


def _other(**overrides):
    return {**PAYLOAD, **overrides}


def test_address_crud_default_and_ordering(client, db):
    create_buyer(db)
    h = buyer_headers(client)

    r = client.post("/api/v1/addresses", json=PAYLOAD, headers=h)
    assert r.status_code == 201 and r.json()["is_default"] is True
    first = r.json()

    second = client.post(
        "/api/v1/addresses", json=_other(receiver_name="小星", postal_code=None), headers=h
    ).json()
    assert second["is_default"] is False

    listed = client.get("/api/v1/addresses", headers=h).json()
    assert [a["id"] for a in listed] == [first["id"], second["id"]]

    # 设默认 → 置顶且唯一
    r = client.put(f"/api/v1/addresses/{second['id']}/default", headers=h)
    assert r.status_code == 200 and r.json()["is_default"] is True
    listed = client.get("/api/v1/addresses", headers=h).json()
    assert listed[0]["id"] == second["id"]
    assert sum(1 for a in listed if a["is_default"]) == 1

    # 编辑（含传 is_default=False 不会取消唯一默认）
    r = client.patch(f"/api/v1/addresses/{first['id']}", json={"detail": "新地址 2 号", "is_default": False}, headers=h)
    assert r.status_code == 200 and r.json()["detail"] == "新地址 2 号"
    assert client.patch(f"/api/v1/addresses/{first['id']}", json={}, headers=h).status_code == 422

    # 删除默认后自动迁移默认到剩余地址
    assert client.delete(f"/api/v1/addresses/{second['id']}", headers=h).status_code == 204
    listed = client.get("/api/v1/addresses", headers=h).json()
    assert len(listed) == 1 and listed[0]["id"] == first["id"] and listed[0]["is_default"] is True


def test_address_validation_limit_and_ownership(client, db):
    create_buyer(db, email="a@example.com")
    create_buyer(db, email="b@example.com")
    ha = buyer_headers(client, "a@example.com")
    hb = buyer_headers(client, "b@example.com")

    assert client.post("/api/v1/addresses", json=_other(phone="12345"), headers=ha).status_code == 422
    assert client.post("/api/v1/addresses", json=_other(postal_code="123"), headers=ha).status_code == 422
    assert client.post("/api/v1/addresses", json=_other(receiver_name="   "), headers=ha).status_code == 422

    first = client.post("/api/v1/addresses", json=PAYLOAD, headers=ha).json()
    assert client.patch(f"/api/v1/addresses/{first['id']}", json={"detail": "篡改"}, headers=hb).json()["code"] == "ADDRESS_NOT_FOUND"
    assert client.delete(f"/api/v1/addresses/{first['id']}", headers=hb).json()["code"] == "ADDRESS_NOT_FOUND"
    assert client.put(f"/api/v1/addresses/{first['id']}/default", headers=hb).json()["code"] == "ADDRESS_NOT_FOUND"

    for _ in range(19):
        assert client.post("/api/v1/addresses", json=PAYLOAD, headers=ha).status_code == 201
    limited = client.post("/api/v1/addresses", json=PAYLOAD, headers=ha)
    assert limited.status_code == 400 and limited.json()["code"] == "ADDRESS_LIMIT_EXCEEDED"
