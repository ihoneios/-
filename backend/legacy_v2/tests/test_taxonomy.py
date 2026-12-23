from __future__ import annotations

from tests.helpers import create_admin, create_product, login_admin, product_payload


def _headers(client, db):
    create_admin(db)
    return login_admin(client)


def test_category_crud_and_public_list(client, db):
    h = _headers(client, db)

    top = client.post("/api/v1/admin/categories", json={"name": "亚克力制品", "sort_order": 10}, headers=h)
    assert top.status_code == 201, top.text
    top_body = top.json()
    assert top_body["parent_id"] is None and top_body["is_active"] is True
    top_id = top_body["id"]

    child = client.post("/api/v1/admin/categories", json={"name": "立牌", "sort_order": 5}, headers=h)
    assert child.status_code == 201
    child_id = child.json()["id"]

    # 名称全局唯一（不再区分父级）
    dup = client.post("/api/v1/admin/categories", json={"name": "立牌"}, headers=h)
    assert dup.status_code == 409
    assert dup.json()["code"] == "CATEGORY_NAME_EXISTS"

    # 一级平铺：新增 / 修改均不接受非空 parent_id
    nested = client.post("/api/v1/admin/categories", json={"name": "二级分类", "parent_id": top_id}, headers=h)
    assert nested.status_code == 400
    assert nested.json()["code"] == "VALIDATION_ERROR"
    assert nested.json()["details"][0]["field"] == "parent_id"

    reparent = client.patch(f"/api/v1/admin/categories/{child_id}", json={"parent_id": top_id}, headers=h)
    assert reparent.status_code == 400
    assert reparent.json()["code"] == "VALIDATION_ERROR"
    assert client.get("/api/v1/admin/categories", headers=h).json()[1]["parent_id"] is None

    # 后台列表：全部分类一级平铺，按 sort_order ASC, id ASC，带商品数
    admin_list = client.get("/api/v1/admin/categories", headers=h).json()
    assert [c["name"] for c in admin_list] == ["立牌", "亚克力制品"]
    assert all(c["product_count"] == 0 and c["parent_id"] is None for c in admin_list)

    # 前台分类列表：扁平数组，children 恒为空数组
    flat = client.get("/api/v1/categories").json()
    assert [c["name"] for c in flat] == ["立牌", "亚克力制品"]
    assert all(c["parent_id"] is None and c["children"] == [] for c in flat)

    # 停用后前台不展示，后台仍可见
    off = client.patch(f"/api/v1/admin/categories/{child_id}", json={"is_active": False}, headers=h)
    assert off.status_code == 200 and off.json()["is_active"] is False
    assert [c["name"] for c in client.get("/api/v1/categories").json()] == ["亚克力制品"]
    assert len(client.get("/api/v1/admin/categories", headers=h).json()) == 2

    # 重新启用，重命名后前台同步
    client.patch(f"/api/v1/admin/categories/{child_id}", json={"is_active": True}, headers=h)
    renamed = client.patch(f"/api/v1/admin/categories/{child_id}", json={"name": "亚克力立牌"}, headers=h)
    assert renamed.status_code == 200 and renamed.json()["name"] == "亚克力立牌"
    assert [c["name"] for c in client.get("/api/v1/categories").json()] == ["亚克力立牌", "亚克力制品"]

    # 重命名为已有名称冲突
    conflict = client.patch(f"/api/v1/admin/categories/{child_id}", json={"name": "亚克力制品"}, headers=h)
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "CATEGORY_NAME_EXISTS"

    # 新增时可直接设为停用
    inactive = client.post(
        "/api/v1/admin/categories", json={"name": "停用分类", "is_active": False}, headers=h
    )
    assert inactive.status_code == 201 and inactive.json()["is_active"] is False
    assert "停用分类" not in [c["name"] for c in client.get("/api/v1/categories").json()]

    # 不存在的分类
    missing = client.patch("/api/v1/admin/categories/9999", json={"name": "无"}, headers=h)
    assert missing.status_code == 404
    assert missing.json()["code"] == "CATEGORY_NOT_FOUND"


def test_category_delete_restrictions(client, db):
    h = _headers(client, db)
    occupied_id = client.post("/api/v1/admin/categories", json={"name": "色纸"}, headers=h).json()["id"]

    # 有商品（含草稿 / 下架）不可删
    create_product(client, h, category_id=occupied_id)
    resp = client.delete(f"/api/v1/admin/categories/{occupied_id}", headers=h)
    assert resp.status_code == 409
    assert resp.json()["code"] == "CATEGORY_HAS_PRODUCTS"

    # 空分类可删，删除后返回 404
    empty = client.post("/api/v1/admin/categories", json={"name": "临时分类"}, headers=h).json()["id"]
    assert client.delete(f"/api/v1/admin/categories/{empty}", headers=h).status_code == 204
    assert client.delete(f"/api/v1/admin/categories/{empty}", headers=h).status_code == 404


def test_ip_and_character_management(client, db):
    h = _headers(client, db)
    category_id = client.post("/api/v1/admin/categories", json={"name": "亚克力制品"}, headers=h).json()["id"]
    ip_resp = client.post(
        "/api/v1/admin/ips",
        json={"name": "星海旅人", "description": "原创企划", "cover_url": "/uploads/ip.png", "sort_order": 1},
        headers=h,
    )
    assert ip_resp.status_code == 201, ip_resp.text
    ip_id = ip_resp.json()["id"]

    dup_ip = client.post("/api/v1/admin/ips", json={"name": "星海旅人"}, headers=h)
    assert dup_ip.status_code == 409 and dup_ip.json()["code"] == "IP_NAME_EXISTS"

    # 非法封面地址
    bad_cover = client.post("/api/v1/admin/ips", json={"name": "另一个", "cover_url": "javascript:alert(1)"}, headers=h)
    assert bad_cover.status_code == 422

    c1 = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": "星野"}, headers=h)
    assert c1.status_code == 201
    ch_id = c1.json()["id"]
    c2 = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": "凛", "sort_order": 20}, headers=h)
    assert c2.status_code == 201

    dup_ch = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": "星野"}, headers=h)
    assert dup_ch.status_code == 409 and dup_ch.json()["code"] == "CHARACTER_NAME_EXISTS"

    missing_ip = client.post("/api/v1/admin/characters", json={"ip_id": 9999, "name": "无名"}, headers=h)
    assert missing_ip.status_code == 404 and missing_ip.json()["code"] == "IP_NOT_FOUND"

    # 前台 IP 列表只含启用角色
    client.patch(f"/api/v1/admin/characters/{ch_id}", json={"is_active": False}, headers=h)
    ips = client.get("/api/v1/ips").json()
    assert len(ips) == 1
    assert [c["name"] for c in ips[0]["characters"]] == ["凛"]

    # 停用 IP 后前台不可见，后台仍可查
    client.patch(f"/api/v1/admin/ips/{ip_id}", json={"is_active": False}, headers=h)
    assert client.get("/api/v1/ips").json() == []
    listed = client.get("/api/v1/admin/ips?keyword=星海", headers=h).json()
    assert len(listed) == 1 and listed[0]["product_count"] == 0
    client.patch(f"/api/v1/admin/ips/{ip_id}", json={"is_active": True}, headers=h)
    client.patch(f"/api/v1/admin/characters/{ch_id}", json={"is_active": True}, headers=h)

    # 角色被商品引用时不可删除；IP 下有角色时不可删除
    create_product(client, h, category_id=category_id, ip_id=ip_id, character_id=ch_id)
    resp = client.delete(f"/api/v1/admin/characters/{ch_id}", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "CHARACTER_IN_USE"
    resp = client.delete(f"/api/v1/admin/ips/{ip_id}", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "IP_IN_USE"

    # 未被引用的角色可以删除；有商品的 IP 仍不可删
    other_ch = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": "路人"}, headers=h).json()["id"]
    assert client.delete(f"/api/v1/admin/characters/{other_ch}", headers=h).status_code == 204
    resp = client.delete(f"/api/v1/admin/ips/{ip_id}", headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "IP_IN_USE"

    # 商品数统计
    ips = client.get("/api/v1/admin/ips", headers=h).json()
    assert ips[0]["product_count"] == 1
    assert len(ips[0]["characters"]) == 2


def test_tag_crud_and_detach_on_delete(client, db):
    h = _headers(client, db)
    category_id = client.post("/api/v1/admin/categories", json={"name": "纸制品"}, headers=h).json()["id"]
    t1 = client.post("/api/v1/admin/tags", json={"name": "限定"}, headers=h)
    assert t1.status_code == 201
    tag_id = t1.json()["id"]
    assert client.post("/api/v1/admin/tags", json={"name": "限定"}, headers=h).status_code == 409

    product = create_product(client, h, category_id=category_id, tag_ids=[tag_id])
    tags = client.get("/api/v1/admin/tags", headers=h).json()
    assert tags[0]["product_count"] == 1

    # 重命名
    renamed = client.patch(f"/api/v1/admin/tags/{tag_id}", json={"name": "会场限定"}, headers=h)
    assert renamed.status_code == 200 and renamed.json()["name"] == "会场限定"

    # 删除标签仅解除关联，不删商品
    assert client.delete(f"/api/v1/admin/tags/{tag_id}", headers=h).status_code == 204
    assert client.get("/api/v1/admin/tags", headers=h).json() == []
    detail = client.get(f"/api/v1/admin/products/{product['id']}", headers=h)
    assert detail.status_code == 200
    assert detail.json()["tags"] == []


def test_taxonomy_validation_errors(client, db):
    h = _headers(client, db)
    assert client.post("/api/v1/admin/categories", json={"name": ""}, headers=h).status_code == 422
    assert client.post("/api/v1/admin/categories", json={"name": "x" * 31}, headers=h).status_code == 422
    assert client.post("/api/v1/admin/ips", json={"name": "  "}, headers=h).status_code == 422
    assert client.post("/api/v1/admin/tags", json={"name": "x" * 21}, headers=h).status_code == 422

    # 未登录 / 普通用户不可调用后台分类接口
    assert client.get("/api/v1/admin/categories").status_code == 401
    payload = product_payload(category_id=1)
    assert isinstance(payload["title"], str)
