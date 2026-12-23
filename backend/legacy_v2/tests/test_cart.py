from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.timeutil import utcnow
from app.models.catalog import Product, Sku
from app.services import cart_service
from tests.helpers import (
    PRESALE_END_AT,
    SHIP_DATE,
    create_product,
    login_admin,
    setup_buyer,
    sku_ids_of,
)


def _add(client, headers, sku_id: int, quantity: int = 1):
    return client.post("/api/v1/cart/items", json={"sku_id": sku_id, "quantity": quantity}, headers=headers)


def _cart(client, headers) -> dict:
    resp = client.get("/api/v1/cart", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_cart_add_and_view(client, catalog, db):
    t, _ = catalog
    h = setup_buyer(client)

    empty = _cart(client, h)
    assert empty["items"] == []
    assert empty["total_quantity"] == 0
    assert empty["selected_quantity"] == 0
    assert empty["selected_goods_amount"] == 0
    assert empty["estimated_shipping_fee"] == 0
    assert empty["invalid_count"] == 0
    assert empty["shipping_fee_rule"] == 800
    assert empty["free_shipping_threshold"] == 9900

    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分，库存 10
    resp = _add(client, h, p2_sku, 2)
    assert resp.status_code == 200, resp.text
    view = resp.json()
    assert len(view["items"]) == 1
    item = view["items"][0]
    assert item["sku_id"] == p2_sku
    assert item["product_id"] == t["p2"]
    assert item["title"] == "月下茶会 千夏 圆形吧唧"
    assert item["cover_url"] == "/uploads/test/p2_1.png"
    assert item["specs_text"] == ""
    assert item["price"] == 1800
    assert item["quantity"] == 2
    assert item["subtotal"] == 3600
    assert item["selected"] is True
    assert item["stock"] == 10
    assert item["unlimited_stock"] is False
    assert item["sale_mode"] == "in_stock"
    assert item["estimated_ship_at"] is None
    assert item["valid"] is True
    assert item["invalid_reason"] is None
    assert view["total_quantity"] == 2
    assert view["selected_quantity"] == 2
    assert view["selected_goods_amount"] == 3600
    assert view["estimated_shipping_fee"] == 800
    assert view["invalid_count"] == 0

    # 预售商品带预计发货日期
    p1_sku = t["p1_skus"][0]["id"]  # 4500 分，库存 50
    view = _add(client, h, p1_sku, 1).json()
    assert len(view["items"]) == 2
    presale = next(i for i in view["items"] if i["sku_id"] == p1_sku)
    assert presale["sale_mode"] == "presale"
    assert presale["presale_end_at"] == PRESALE_END_AT
    assert presale["estimated_ship_at"] == SHIP_DATE
    assert presale["specs_text"] == "星野 / 立牌"
    assert presale["price"] == 4500
    # 新加购的条目 created_at 最新，排在前面
    assert view["items"][0]["sku_id"] == p1_sku
    assert view["total_quantity"] == 3
    assert view["selected_goods_amount"] == 3600 + 4500


def test_cart_add_rules_and_limits(client, catalog, db, monkeypatch):
    t, admin_h = catalog
    h = setup_buyer(client)
    p1_sku0 = t["p1_skus"][0]["id"]  # 4500 分 库存 50
    p1_sku3 = t["p1_skus"][3]["id"]  # 3200 分 库存 30
    p2_sku = sku_ids_of(db, t["p2"])[0]
    p3_sku = sku_ids_of(db, t["p3"])[0]  # 售罄
    p4_sku = sku_ids_of(db, t["p4"])[0]  # 草稿
    p5_sku = sku_ids_of(db, t["p5"])[0]  # 已下架

    # 重复加购累加数量
    assert _add(client, h, p1_sku0, 2).json()["items"][0]["quantity"] == 2
    view = _add(client, h, p1_sku0, 3).json()
    assert view["items"][0]["quantity"] == 5
    assert view["items"][0]["subtotal"] == 4500 * 5
    # 小计 22500 ≥ 9900 → 免运费
    assert view["estimated_shipping_fee"] == 0

    # 累加后超库存（库存 50）
    resp = _add(client, h, p1_sku0, 46)
    assert resp.status_code == 409
    assert resp.json()["code"] == "SKU_OUT_OF_STOCK"
    assert resp.json()["details"] == {"sku_id": p1_sku0, "available": 50}
    assert _cart(client, h)["items"][0]["quantity"] == 5

    # 不限库存 SKU 只受 99 上限约束
    unlimited = create_product(
        client,
        admin_h,
        title="不限量测试商品",
        category_id=t["stand"],
        skus=[{"price": 500, "stock": 0, "unlimited_stock": True}],
        status="on_sale",
    )
    u_sku = unlimited["skus"][0]["id"]
    h_u = setup_buyer(client, "unlimited@example.com")
    assert _add(client, h_u, u_sku, 50).json()["items"][0]["quantity"] == 50
    assert _add(client, h_u, u_sku, 49).json()["items"][0]["quantity"] == 99
    resp = _add(client, h_u, u_sku, 1)
    assert resp.status_code == 400
    assert resp.json()["code"] == "CART_QUANTITY_LIMIT"
    assert _cart(client, h_u)["items"][0]["quantity"] == 99

    # 加购数量非法
    assert _add(client, h, p1_sku0, 0).status_code == 422
    assert _add(client, h, p1_sku0, 100).status_code == 422

    # 超过库存（含累加后超库存）
    resp = _add(client, h, p1_sku3, 31)
    assert resp.status_code == 409
    body = resp.json()
    assert body["code"] == "SKU_OUT_OF_STOCK"
    assert body["details"] == {"sku_id": p1_sku3, "available": 30}
    assert _add(client, h, p1_sku3, 30).status_code == 200
    resp = _add(client, h, p1_sku3, 1)
    assert resp.status_code == 409 and resp.json()["code"] == "SKU_OUT_OF_STOCK"

    # 售罄 / 草稿 / 已下架 / 不存在
    resp = _add(client, h, p3_sku, 1)
    assert resp.status_code == 409 and resp.json()["code"] == "SKU_OUT_OF_STOCK"
    assert resp.json()["details"] == {"sku_id": p3_sku, "available": 0}
    resp = _add(client, h, p4_sku, 1)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    resp = _add(client, h, p5_sku, 1)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    resp = _add(client, h, 999999, 1)
    assert resp.status_code == 404 and resp.json()["code"] == "SKU_NOT_FOUND"

    # 购物车条目上限（用 monkeypatch 缩小上限验证逻辑）
    monkeypatch.setattr(cart_service, "MAX_CART_ITEMS", 2)
    h2 = setup_buyer(client, "limit@example.com")
    assert _add(client, h2, p2_sku, 1).status_code == 200
    assert _add(client, h2, p1_sku0, 1).status_code == 200
    resp = _add(client, h2, t["p1_skus"][1]["id"], 1)
    assert resp.status_code == 400
    assert resp.json()["code"] == "CART_ITEM_LIMIT"
    # 已存在的条目仍可累加
    view = _add(client, h2, p2_sku, 1).json()
    assert {i["sku_id"]: i["quantity"] for i in view["items"]}[p2_sku] == 2
    assert len(view["items"]) == 2


def test_cart_update_and_delete(client, catalog, db):
    t, _ = catalog
    h = setup_buyer(client)
    h2 = setup_buyer(client, "other@example.com")
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分 库存 10

    item = _add(client, h, p2_sku, 1).json()["items"][0]
    item_id = item["id"]

    # 改数量
    resp = client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 4}, headers=h)
    assert resp.status_code == 200, resp.text
    view = resp.json()
    assert view["items"][0]["quantity"] == 4
    assert view["items"][0]["subtotal"] == 7200
    assert view["selected_goods_amount"] == 7200
    assert view["estimated_shipping_fee"] == 800
    assert view["total_quantity"] == 4

    # 取消勾选：不计入合计与运费
    view = client.patch(f"/api/v1/cart/items/{item_id}", json={"selected": False}, headers=h).json()
    assert view["items"][0]["selected"] is False
    assert view["items"][0]["quantity"] == 4
    assert view["total_quantity"] == 4
    assert view["selected_quantity"] == 0
    assert view["selected_goods_amount"] == 0
    assert view["estimated_shipping_fee"] == 0

    # 同时改数量与勾选
    view = client.patch(
        f"/api/v1/cart/items/{item_id}", json={"quantity": 2, "selected": True}, headers=h
    ).json()
    assert view["items"][0]["quantity"] == 2 and view["items"][0]["selected"] is True
    assert view["estimated_shipping_fee"] == 800

    # 库存上限（400）与售罄（409）
    resp = client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 11}, headers=h)
    assert resp.status_code == 400
    assert resp.json()["code"] == "CART_QUANTITY_LIMIT"
    assert resp.json()["details"] == {"sku_id": p2_sku, "available": 10}
    assert _cart(client, h)["items"][0]["quantity"] == 2

    # 参数校验
    assert client.patch(f"/api/v1/cart/items/{item_id}", json={}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 0}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 100}, headers=h).status_code == 422

    # 越权与他人条目一律 404
    assert client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 1}, headers=h2).status_code == 404
    resp = client.delete(f"/api/v1/cart/items/{item_id}", headers=h2)
    assert resp.status_code == 404 and resp.json()["code"] == "CART_ITEM_NOT_FOUND"
    assert client.patch("/api/v1/cart/items/999999", json={"quantity": 1}, headers=h).status_code == 404
    assert client.delete("/api/v1/cart/items/999999", headers=h).status_code == 404

    # 删除
    resp = client.delete(f"/api/v1/cart/items/{item_id}", headers=h)
    assert resp.status_code == 200
    assert resp.json()["items"] == []
    assert client.delete(f"/api/v1/cart/items/{item_id}", headers=h).status_code == 404


def test_cart_invalid_items(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client)
    p1_sku = t["p1_skus"][0]["id"]  # 4500 分
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分 库存 10

    _add(client, h, p1_sku, 1)
    _add(client, h, p2_sku, 2)

    # 1) 商品下架 → off_sale
    resp = client.patch(f"/api/v1/admin/products/{t['p2']}/status", json={"status": "off_sale"}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    view = _cart(client, h)
    assert view["invalid_count"] == 1
    invalid = view["items"][-1]
    assert invalid["sku_id"] == p2_sku
    assert invalid["valid"] is False
    assert invalid["invalid_reason"] == "off_sale"
    assert invalid["selected"] is False
    # 失效项不计入任何合计
    assert view["total_quantity"] == 1
    assert view["selected_quantity"] == 1
    assert view["selected_goods_amount"] == 4500
    assert view["estimated_shipping_fee"] == 800
    assert view["items"][0]["sku_id"] == p1_sku and view["items"][0]["valid"] is True
    # 失效项不可改数量 / 勾选
    resp = client.patch(f"/api/v1/cart/items/{invalid['id']}", json={"quantity": 1}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    resp = client.patch(f"/api/v1/cart/items/{invalid['id']}", json={"selected": True}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"

    # 清除失效项
    view = client.delete("/api/v1/cart/invalid", headers=h).json()
    assert view["invalid_count"] == 0
    assert [i["sku_id"] for i in view["items"]] == [p1_sku]
    # 无失效项时再次调用为幂等空操作
    assert client.delete("/api/v1/cart/invalid", headers=h).json()["invalid_count"] == 0

    # 2) 重新上架后库存归零 → sold_out
    resp = client.patch(f"/api/v1/admin/products/{t['p2']}/status", json={"status": "on_sale"}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    _add(client, h, p2_sku, 1)
    db.expire_all()
    sku = db.get(Sku, p2_sku)
    sku.stock = 0
    db.commit()

    view = _cart(client, h)
    sold_out = next(i for i in view["items"] if i["sku_id"] == p2_sku)
    assert sold_out["valid"] is False and sold_out["invalid_reason"] == "sold_out"
    assert sold_out["selected"] is False
    assert view["invalid_count"] == 1
    # 失效项排在末尾
    assert view["items"][-1]["sku_id"] == p2_sku
    resp = client.patch(f"/api/v1/cart/items/{sold_out['id']}", json={"quantity": 1}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "SKU_OUT_OF_STOCK"
    resp = client.patch(f"/api/v1/cart/items/{sold_out['id']}", json={"selected": True}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "SKU_OUT_OF_STOCK"

    # 3) 补货后恢复有效
    sku = db.get(Sku, p2_sku)
    sku.stock = 5
    db.commit()
    view = _cart(client, h)
    restored = next(i for i in view["items"] if i["sku_id"] == p2_sku)
    assert restored["valid"] is True and restored["invalid_reason"] is None
    assert restored["selected"] is True  # 失效只是输出时屏蔽勾选态，恢复后沿用原来的勾选
    assert view["invalid_count"] == 0

    # 4) SKU 停用 → sku_disabled
    sku = db.get(Sku, p2_sku)
    sku.is_active = False
    db.commit()
    view = _cart(client, h)
    disabled = next(i for i in view["items"] if i["sku_id"] == p2_sku)
    assert disabled["valid"] is False and disabled["invalid_reason"] == "sku_disabled"
    resp = client.patch(f"/api/v1/cart/items/{disabled['id']}", json={"selected": True}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"
    resp = client.patch(f"/api/v1/cart/items/{disabled['id']}", json={"quantity": 1}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "PRODUCT_NOT_ON_SALE"


def test_cart_shipping_rules(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client)

    # 精确包邮门槛：9900 包邮，9899 不免
    exact = create_product(
        client, admin_h, title="门槛测试-9900", category_id=t["stand"], skus=[{"price": 9900, "stock": 5}], status="on_sale"
    )
    below = create_product(
        client, admin_h, title="门槛测试-9899", category_id=t["stand"], skus=[{"price": 9899, "stock": 5}], status="on_sale"
    )
    exact_sku = exact["skus"][0]["id"]
    below_sku = below["skus"][0]["id"]

    view = _add(client, h, exact_sku, 1).json()
    assert view["selected_goods_amount"] == 9900
    assert view["estimated_shipping_fee"] == 0

    view = _add(client, h, below_sku, 1).json()
    # 两个都勾选，合计 19799 ≥ 9900 → 包邮
    assert view["estimated_shipping_fee"] == 0
    # 只勾选 9899 的条目 → 应付运费 800
    below_item = next(i for i in view["items"] if i["sku_id"] == below_sku)
    exact_item = next(i for i in view["items"] if i["sku_id"] == exact_sku)
    client.patch(f"/api/v1/cart/items/{exact_item['id']}", json={"selected": False}, headers=h)
    view = client.patch(f"/api/v1/cart/items/{below_item['id']}", json={"selected": True}, headers=h).json()
    assert view["selected_goods_amount"] == 9899
    assert view["estimated_shipping_fee"] == 800

    # 门槛设为 0 → 关闭包邮
    resp = client.put("/api/v1/admin/settings", json={"settings": {"shop.free_shipping_threshold": 0}}, headers=admin_h)
    assert resp.status_code == 200, resp.text
    view = _cart(client, h)
    assert view["free_shipping_threshold"] == 0
    assert view["estimated_shipping_fee"] == 800
    # 9900 的条目单独勾选也不再包邮
    client.patch(f"/api/v1/cart/items/{below_item['id']}", json={"selected": False}, headers=h)
    view = client.patch(f"/api/v1/cart/items/{exact_item['id']}", json={"selected": True}, headers=h).json()
    assert view["selected_goods_amount"] == 9900
    assert view["estimated_shipping_fee"] == 800

    # 运费本身设为 0 → 全免
    resp = client.put(
        "/api/v1/admin/settings",
        json={"settings": {"shop.shipping_fee": 0, "shop.free_shipping_threshold": 9900}},
        headers=admin_h,
    )
    assert resp.status_code == 200, resp.text
    view = _cart(client, h)
    assert view["shipping_fee_rule"] == 0
    assert view["estimated_shipping_fee"] == 0


def test_cart_merge(client, catalog, db, monkeypatch):
    t, admin_h = catalog
    h = setup_buyer(client)
    p1_sku0 = t["p1_skus"][0]["id"]  # 4500 分 库存 50
    p1_sku3 = t["p1_skus"][3]["id"]  # 3200 分 库存 30
    p2_sku = sku_ids_of(db, t["p2"])[0]  # 1800 分 库存 10
    p3_sku = sku_ids_of(db, t["p3"])[0]  # 售罄
    p4_sku = sku_ids_of(db, t["p4"])[0]  # 草稿

    _add(client, h, p1_sku0, 3)

    resp = client.post(
        "/api/v1/cart/merge",
        json={
            "items": [
                {"sku_id": p1_sku0, "quantity": 2},  # 已有 3 → 5
                {"sku_id": p2_sku, "quantity": 15},  # 库存 10 → 截到 10
                {"sku_id": p1_sku3, "quantity": 50},  # 库存 30 → 截到 30
                {"sku_id": 999999, "quantity": 1},  # 不存在
                {"sku_id": p3_sku, "quantity": 1},  # 售罄
                {"sku_id": p4_sku, "quantity": 1},  # 草稿（未上架）
            ]
        },
        headers=h,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["merged"] == 3
    assert body["skipped"] == [
        {"sku_id": 999999, "reason": "not_found"},
        {"sku_id": p3_sku, "reason": "sold_out"},
        {"sku_id": p4_sku, "reason": "off_sale"},
    ]
    by_sku = {i["sku_id"]: i for i in body["cart"]["items"]}
    assert by_sku[p1_sku0]["quantity"] == 5
    assert by_sku[p2_sku]["quantity"] == 10
    assert by_sku[p1_sku3]["quantity"] == 30
    assert len(by_sku) == 3

    # 已达上限再合并 → 跳过 limit
    resp = client.post("/api/v1/cart/merge", json={"items": [{"sku_id": p2_sku, "quantity": 5}]}, headers=h)
    body = resp.json()
    assert body["merged"] == 0
    assert body["skipped"] == [{"sku_id": p2_sku, "reason": "limit"}]
    assert {i["sku_id"]: i for i in body["cart"]["items"]}[p2_sku]["quantity"] == 10

    # 空列表为合法空操作
    body = client.post("/api/v1/cart/merge", json={"items": []}, headers=h).json()
    assert body["merged"] == 0 and body["skipped"] == []

    # 不限库存 SKU：只受 99 截断
    unlimited = create_product(
        client,
        admin_h,
        title="不限库存挂件",
        category_id=t["stand"],
        skus=[{"price": 2000, "stock": 0, "unlimited_stock": True}],
        status="on_sale",
    )
    u_sku = unlimited["skus"][0]["id"]
    body = client.post("/api/v1/cart/merge", json={"items": [{"sku_id": u_sku, "quantity": 30}]}, headers=h).json()
    assert body["merged"] == 1
    assert {i["sku_id"]: i for i in body["cart"]["items"]}[u_sku]["quantity"] == 30
    body = client.post("/api/v1/cart/merge", json={"items": [{"sku_id": u_sku, "quantity": 80}]}, headers=h).json()
    assert body["merged"] == 1
    assert {i["sku_id"]: i for i in body["cart"]["items"]}[u_sku]["quantity"] == 99

    # 参数校验
    assert client.post("/api/v1/cart/merge", json={"items": [{"sku_id": p2_sku, "quantity": 0}]}, headers=h).status_code == 422
    too_many = [{"sku_id": 1, "quantity": 1}] * 201
    assert client.post("/api/v1/cart/merge", json={"items": too_many}, headers=h).status_code == 422

    # 购物车已满时新 SKU 被跳过
    monkeypatch.setattr(cart_service, "MAX_CART_ITEMS", 1)
    h2 = setup_buyer(client, "merge-full@example.com")
    body = client.post(
        "/api/v1/cart/merge",
        json={"items": [{"sku_id": p2_sku, "quantity": 1}, {"sku_id": p1_sku0, "quantity": 2}]},
        headers=h2,
    ).json()
    assert body["merged"] == 1
    assert body["skipped"] == [{"sku_id": p1_sku0, "reason": "cart_full"}]
    assert [i["sku_id"] for i in body["cart"]["items"]] == [p2_sku]


def test_cart_requires_user_token(client, catalog, db):
    t, admin_h = catalog
    assert client.get("/api/v1/cart").status_code == 401
    assert client.post("/api/v1/cart/items", json={"sku_id": 1, "quantity": 1}).status_code == 401
    assert client.post("/api/v1/cart/merge", json={"items": []}).status_code == 401
    # 后台令牌不能当作前台令牌使用
    admin_login = client.post("/api/v1/admin/auth/login", json={"username": "admin", "password": "Admin@123456"})
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["access_token"]
    resp = client.get("/api/v1/cart", headers={"Authorization": f"Bearer {admin_token}"})
    assert resp.status_code == 401 and resp.json()["code"] == "AUTH_UNAUTHORIZED"

    # 不同用户的购物车互不影响
    h1 = setup_buyer(client, "cart-a@example.com")
    h2 = setup_buyer(client, "cart-b@example.com")
    p2_sku = sku_ids_of(db, t["p2"])[0]
    _add(client, h1, p2_sku, 2)
    assert len(_cart(client, h1)["items"]) == 1
    assert _cart(client, h2)["items"] == []


def test_cart_presale_ended(client, catalog, db):
    t, _admin_h = catalog
    h = setup_buyer(client)
    other = setup_buyer(client, "merge@example.com")
    p1_sku = t["p1_skus"][0]["id"]

    view = _add(client, h, p1_sku, 1).json()
    item = next(i for i in view["items"] if i["sku_id"] == p1_sku)
    assert item["sale_mode"] == "presale"
    assert item["presale_end_at"] == PRESALE_END_AT
    assert item["valid"] is True

    # 截单时间改为过去：读时判定失效
    product = db.get(Product, t["p1"])
    product.presale_end_at = utcnow() - timedelta(minutes=1)
    db.commit()

    view = _cart(client, h)
    ended = next(i for i in view["items"] if i["sku_id"] == p1_sku)
    assert ended["valid"] is False and ended["invalid_reason"] == "presale_ended"
    assert ended["selected"] is False
    assert view["total_quantity"] == 0 and view["selected_quantity"] == 0
    assert view["selected_goods_amount"] == 0 and view["invalid_count"] == 1
    assert view["items"][-1]["sku_id"] == p1_sku  # 失效项置底

    # 失效项不可改数量 / 勾选
    for body in ({"quantity": 2}, {"selected": True}):
        resp = client.patch(f"/api/v1/cart/items/{ended['id']}", json=body, headers=h)
        assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED", body
        detail = resp.json()["details"][0]
        assert detail["sku_id"] == p1_sku and detail["presale_end_at"].endswith("Z")

    # 已截单商品不可加购
    resp = _add(client, h, p1_sku, 1)
    assert resp.status_code == 409 and resp.json()["code"] == "PRESALE_ENDED"

    # 合并游客购物车时跳过，reason = presale_ended
    resp = client.post("/api/v1/cart/merge", json={"items": [{"sku_id": p1_sku, "quantity": 1}]}, headers=other)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["merged"] == 0
    assert body["skipped"] == [{"sku_id": p1_sku, "reason": "presale_ended"}]

    # 清除失效项
    view = client.delete("/api/v1/cart/invalid", headers=h).json()
    assert view["items"] == [] and view["invalid_count"] == 0

    # 延长截单时间后恢复可购买
    product = db.get(Product, t["p1"])
    product.presale_end_at = utcnow() + timedelta(days=1)
    db.commit()
    resp = _add(client, h, p1_sku, 1)
    assert resp.status_code == 200, resp.text
    restored = next(i for i in resp.json()["items"] if i["sku_id"] == p1_sku)
    assert restored["valid"] is True and restored["invalid_reason"] is None
