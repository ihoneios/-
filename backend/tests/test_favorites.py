from __future__ import annotations

from datetime import timedelta

from app.core.timeutil import utcnow
from app.models.catalog import Product, ProductImage, ProductSku
from app.models.enums import ProductStatus, SaleMode
from app.models.user import Favorite
from tests.helpers import create_buyer, create_category, create_product, buyer_headers

PREFIX = "/api/v1"


def test_favorites_crud_idempotent_and_count(client, db):
    root = create_category(db, "同人本")
    product = create_product(db, root.id, title="可收藏商品")
    create_buyer(db)
    headers = buyer_headers(client)

    assert client.get(f"{PREFIX}/favorites").status_code == 401
    assert client.post(f"{PREFIX}/favorites", json={"product_id": 999999}, headers=headers).json()["code"] == "PRODUCT_NOT_FOUND"
    off = create_product(db, root.id, title="下架商品", status="off_sale")
    assert client.post(f"{PREFIX}/favorites", json={"product_id": off.id}, headers=headers).json()["code"] == "PRODUCT_NOT_FOUND"

    r1 = client.post(f"{PREFIX}/favorites", json={"product_id": product.id}, headers=headers)
    assert r1.status_code == 201 and r1.json()["product_id"] == product.id
    r2 = client.post(f"{PREFIX}/favorites", json={"product_id": product.id}, headers=headers)
    assert r2.status_code == 200 and r2.json()["favored_at"] == r1.json()["favored_at"]

    listed = client.get(f"{PREFIX}/favorites", headers=headers)
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["state"] == "on_sale"
    assert listed.json()["items"][0]["product"]["id"] == product.id

    assert client.delete(f"{PREFIX}/favorites/{product.id}", headers=headers).status_code == 204
    assert client.delete(f"{PREFIX}/favorites/{product.id}", headers=headers).status_code == 204
    assert client.get(f"{PREFIX}/favorites", headers=headers).json()["total"] == 0


def test_favorite_state_realtime(client, db):
    root = create_category(db, "同人本")
    now = utcnow()
    p_off = create_product(db, root.id, title="稍后下架")
    p_sold = create_product(db, root.id, title="售罄", stock=0)
    cutoff = now + timedelta(days=5)
    p_pre = create_product(
        db, root.id, title="预售", sale_mode=SaleMode.PRESALE.value,
        presale_end_at=cutoff, estimated_ship_at=(cutoff + timedelta(days=7)).date(),
    )
    buyer = create_buyer(db)
    headers = buyer_headers(client)
    for product in (p_off, p_sold, p_pre):
        assert client.post(f"{PREFIX}/favorites", json={"product_id": product.id}, headers=headers).status_code == 201

    states = {
        item["product"]["id"]: item["state"]
        for item in client.get(f"{PREFIX}/favorites", headers=headers).json()["items"]
    }
    assert states == {p_off.id: "on_sale", p_sold.id: "sold_out", p_pre.id: "on_sale"}

    p_off.status = ProductStatus.OFF_SALE.value
    p_pre.presale_end_at = now - timedelta(days=1)
    db.commit()
    states = {
        item["product"]["id"]: item["state"]
        for item in client.get(f"{PREFIX}/favorites", headers=headers).json()["items"]
    }
    assert states == {p_off.id: "off_sale", p_sold.id: "sold_out", p_pre.id: "presale_ended"}


def test_favorite_limit_exceeded(client, db):
    root = create_category(db, "同人本")
    buyer = create_buyer(db)
    now = utcnow()
    products = [
        Product(
            category_id=root.id,
            title=f"商品 {i}",
            product_type="doujin",
            sale_mode="in_stock",
            status="on_sale",
            cover_url="/uploads/seed/x.png",
            price_min=100,
            price_max=100,
            stock_total=1,
            has_unlimited_stock=False,
            published_at=now,
        )
        for i in range(500)
    ]
    db.add_all(products)
    db.flush()
    db.add_all(
        [ProductImage(product_id=p.id, url="/uploads/seed/x.png", sort_order=0) for p in products]
        + [
            ProductSku(
                product_id=p.id, specs_text="", spec_values_json={}, price=100, stock=1, is_active=True
            )
            for p in products
        ]
        + [Favorite(user_id=buyer.id, product_id=p.id) for p in products]
    )
    db.commit()

    headers = buyer_headers(client)
    extra = create_product(db, root.id, title="第 501 个商品")
    resp = client.post(f"{PREFIX}/favorites", json={"product_id": extra.id}, headers=headers)
    assert resp.status_code == 400
    assert resp.json()["code"] == "FAVORITE_LIMIT_EXCEEDED"
    assert client.get(f"{PREFIX}/favorites", headers=headers).json()["total"] == 500
