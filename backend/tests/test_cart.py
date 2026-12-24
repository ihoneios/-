"""购物车 U17–U22 测试（API.md §2.3 / §4.3）。"""
from __future__ import annotations

from datetime import timedelta

from app.core.timeutil import utcnow
from app.models.catalog import ProductSku
from app.models.trade import CartItem
from tests.helpers import buyer_headers, create_buyer, create_category, create_product


def _setup(db, *, stock: int = 20, price: int = 3500, presale_end_at=None):
    create_buyer(db)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    product = create_product(db, leaf.id, stock=stock, price=price, presale_end_at=presale_end_at)
    sku = db.query(ProductSku).filter(ProductSku.product_id == product.id).one()
    return product, sku


def test_cart_add_accumulate_update_remove_and_fee(client, db):
    product, sku = _setup(db, stock=10, price=3500)
    h = buyer_headers(client)

    view = client.get("/api/v1/cart", headers=h).json()
    assert view["items"] == [] and view["estimated_shipping_fee"] == 0

    r = client.post("/api/v1/cart/items", json={"sku_id": sku.id, "quantity": 2}, headers=h)
    assert r.status_code == 200
    view = r.json()
    assert view["total_quantity"] == 2
    assert view["selected_quantity"] == 2
    assert view["selected_goods_amount"] == 7000
    assert view["estimated_shipping_fee"] == 800  # 未满 9900 包邮门槛
    assert view["items"][0]["valid"] is True and view["items"][0]["invalid_reason"] is None

    # 累加并勾选关闭
    view = client.post("/api/v1/cart/items", json={"sku_id": sku.id, "quantity": 1}, headers=h).json()
    assert view["total_quantity"] == 3 and view["selected_goods_amount"] == 10500
    assert view["estimated_shipping_fee"] == 0  # 满 9900 包邮
    item_id = view["items"][0]["id"]

    view = client.patch(f"/api/v1/cart/items/{item_id}", json={"selected": False}, headers=h).json()
    assert view["selected_quantity"] == 0 and view["estimated_shipping_fee"] == 0
    view = client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 4}, headers=h).json()
    assert view["items"][0]["quantity"] == 4 and view["total_quantity"] == 4

    # 超限与库存不足
    over = client.post("/api/v1/cart/items", json={"sku_id": sku.id, "quantity": 99}, headers=h)
    assert over.status_code == 400 and over.json()["code"] == "CART_QUANTITY_LIMIT"
    assert client.patch(f"/api/v1/cart/items/{item_id}", json={"quantity": 11}, headers=h).json()["code"] == "CART_QUANTITY_LIMIT"
    assert client.post("/api/v1/cart/items", json={"sku_id": 999999}, headers=h).json()["code"] == "SKU_NOT_FOUND"

    view = client.delete(f"/api/v1/cart/items/{item_id}", headers=h).json()
    assert view["items"] == []


def test_cart_invalid_items_and_clear(client, db):
    create_buyer(db)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    ok = create_product(db, leaf.id, title="在售", stock=20)
    off = create_product(db, leaf.id, title="待下架", stock=20)
    ok_sku = db.query(ProductSku).filter(ProductSku.product_id == ok.id).one()
    off_sku = db.query(ProductSku).filter(ProductSku.product_id == off.id).one()
    h = buyer_headers(client)

    client.post("/api/v1/cart/items", json={"sku_id": ok_sku.id}, headers=h)
    client.post("/api/v1/cart/items", json={"sku_id": off_sku.id}, headers=h)

    # 加购后在后台下架，购物车视图标为失效并置底、不计入合计
    off.status = "off_sale"
    db.commit()

    view = client.get("/api/v1/cart", headers=h).json()
    assert view["invalid_count"] == 1
    assert view["items"][-1]["invalid_reason"] == "off_sale"
    assert view["items"][-1]["selected"] is False
    assert view["selected_goods_amount"] == ok_sku.price

    # 失效项不能被勾选
    bad_id = view["items"][-1]["id"]
    assert client.patch(f"/api/v1/cart/items/{bad_id}", json={"selected": True}, headers=h).json()["code"] == "PRODUCT_NOT_ON_SALE"

    view = client.delete("/api/v1/cart/invalid", headers=h).json()
    assert view["invalid_count"] == 0 and len(view["items"]) == 1


def test_cart_merge_caps_and_skips_invalid(client, db):
    create_buyer(db)
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    p = create_product(db, leaf.id, stock=5)
    ended = create_product(
        db,
        leaf.id,
        title="已截单预售",
        sale_mode="presale",
        presale_end_at=utcnow() - timedelta(days=1),
        estimated_ship_at=(utcnow() + timedelta(days=10)).date(),
    )
    sku = db.query(ProductSku).filter(ProductSku.product_id == p.id).one()
    ended_sku = db.query(ProductSku).filter(ProductSku.product_id == ended.id).one()
    h = buyer_headers(client)

    client.post("/api/v1/cart/items", json={"sku_id": sku.id, "quantity": 2}, headers=h)
    r = client.post(
        "/api/v1/cart/merge",
        json={
            "items": [
                {"sku_id": sku.id, "quantity": 90},  # 相加截到库存上限 5
                {"sku_id": ended_sku.id, "quantity": 1},  # 预售截单跳过
                {"sku_id": 999999, "quantity": 1},  # 不存在跳过
            ]
        },
        headers=h,
    )
    assert r.status_code == 200
    data = r.json()
    assert data["cart"]["items"][0]["quantity"] == 5
    reasons = {s["sku_id"]: s["reason"] for s in data["skipped"]}
    assert reasons[ended_sku.id] == "presale_ended" and reasons[999999] == "not_found"


def test_cart_presale_ended_add_and_cart_item_ownership(client, db):
    create_buyer(db, email="a@example.com")
    create_buyer(db, email="b@example.com")
    root = create_category(db, "同人本")
    leaf = create_category(db, "画集", parent_id=root.id)
    ended = create_product(
        db,
        leaf.id,
        sale_mode="presale",
        presale_end_at=utcnow() - timedelta(days=2),
        estimated_ship_at=(utcnow() + timedelta(days=5)).date(),
    )
    sku = db.query(ProductSku).filter(ProductSku.product_id == ended.id).one()
    ha = buyer_headers(client, "a@example.com")
    hb = buyer_headers(client, "b@example.com")

    r = client.post("/api/v1/cart/items", json={"sku_id": sku.id}, headers=ha)
    assert r.status_code == 409 and r.json()["code"] == "PRESALE_ENDED"

    normal = create_product(db, leaf.id, title="普通", stock=10)
    normal_sku = db.query(ProductSku).filter(ProductSku.product_id == normal.id).one()
    item = client.post("/api/v1/cart/items", json={"sku_id": normal_sku.id}, headers=ha).json()["items"][0]
    assert client.patch(f"/api/v1/cart/items/{item['id']}", json={"quantity": 2}, headers=hb).json()["code"] == "CART_ITEM_NOT_FOUND"
    assert client.delete(f"/api/v1/cart/items/{item['id']}", headers=hb).json()["code"] == "CART_ITEM_NOT_FOUND"
    assert client.get("/api/v1/cart").status_code == 401
