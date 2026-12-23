from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select, text

from app.core.timeutil import utcnow
from app.models.audit import AdminAuditLog
from app.models.catalog import Product, ProductSku
from app.models.trade import InventoryLog
from tests.helpers import (
    admin_headers,
    create_admin,
    create_category,
    create_product,
    future_presale_dates,
    product_payload,
)

PREFIX = "/api/v1"


def test_admin_categories_two_levels_and_guards(client, db):
    create_admin(db)
    headers = admin_headers(client)

    root = client.post(f"{PREFIX}/admin/categories", json={"name": "同人本", "sort_order": 3}, headers=headers)
    assert root.status_code == 201 and root.json()["level"] == 1
    root_id = root.json()["id"]

    dup = client.post(f"{PREFIX}/admin/categories", json={"name": "同人本"}, headers=headers)
    assert dup.status_code == 409 and dup.json()["code"] == "CATEGORY_NAME_EXISTS"

    child = client.post(
        f"{PREFIX}/admin/categories", json={"name": "画集", "parent_id": root_id}, headers=headers
    )
    assert child.status_code == 201 and child.json()["level"] == 2
    child_id = child.json()["id"]

    three = client.post(
        f"{PREFIX}/admin/categories", json={"name": "三级", "parent_id": child_id}, headers=headers
    )
    assert three.status_code == 422 and three.json()["code"] == "VALIDATION_ERROR"

    dup_child = client.post(
        f"{PREFIX}/admin/categories", json={"name": "画集", "parent_id": root_id}, headers=headers
    )
    assert dup_child.status_code == 409 and dup_child.json()["code"] == "CATEGORY_NAME_EXISTS"

    has_child = client.delete(f"{PREFIX}/admin/categories/{root_id}", headers=headers)
    assert has_child.status_code == 409 and has_child.json()["code"] == "CATEGORY_HAS_CHILDREN"

    create_product(db, child_id, title="占用分类的商品")
    has_product = client.delete(f"{PREFIX}/admin/categories/{child_id}", headers=headers)
    assert has_product.status_code == 409 and has_product.json()["code"] == "CATEGORY_HAS_PRODUCTS"

    patched = client.patch(
        f"{PREFIX}/admin/categories/{child_id}", json={"sort_order": 7, "is_active": False}, headers=headers
    )
    assert patched.status_code == 200 and patched.json()["sort_order"] == 7
    assert patched.json()["is_active"] is False
    listed = client.get(f"{PREFIX}/admin/categories", headers=headers).json()
    assert len(listed) == 2
    assert any(item["id"] == child_id and item["product_count"] == 1 for item in listed)

    db.expire_all()
    assert db.scalar(select(AdminAuditLog.action).where(AdminAuditLog.action == "category.create").limit(1)) == "category.create"


def test_admin_product_create_update_status_and_summary(client, db):
    create_admin(db)
    headers = admin_headers(client)
    root = create_category(db, "同人本")
    child = create_category(db, "画集", parent_id=root.id)

    # 新建草稿：不公开
    payload = product_payload(child.id, title="星轨画集")
    created = client.post(f"{PREFIX}/admin/products", json=payload, headers=headers)
    assert created.status_code == 201, created.text
    detail = created.json()
    pid = detail["id"]
    assert detail["status"] == "draft"
    assert detail["studio_name"] == "星屑社" and detail["description"].startswith("## 材质")
    assert detail["price_min"] == 3500 and detail["price_max"] == 3800
    assert detail["total_stock"] == 40 and detail["has_unlimited"] is False
    assert client.get(f"{PREFIX}/products/{pid}").json()["code"] == "PRODUCT_NOT_FOUND"

    # 编辑：改价、改库存、改 SKU，汇总字段重算且写库存流水
    edited_payload = product_payload(
        child.id, title="星轨画集 特装版",
        skus=[
            {**payload["skus"][0], "id": detail["skus"][0]["id"], "price": 4000, "stock": 50},
            {**payload["skus"][1], "id": detail["skus"][1]["id"], "price": 3800, "stock": 12},
        ],
    )
    updated = client.put(f"{PREFIX}/admin/products/{pid}", json=edited_payload, headers=headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["price_min"] == 3800 and updated.json()["price_max"] == 4000
    assert updated.json()["total_stock"] == 62

    # 上架后前台可见
    published = client.patch(
        f"{PREFIX}/admin/products/{pid}/status", json={"status": "on_sale"}, headers=headers
    )
    assert published.status_code == 200 and published.json()["status"] == "on_sale"
    assert published.json()["published_at"] is not None
    assert client.get(f"{PREFIX}/products/{pid}").status_code == 200

    # SKU 库存调整：写 inventory_logs，汇总字段零漂移，updated_at 不被库存刷新
    sku_id = updated.json()["skus"][0]["id"]
    before_updated_at = published.json()["updated_at"]
    adjusted = client.patch(
        f"{PREFIX}/admin/skus/{sku_id}/stock",
        json={"stock": 3, "note": "盘点修正"},
        headers=headers,
    )
    assert adjusted.status_code == 200 and adjusted.json()["stock"] == 3
    db.expire_all()
    product = db.get(Product, pid)
    assert product.stock_total == 15
    assert product.updated_at.isoformat().startswith(before_updated_at[:19])
    logs = db.scalars(
        select(InventoryLog).where(InventoryLog.sku_id == sku_id).order_by(InventoryLog.id.desc())
    ).all()
    assert len(logs) == 2  # 商品编辑调整库存 + 手工调整库存
    assert logs[0].delta == -47 and logs[0].stock_after == 3
    assert logs[0].operator_id is not None and logs[0].type == "admin_adjust"
    drift = db.execute(text("""
        SELECT p.id FROM products p JOIN (
            SELECT product_id,
                   COALESCE(MIN(CASE WHEN is_active = 1 THEN price END), 0) AS min_price,
                   COALESCE(MAX(CASE WHEN is_active = 1 THEN price END), 0) AS max_price,
                   COALESCE(SUM(CASE WHEN is_active = 1 AND unlimited_stock = 0 THEN stock END), 0) AS stock_total,
                   MAX(CASE WHEN is_active = 1 AND unlimited_stock = 1 THEN 1 ELSE 0 END) AS unlimited
            FROM product_skus GROUP BY product_id
        ) x ON x.product_id = p.id
        WHERE p.price_min <> x.min_price OR p.price_max <> x.max_price
           OR p.stock_total <> x.stock_total OR p.has_unlimited_stock <> x.unlimited
    """)).fetchall()
    assert drift == []

    # 下架 → 前台不可见；有库存流水引用不可删（v3.0 复合外键 RESTRICT）
    assert client.patch(
        f"{PREFIX}/admin/products/{pid}/status", json={"status": "off_sale"}, headers=headers
    ).status_code == 200
    assert client.get(f"{PREFIX}/products/{pid}").json()["code"] == "PRODUCT_NOT_FOUND"
    deleted = client.delete(f"{PREFIX}/admin/products/{pid}", headers=headers)
    assert deleted.status_code == 409 and deleted.json()["code"] == "PRODUCT_HAS_ORDERS"

    # 非草稿不可删
    on_sale = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(child.id, title="在售商品", status="on_sale"),
        headers=headers,
    )
    assert on_sale.status_code == 201
    not_allowed = client.delete(f"{PREFIX}/admin/products/{on_sale.json()['id']}", headers=headers)
    assert not_allowed.status_code == 409 and not_allowed.json()["code"] == "PRODUCT_DELETE_NOT_ALLOWED"

    # 草稿且无流水可删
    draft = client.post(f"{PREFIX}/admin/products", json=product_payload(child.id, title="待删草稿"), headers=headers)
    assert client.delete(f"{PREFIX}/admin/products/{draft.json()['id']}", headers=headers).status_code == 204


def test_admin_product_presale_and_sku_validation(client, db):
    create_admin(db)
    headers = admin_headers(client)
    root = create_category(db, "色纸立牌")
    leaf = create_category(db, "色纸", parent_id=root.id)
    cutoff, ship = future_presale_dates()

    bad_in_stock = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(leaf.id, presale_end_at=cutoff),
        headers=headers,
    )
    assert bad_in_stock.status_code == 422 and bad_in_stock.json()["code"] == "VALIDATION_ERROR"

    bad_presale = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(leaf.id, sale_mode="presale", presale_end_at=cutoff),
        headers=headers,
    )
    assert bad_presale.status_code == 422

    past_cutoff = (utcnow() - timedelta(days=1)).isoformat().replace("+00:00", "Z")
    past_presale = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(leaf.id, sale_mode="presale", presale_end_at=past_cutoff, estimated_ship_at=ship),
        headers=headers,
    )
    assert past_presale.status_code == 422

    bad_ship = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(
            leaf.id, sale_mode="presale", presale_end_at=cutoff,
            estimated_ship_at=(utcnow() + timedelta(days=2)).date().isoformat(),
        ),
        headers=headers,
    )
    assert bad_ship.status_code == 422  # 发货日早于截单日次日

    good_cutoff, good_ship = future_presale_dates(days=5)
    good_ship = (utcnow() + timedelta(days=20)).date().isoformat()
    ok = client.post(
        f"{PREFIX}/admin/products",
        json=product_payload(
            leaf.id,
            title="预售画集",
            sale_mode="presale",
            status="on_sale",
            presale_end_at=good_cutoff,
            estimated_ship_at=good_ship,
        ),
        headers=headers,
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["presale_ended"] is False
    assert client.get(f"{PREFIX}/presale").json()["total"] == 1

    # 非叶子分类拒绝挂商品
    non_leaf = client.post(
        f"{PREFIX}/admin/products", json=product_payload(root.id), headers=headers
    )
    assert non_leaf.status_code == 422

    # SKU 规格组合重复映射为 422（uk_skus_active_specs 兜底）
    dup_sku = product_payload(leaf.id, sale_mode="in_stock")
    dup_sku["skus"][1]["spec_values"] = dict(dup_sku["skus"][0]["spec_values"])
    duplicate = client.post(f"{PREFIX}/admin/products", json=dup_sku, headers=headers)
    assert duplicate.status_code == 422


def test_admin_product_filters_and_audit(client, db):
    create_admin(db)
    headers = admin_headers(client)
    leaf = create_category(db, "吧唧", parent_id=create_category(db, "徽章挂件").id)
    p = create_product(db, leaf.id, title="星野吧唧", status="draft", stock=2)
    p2 = create_product(db, leaf.id, title="正常库存商品", status="on_sale", stock=50)

    listed = client.get(
        f"{PREFIX}/admin/products", params={"keyword": "星野", "status": "draft"}, headers=headers
    )
    assert listed.status_code == 200 and [item["id"] for item in listed.json()["items"]] == [p.id]
    warn = client.get(f"{PREFIX}/admin/products", params={"stock_warning": "true"}, headers=headers)
    assert [item["id"] for item in warn.json()["items"]] == [p.id]
    assert client.get(f"{PREFIX}/admin/products/{p2.id}", headers=headers).json()["id"] == p2.id

    created = client.post(
        f"{PREFIX}/admin/products", json=product_payload(leaf.id, title="审计用草稿"), headers=headers
    )
    assert created.status_code == 201
    db.expire_all()
    actions = set(db.scalars(select(AdminAuditLog.action)).all())
    assert {"product.create"} <= actions
