from __future__ import annotations

from tests.helpers import make_address, setup_buyer


def test_address_crud_and_default_flow(client):
    h = setup_buyer(client, "addr1@example.com")

    assert client.get("/api/v1/addresses", headers=h).json() == []

    # 首条自动设为默认
    a1 = make_address(client, h)
    assert a1["is_default"] is True
    assert a1["postal_code"] is None
    assert a1["receiver_name"] == "星野"
    assert a1["phone"] == "13800001234"

    a2 = make_address(client, h, receiver_name="凛", phone="13900002222", postal_code="200030")
    assert a2["is_default"] is False
    assert a2["postal_code"] == "200030"

    a3 = make_address(client, h, receiver_name="千夏", is_default=True)
    assert a3["is_default"] is True

    # 默认地址置顶
    listing = client.get("/api/v1/addresses", headers=h).json()
    assert [a["id"] for a in listing][0] == a3["id"]
    assert sum(1 for a in listing if a["is_default"]) == 1

    # 切换默认地址
    switched = client.put(f"/api/v1/addresses/{a2['id']}/default", headers=h)
    assert switched.status_code == 200 and switched.json()["is_default"] is True
    listing = client.get("/api/v1/addresses", headers=h).json()
    assert listing[0]["id"] == a2["id"]
    assert [a["id"] for a in listing if a["is_default"]] == [a2["id"]]

    # 局部编辑：只改提供的字段
    edited = client.patch(f"/api/v1/addresses/{a1['id']}", json={"detail": "新地址 2 号"}, headers=h)
    assert edited.status_code == 200, edited.text
    body = edited.json()
    assert body["detail"] == "新地址 2 号"
    assert body["receiver_name"] == "星野"
    assert body["is_default"] is False

    # 默认地址不能通过编辑取消默认（只能切换）
    keep = client.patch(f"/api/v1/addresses/{a2['id']}", json={"is_default": False}, headers=h)
    assert keep.status_code == 200 and keep.json()["is_default"] is True

    # 可清空邮编
    cleared = client.patch(f"/api/v1/addresses/{a2['id']}", json={"postal_code": None}, headers=h)
    assert cleared.status_code == 200 and cleared.json()["postal_code"] is None

    # 删除默认地址后，取最近更新的一条作为默认
    # 当前顺序：a1 最近编辑过（detail 更新晚于 a2 的清空邮编？不，a2 最后被 PATCH 清空邮编），
    # 因此显式再编辑 a1 使其成为最近更新的一条
    client.patch(f"/api/v1/addresses/{a1['id']}", json={"city": "杭州市"}, headers=h)
    resp = client.delete(f"/api/v1/addresses/{a2['id']}", headers=h)
    assert resp.status_code == 204
    assert resp.content == b""
    listing = client.get("/api/v1/addresses", headers=h).json()
    assert [a["id"] for a in listing] == [a1["id"], a3["id"]]
    assert listing[0]["is_default"] is True and listing[0]["id"] == a1["id"]
    assert listing[1]["is_default"] is False

    # 删除后再次操作按不存在处理
    assert client.delete(f"/api/v1/addresses/{a2['id']}", headers=h).status_code == 404
    assert client.patch(f"/api/v1/addresses/{a2['id']}", json={"detail": "x"}, headers=h).status_code == 404
    assert client.put(f"/api/v1/addresses/{a2['id']}/default", headers=h).status_code == 404


def test_address_ownership_isolation(client):
    h1 = setup_buyer(client, "owner@example.com")
    h2 = setup_buyer(client, "other@example.com")
    addr = make_address(client, h1)

    # 他人地址一律按不存在处理
    for method, path, kwargs in (
        ("patch", f"/api/v1/addresses/{addr['id']}", {"json": {"detail": "篡改"}}),
        ("delete", f"/api/v1/addresses/{addr['id']}", {}),
        ("put", f"/api/v1/addresses/{addr['id']}/default", {}),
    ):
        resp = getattr(client, method)(path, headers=h2, **kwargs)
        assert resp.status_code == 404, resp.text
        assert resp.json()["code"] == "ADDRESS_NOT_FOUND"

    assert client.get("/api/v1/addresses", headers=h2).json() == []
    assert client.get("/api/v1/addresses", headers=h1).json()[0]["detail"] == "某某路 1 号 101 室"

    # 未登录不可访问
    assert client.get("/api/v1/addresses").status_code == 401
    assert client.post("/api/v1/addresses", json={}).status_code == 401


def test_address_validation_errors(client):
    h = setup_buyer(client, "addr2@example.com")
    base = {
        "receiver_name": "星野",
        "phone": "13800001234",
        "province": "上海市",
        "city": "上海市",
        "district": "徐汇区",
        "detail": "某某路 1 号",
    }

    def post(**overrides):
        payload = {**base, **overrides}
        for key in [k for k, v in overrides.items() if v is ...]:
            payload.pop(key)
        return client.post("/api/v1/addresses", json=payload, headers=h)

    cases = [
        {"phone": "12800001234"},  # 第二位非 3-9
        {"phone": "1380000123"},  # 10 位
        {"phone": "138000012345"},  # 12 位
        {"phone": "1380000123a"},
        {"receiver_name": ""},
        {"receiver_name": "   "},
        {"receiver_name": "x" * 31},
        {"province": ""},
        {"detail": ""},
        {"detail": "x" * 121},
        {"postal_code": "12345"},
        {"postal_code": "abcdef"},
    ]
    for overrides in cases:
        resp = post(**overrides)
        assert resp.status_code == 422, (overrides, resp.text)
        assert resp.json()["code"] == "VALIDATION_ERROR"

    # 缺少必填字段
    resp = post(district=...)
    assert resp.status_code == 422
    assert any(d["field"] == "district" for d in resp.json()["details"])

    # 邮编空串按未填写处理
    ok = post(postal_code="  ")
    assert ok.status_code == 201, ok.text
    assert ok.json()["postal_code"] is None
    aid = ok.json()["id"]

    # 编辑：空请求体 / 必填字段置空 / 非法手机号
    assert client.patch(f"/api/v1/addresses/{aid}", json={}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"receiver_name": None}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"is_default": None}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"phone": "123"}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"postal_code": "12"}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"receiver_name": "  "}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/addresses/{aid}", json={"postal_code": "  "}, headers=h).json()["postal_code"] is None


def test_address_limit_20(client):
    h = setup_buyer(client, "addr3@example.com")
    for i in range(20):
        make_address(client, h, receiver_name=f"收货人{i}")
    assert len(client.get("/api/v1/addresses", headers=h).json()) == 20

    resp = client.post(
        "/api/v1/addresses",
        json={
            "receiver_name": "第 21 位",
            "phone": "13800001234",
            "province": "上海市",
            "city": "上海市",
            "district": "徐汇区",
            "detail": "某某路 1 号",
        },
        headers=h,
    )
    assert resp.status_code == 400
    assert resp.json()["code"] == "ADDRESS_LIMIT_EXCEEDED"
