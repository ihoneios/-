from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.timeutil import utcnow
from app.db.session import SessionLocal
from app.models.admin import AdminAuditLog
from app.models.catalog import Product, Sku
from app.models.trade import InventoryLog
from tests.helpers import (
    ADMIN_PASSWORD,
    OPERATOR_PASSWORD,
    PRESALE_END_AT,
    SHIP_DATE,
    create_admin,
    create_product,
    login_admin,
    make_order_item_for_sku,
    product_payload,
    register_user,
)

TOMORROW = (utcnow().date() + timedelta(days=1)).isoformat()
TODAY = utcnow().date().isoformat()


def _setup(client, db):
    create_admin(db)
    h = login_admin(client)
    cat = client.post("/api/v1/admin/categories", json={"name": "测试分类"}, headers=h).json()["id"]
    return h, cat


def _detail_fields(resp):
    return {d["field"] for d in resp.json().get("details", [])}


def test_create_draft_and_sku_matrix(client, db):
    h, cat = _setup(client, db)
    payload = product_payload(
        category_id=cat,
        images=[],
        specs=[
            {"name": "角色", "values": ["星野", "凛"]},
            {"name": "款式", "values": ["立牌", "挂件"]},
        ],
        skus=[
            {"spec_values": {"角色": "星野", "款式": "立牌"}, "price": 4500, "original_price": 5200, "stock": 10},
            {"spec_values": {"角色": "星野", "款式": "挂件"}, "price": 3200, "stock": 0, "unlimited_stock": True},
            {"spec_values": {"角色": "凛", "款式": "立牌"}, "price": 4800, "stock": 5},
            {"spec_values": {"角色": "凛", "款式": "挂件"}, "price": 3300, "stock": 2, "is_active": False},
        ],
    )
    resp = client.post("/api/v1/admin/products", json=payload, headers=h)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["status"] == "draft"
    assert body["published_at"] is None
    assert body["cover_url"] == ""
    assert body["images"] == []
    assert len(body["skus"]) == 4
    # 启用 SKU 价格区间（停用的 3300 不参与）
    assert body["price_min"] == 3200 and body["price_max"] == 4800
    # 库存统计：不含停用 SKU，不限库存单列
    assert body["has_unlimited"] is True
    assert body["total_stock"] == 10 + 5
    assert body["sold_out"] is False
    assert body["low_stock"] is True  # 存在启用且库存 <= 5 的 SKU
    texts = {s["specs_text"]: s for s in body["skus"]}
    assert set(texts) == {"星野 / 立牌", "星野 / 挂件", "凛 / 立牌", "凛 / 挂件"}
    assert texts["星野 / 立牌"]["spec_values"] == {"角色": "星野", "款式": "立牌"}
    assert texts["星野 / 挂件"]["unlimited_stock"] is True


def test_create_publish_requires_images_and_active_sku(client, db):
    h, cat = _setup(client, db)
    r = client.post("/api/v1/admin/products", json=product_payload(category_id=cat, images=[], status="on_sale"), headers=h)
    assert r.status_code == 422 and r.json()["code"] == "VALIDATION_ERROR"
    assert "images" in _detail_fields(r)

    r = client.post(
        "/api/v1/admin/products",
        json=product_payload(
            category_id=cat, status="on_sale", skus=[{"price": 1000, "stock": 1, "is_active": False}]
        ),
        headers=h,
    )
    assert r.status_code == 422 and "skus" in _detail_fields(r)

    # 分类停用后上架报错
    r = client.post("/api/v1/admin/products", json=product_payload(category_id=cat, status="on_sale"), headers=h)
    assert r.status_code == 201
    created_id = r.json()["id"]
    client.patch(f"/api/v1/admin/categories/{cat}", json={"is_active": False}, headers=h)
    r = client.post("/api/v1/admin/products", json=product_payload(category_id=cat, title="另一件", status="on_sale"), headers=h)
    assert r.status_code == 422 and "category_id" in _detail_fields(r)
    detail = client.get(f"/api/v1/admin/products/{created_id}", headers=h).json()
    assert detail["status"] == "on_sale"


def test_create_product_validation_errors(client, db):
    h, cat = _setup(client, db)
    ip_id = client.post("/api/v1/admin/ips", json={"name": "星海旅人"}, headers=h).json()["id"]
    other_ip = client.post("/api/v1/admin/ips", json={"name": "月下茶会"}, headers=h).json()["id"]
    char_id = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": "星野"}, headers=h).json()["id"]
    other_char = client.post("/api/v1/admin/characters", json={"ip_id": other_ip, "name": "千夏"}, headers=h).json()["id"]

    def post(**over):
        payload = {"category_id": cat}
        payload.update(over)
        return client.post("/api/v1/admin/products", json=product_payload(**payload), headers=h)

    # 预售必须填截单时间与预计发货日期
    r = post(sale_mode="presale")
    assert r.status_code == 422 and "presale_end_at" in _detail_fields(r)
    r = post(sale_mode="presale", presale_end_at=PRESALE_END_AT)
    assert r.status_code == 422 and "estimated_ship_at" in _detail_fields(r)

    # 截单时间必须晚于保存时刻
    yesterday = utcnow() - timedelta(days=1)
    for bad_cutoff in (TODAY + "T00:00:00Z", yesterday.isoformat().replace("+00:00", "Z")):
        r = post(sale_mode="presale", presale_end_at=bad_cutoff, estimated_ship_at=SHIP_DATE)
        assert r.status_code == 422, bad_cutoff
        assert "presale_end_at" in _detail_fields(r)

    # 预计发货日期不能早于明天，也不能早于截单日次日
    for bad_date in (TODAY, (utcnow().date() - timedelta(days=1)).isoformat()):
        r = post(sale_mode="presale", presale_end_at=PRESALE_END_AT, estimated_ship_at=bad_date)
        assert r.status_code == 422, bad_date
        assert "estimated_ship_at" in _detail_fields(r)
    early_ship = (utcnow() + timedelta(days=9)).date().isoformat()
    r = post(sale_mode="presale", presale_end_at=PRESALE_END_AT, estimated_ship_at=early_ship)
    assert r.status_code == 422 and "estimated_ship_at" in _detail_fields(r)

    # 合法预售
    r = post(sale_mode="presale", presale_end_at=PRESALE_END_AT, estimated_ship_at=SHIP_DATE)
    assert r.status_code == 201
    body = r.json()
    assert body["estimated_ship_at"] == SHIP_DATE
    assert body["presale_end_at"] == PRESALE_END_AT
    assert body["presale_ended"] is False

    # 现货不能填写预计发货日期或截单时间
    for over in ({"estimated_ship_at": SHIP_DATE}, {"presale_end_at": PRESALE_END_AT}):
        r = post(sale_mode="in_stock", **over)
        assert r.status_code == 422
        assert set(over.keys()) <= _detail_fields(r)

    # 规格组合校验
    two_dims = [
        {"name": "角色", "values": ["星野", "凛"]},
        {"name": "款式", "values": ["立牌", "挂件"]},
    ]
    r = post(
        specs=two_dims,
        skus=[
            {"spec_values": {"角色": "星野", "款式": "立牌"}, "price": 1000, "stock": 1},
            {"spec_values": {"角色": "星野", "款式": "立牌"}, "price": 1000, "stock": 1},
        ],
    )
    assert r.status_code == 422 and "skus.1.spec_values" in _detail_fields(r)

    r = post(specs=two_dims, skus=[{"spec_values": {"角色": "星野"}, "price": 1000, "stock": 1}])
    assert r.status_code == 422 and "skus.0.spec_values" in _detail_fields(r)

    r = post(specs=two_dims, skus=[{"spec_values": {"角色": "路人", "款式": "立牌"}, "price": 1000, "stock": 1}])
    assert r.status_code == 422 and "skus.0.spec_values" in _detail_fields(r)

    r = post(specs=two_dims, skus=[{"spec_values": {"角色": "星野", "款式": "立牌", "颜色": "红"}, "price": 1000, "stock": 1}])
    assert r.status_code == 422 and "skus.0.spec_values" in _detail_fields(r)

    # 维度数量 / 名称重复 / 值重复
    three = [{"name": f"维度{i}", "values": ["A"]} for i in range(3)]
    assert post(specs=three, skus=[{"price": 1000, "stock": 1}]).status_code == 422
    assert post(specs=[{"name": "款式", "values": ["A"]}, {"name": "款式", "values": ["B"]}], skus=[{"spec_values": {"款式": "A"}, "price": 1000, "stock": 1}]).status_code == 422
    assert post(specs=[{"name": "款式", "values": ["A", "A"]}], skus=[{"spec_values": {"款式": "A"}, "price": 1000, "stock": 1}]).status_code == 422
    # 有规格但 SKU 未给 spec_values
    assert post(specs=[{"name": "款式", "values": ["A"]}], skus=[{"price": 1000, "stock": 1}]).status_code == 422

    # 价格 / 库存 / 划线价
    assert post(skus=[{"price": 0, "stock": 1}]).status_code == 422
    assert post(skus=[{"price": 1000, "stock": -1}]).status_code == 422
    assert post(skus=[{"price": 1000, "stock": 1, "original_price": 1000}]).status_code == 422
    assert post(skus=[{"price": 1000, "stock": 1, "original_price": 900}]).status_code == 422

    # 角色依赖 IP 且必须属于同一 IP
    r = post(character_id=char_id)
    assert r.status_code == 422 and "character_id" in _detail_fields(r)
    r = post(ip_id=ip_id, character_id=other_char)
    assert r.status_code == 422 and "character_id" in _detail_fields(r)
    assert post(ip_id=ip_id, character_id=char_id).status_code == 201

    # 不存在的外键
    assert post(category_id=9999).status_code == 404
    assert client.post("/api/v1/admin/products", json=product_payload(category_id=9999), headers=h).json()["code"] == "CATEGORY_NOT_FOUND"
    assert post(ip_id=9999).status_code == 404 and post(ip_id=9999).json()["code"] == "IP_NOT_FOUND"
    assert post(ip_id=ip_id, character_id=9999).status_code == 404 and post(ip_id=ip_id, character_id=9999).json()["code"] == "CHARACTER_NOT_FOUND"
    assert post(tag_ids=[9999]).status_code == 404 and post(tag_ids=[9999]).json()["code"] == "TAG_NOT_FOUND"

    # 图片地址非法 / 超过 10 张
    assert post(images=[{"url": "javascript:alert(1)"}]).status_code == 422
    assert post(images=[{"url": f"/uploads/{i}.png"} for i in range(11)]).status_code == 422

    # 状态非法
    assert post(status="bogus").status_code == 422

    # 标题为空
    assert post(title="   ").status_code == 422


def test_update_product_replaces_children_and_recomputes(client, db):
    h, cat = _setup(client, db)
    tag_id = client.post("/api/v1/admin/tags", json={"name": "限定"}, headers=h).json()["id"]
    created = create_product(
        client,
        h,
        category_id=cat,
        title="旧标题",
        images=[{"url": "/uploads/old.png"}],
        tag_ids=[tag_id],
        specs=[{"name": "款式", "values": ["A", "B"]}],
        skus=[
            {"spec_values": {"款式": "A"}, "price": 1000, "stock": 5},
            {"spec_values": {"款式": "B"}, "price": 2000, "stock": 6},
        ],
    )
    pid = created["id"]
    sku_a = next(s for s in created["skus"] if s["specs_text"] == "A")
    sku_b = next(s for s in created["skus"] if s["specs_text"] == "B")

    payload = product_payload(
        category_id=cat,
        title="新标题",
        subtitle=None,
        images=[{"url": "/uploads/new1.png"}, {"url": "/uploads/new2.png"}],
        specs=[{"name": "款式", "values": ["A", "B", "C"]}],
        skus=[
            {"id": sku_a["id"], "spec_values": {"款式": "A"}, "price": 1500, "stock": 8, "sku_code": "A-01"},
            {"spec_values": {"款式": "C"}, "price": 2500, "stock": 4},
        ],
        tag_ids=[],
    )
    r = client.put(f"/api/v1/admin/products/{pid}", json=payload, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["title"] == "新标题"
    assert body["subtitle"] is None
    assert body["images"] == ["/uploads/new1.png", "/uploads/new2.png"]
    assert body["cover_url"] == "/uploads/new1.png"
    assert [s["name"] for s in body["specs"]] == ["款式"]
    assert body["specs"][0]["values"] == ["A", "B", "C"]
    assert body["tags"] == []
    assert body["price_min"] == 1500 and body["price_max"] == 2500
    assert body["total_stock"] == 8 + 4

    remaining = {s["specs_text"]: s for s in body["skus"]}
    assert set(remaining) == {"A", "C"}
    # 保留 id 的 SKU 被更新
    assert remaining["A"]["id"] == sku_a["id"]
    assert remaining["A"]["price"] == 1500 and remaining["A"]["stock"] == 8
    assert remaining["A"]["sku_code"] == "A-01"
    # 未被订单引用的旧 SKU 物理删除（SQLite 会复用被删行的自增 ID，因此按 specs_text 校验）
    with SessionLocal() as session:
        rows = session.scalars(select(Sku).where(Sku.product_id == pid)).all()
        assert sorted(r.specs_text for r in rows) == ["A", "C"]
        assert session.scalars(select(Sku).where(Sku.product_id == pid, Sku.specs_text == "B")).all() == []
        log = session.scalar(
            select(InventoryLog).where(InventoryLog.sku_id == sku_a["id"], InventoryLog.type == "admin_adjust")
        )
        assert log is not None and log.delta == 3 and log.stock_after == 8

    # 更新不存在的 SKU id
    bad = product_payload(category_id=cat, skus=[{"id": 987654, "price": 1000, "stock": 1}])
    r = client.put(f"/api/v1/admin/products/{pid}", json=bad, headers=h)
    assert r.status_code == 404 and r.json()["code"] == "SKU_NOT_FOUND"

    # 不存在商品
    r = client.put("/api/v1/admin/products/99999", json=product_payload(category_id=cat), headers=h)
    assert r.status_code == 404 and r.json()["code"] == "PRODUCT_NOT_FOUND"

    # 后台审计
    logs = db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "product.update")).all()
    assert len(logs) >= 1
    assert "skus" in logs[0].detail


def test_removed_sku_referenced_by_order_is_deactivated_and_combo_can_be_reused(client, db):
    h, cat = _setup(client, db)
    register_user(client, "buyer@example.com")
    created = create_product(
        client,
        h,
        category_id=cat,
        status="on_sale",
        specs=[{"name": "款式", "values": ["A", "B"]}],
        skus=[
            {"spec_values": {"款式": "A"}, "price": 1000, "stock": 5},
            {"spec_values": {"款式": "B"}, "price": 2000, "stock": 6},
        ],
    )
    pid = created["id"]
    sku_a = next(s for s in created["skus"] if s["specs_text"] == "A")
    sku_b = next(s for s in created["skus"] if s["specs_text"] == "B")
    make_order_item_for_sku(db, "buyer@example.com", sku_a["id"])

    # 移除 A（有订单引用 → 停用保留），保留 B
    payload = product_payload(
        category_id=cat,
        specs=[{"name": "款式", "values": ["A", "B"]}],
        skus=[{"id": sku_b["id"], "spec_values": {"款式": "B"}, "price": 2000, "stock": 6}],
    )
    body = client.put(f"/api/v1/admin/products/{pid}", json=payload, headers=h).json()
    by_id = {s["id"]: s for s in body["skus"]}
    assert sku_a["id"] in by_id and by_id[sku_a["id"]]["is_active"] is False
    assert all(s["is_active"] for s in body["skus"] if s["id"] != sku_a["id"])
    # 库存 / 价格区间 / 可售只按启用 SKU 统计
    assert body["total_stock"] == 6
    assert body["price_min"] == 2000 and body["price_max"] == 2000
    # 前台详情不展示停用 SKU
    public_detail = client.get(f"/api/v1/products/{pid}").json()
    assert [s["specs_text"] for s in public_detail["skus"]] == ["B"]

    # 再次保存：用新 SKU（新 id）复用被停用的「A」组合，部分唯一索引只约束启用行
    payload2 = product_payload(
        category_id=cat,
        specs=[{"name": "款式", "values": ["A", "B"]}],
        skus=[
            {"id": sku_b["id"], "spec_values": {"款式": "B"}, "price": 2000, "stock": 6},
            {"spec_values": {"款式": "A"}, "price": 1800, "stock": 9},
        ],
    )
    r = client.put(f"/api/v1/admin/products/{pid}", json=payload2, headers=h)
    assert r.status_code == 200, r.text
    body2 = r.json()
    a_rows = [s for s in body2["skus"] if s["specs_text"] == "A"]
    assert len(a_rows) == 2
    assert sorted(s["is_active"] for s in a_rows) == [False, True]
    assert body2["total_stock"] == 6 + 9
    assert body2["price_min"] == 1800 and body2["price_max"] == 2000
    public_detail = client.get(f"/api/v1/products/{pid}").json()
    assert sorted(s["specs_text"] for s in public_detail["skus"]) == ["A", "B"]


def test_status_transitions_and_public_visibility(client, db):
    h, cat = _setup(client, db)
    created = create_product(client, h, category_id=cat, images=[], title="状态测试")
    pid = created["id"]

    # 草稿 → 下架 不允许
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "off_sale"}, headers=h)
    assert r.status_code == 409 and r.json()["code"] == "PRODUCT_STATUS_NOT_ALLOWED"

    # 缺图时上架失败
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 422 and "images" in _detail_fields(r)

    # 补图后上架
    client.put(f"/api/v1/admin/products/{pid}", json=product_payload(category_id=cat, title="状态测试"), headers=h)
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 200, r.text
    on_sale = r.json()
    assert on_sale["status"] == "on_sale" and on_sale["published_at"] is not None
    first_published_at = on_sale["published_at"]
    assert client.get("/api/v1/products").json()["total"] == 1
    assert client.get(f"/api/v1/products/{pid}").status_code == 200

    # 重复上架幂等
    again = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert again.status_code == 200 and again.json()["status"] == "on_sale"

    # 下架后前台不可见，公开详情 404
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "off_sale"}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "off_sale"
    assert client.get("/api/v1/products").json()["total"] == 0
    assert client.get(f"/api/v1/products/{pid}").status_code == 404

    # 重新上架，发布时间不变
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 200 and r.json()["published_at"] == first_published_at

    # 非法目标状态
    assert client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "draft"}, headers=h).status_code == 422
    assert client.patch("/api/v1/admin/products/9999/status", json={"status": "on_sale"}, headers=h).status_code == 404

    # 预售商品预计发货日期已过期时不允许重新上架
    presale = create_product(
        client,
        h,
        category_id=cat,
        title="过期预售",
        sale_mode="presale",
        presale_end_at=PRESALE_END_AT,
        estimated_ship_at=SHIP_DATE,
        status="on_sale",
    )
    client.patch(f"/api/v1/admin/products/{presale['id']}/status", json={"status": "off_sale"}, headers=h)
    with SessionLocal() as session:
        product = session.get(Product, presale["id"])
        product.estimated_ship_at = utcnow().date() - timedelta(days=1)
        session.commit()
    r = client.patch(f"/api/v1/admin/products/{presale['id']}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 422 and "estimated_ship_at" in _detail_fields(r)


def _product_update_payload(detail: dict) -> dict:
    return {
        "title": detail["title"],
        "subtitle": detail["subtitle"],
        "product_type": detail["product_type"],
        "sale_mode": detail["sale_mode"],
        "category_id": detail["category"]["id"],
        "ip_id": detail["ip"]["id"] if detail.get("ip") else None,
        "character_id": detail["character"]["id"] if detail.get("character") else None,
        "studio_name": detail["studio_name"],
        "images": [{"url": url, "sort_order": idx} for idx, url in enumerate(detail["images"])],
        "description": detail["description"],
        "purchase_notice": detail["purchase_notice"],
        "presale_end_at": detail["presale_end_at"],
        "estimated_ship_at": detail["estimated_ship_at"],
        "is_featured": detail["is_featured"],
        "sort_weight": detail["sort_weight"],
        "specs": [
            {"id": spec["id"], "name": spec["name"], "values": spec["values"], "sort_order": spec["sort_order"]}
            for spec in detail["specs"]
        ],
        "skus": [
            {
                "id": sku["id"],
                "spec_values": sku["spec_values"],
                "price": sku["price"],
                "original_price": sku["original_price"],
                "stock": sku["stock"],
                "unlimited_stock": sku["unlimited_stock"],
                "image_url": sku["image_url"],
                "sku_code": sku["sku_code"],
                "is_active": sku["is_active"],
                "sort_order": sku["sort_order"],
            }
            for sku in detail["skus"]
        ],
        "tag_ids": [tag["id"] for tag in detail["tags"]],
    }


def test_presale_cutoff_fields_derivation_and_update(client, catalog):
    data, h = catalog
    pid = data["p1"]  # 预售商品，截单时间在未来

    # 列表 / 详情返回截单字段；未截单前 presale_ended=false
    card = next(p for p in client.get("/api/v1/products").json()["items"] if p["id"] == pid)
    assert card["presale_end_at"] == PRESALE_END_AT and card["presale_ended"] is False
    public_detail = client.get(f"/api/v1/products/{pid}").json()
    assert public_detail["presale_end_at"] == PRESALE_END_AT and public_detail["presale_ended"] is False
    assert public_detail["is_favorited"] is False
    admin_item = next(
        p for p in client.get("/api/v1/admin/products", params={"sale_mode": "presale"}, headers=h).json()["items"]
        if p["id"] == pid
    )
    assert admin_item["presale_end_at"] == PRESALE_END_AT and admin_item["presale_ended"] is False

    # 现货商品两项恒为 null/false
    p2_card = next(p for p in client.get("/api/v1/products").json()["items"] if p["id"] == data["p2"])
    assert p2_card["presale_end_at"] is None and p2_card["presale_ended"] is False

    # 把截单时间改到过去（读时派生，不改商品状态）
    past = utcnow() - timedelta(hours=1)
    with SessionLocal() as session:
        product = session.get(Product, pid)
        product.presale_end_at = past
        session.commit()
    public_detail = client.get(f"/api/v1/products/{pid}").json()
    assert public_detail["presale_ended"] is True
    admin_detail = client.get(f"/api/v1/admin/products/{pid}", headers=h).json()
    assert admin_detail["status"] == "on_sale" and admin_detail["presale_ended"] is True

    # 已截单商品：不改截单时间仍可编辑其他字段
    payload = _product_update_payload(admin_detail)
    payload["title"] = "星海旅人 星野 亚克力立牌（已截单编辑）"
    r = client.put(f"/api/v1/admin/products/{pid}", json=payload, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["presale_ended"] is True
    assert r.json()["title"].endswith("（已截单编辑）")

    # 把截单时间改为过去 = 提前截单：保存成功，读时派生的 presale_ended 立即为 true
    early_cutoff = (utcnow() - timedelta(days=2)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    early = _product_update_payload(admin_detail)
    early["title"] = "星海旅人 星野 亚克力立牌（已截单编辑）"
    early["presale_end_at"] = early_cutoff
    r = client.put(f"/api/v1/admin/products/{pid}", json=early, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["presale_end_at"] == early_cutoff and r.json()["presale_ended"] is True

    # 已截单商品下架后不能重新上架，需先延长截单时间
    assert client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "off_sale"}, headers=h).status_code == 200
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 422 and "presale_end_at" in _detail_fields(r)

    extended = (utcnow() + timedelta(days=5)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    good = _product_update_payload(admin_detail)
    good["title"] = "星海旅人 星野 亚克力立牌（已截单编辑）"
    good["presale_end_at"] = extended
    r = client.put(f"/api/v1/admin/products/{pid}", json=good, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["presale_end_at"] == extended and r.json()["presale_ended"] is False
    r = client.patch(f"/api/v1/admin/products/{pid}/status", json={"status": "on_sale"}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "on_sale"

    # 预售改现货：清空两项
    switch = _product_update_payload(r.json())
    switch["sale_mode"] = "in_stock"
    switch["presale_end_at"] = None
    switch["estimated_ship_at"] = None
    r = client.put(f"/api/v1/admin/products/{pid}", json=switch, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["sale_mode"] == "in_stock"
    assert body["presale_end_at"] is None and body["estimated_ship_at"] is None
    assert body["presale_ended"] is False


def test_product_delete_rules(client, db):
    h, cat = _setup(client, db)
    register_user(client, "buyer@example.com")

    draft = create_product(client, h, category_id=cat, title="可删除草稿")
    assert client.delete(f"/api/v1/admin/products/{draft['id']}", headers=h).status_code == 204
    assert client.get(f"/api/v1/admin/products/{draft['id']}", headers=h).status_code == 404

    on_sale = create_product(client, h, category_id=cat, title="在售商品", status="on_sale")
    r = client.delete(f"/api/v1/admin/products/{on_sale['id']}", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "PRODUCT_DELETE_NOT_ALLOWED"

    off_sale = create_product(client, h, category_id=cat, title="下架商品", status="on_sale")
    client.patch(f"/api/v1/admin/products/{off_sale['id']}/status", json={"status": "off_sale"}, headers=h)
    r = client.delete(f"/api/v1/admin/products/{off_sale['id']}", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "PRODUCT_DELETE_NOT_ALLOWED"

    # 草稿但被订单引用（历史数据）也不可删
    referenced = create_product(client, h, category_id=cat, title="有订单的草稿")
    make_order_item_for_sku(db, "buyer@example.com", referenced["skus"][0]["id"], order_no="AC202612230000000077")
    r = client.delete(f"/api/v1/admin/products/{referenced['id']}", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "PRODUCT_HAS_ORDERS"

    assert client.delete("/api/v1/admin/products/9999", headers=h).status_code == 404


def test_stock_adjust_and_inventory_logs(client, db):
    h, cat = _setup(client, db)
    created = create_product(client, h, category_id=cat, skus=[{"price": 1000, "stock": 10}])
    sku_id = created["skus"][0]["id"]

    r = client.patch(f"/api/v1/admin/skus/{sku_id}/stock", json={"stock": 25, "note": "盘点修正"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["stock"] == 25 and r.json()["product_id"] == created["id"]
    assert r.json()["available"] is True

    # 相同库存不重复记账
    client.patch(f"/api/v1/admin/skus/{sku_id}/stock", json={"stock": 25}, headers=h)

    # 切换不限库存
    r = client.patch(f"/api/v1/admin/skus/{sku_id}/stock", json={"unlimited_stock": True}, headers=h)
    assert r.status_code == 200 and r.json()["unlimited_stock"] is True

    logs = db.scalars(select(InventoryLog).where(InventoryLog.sku_id == sku_id).order_by(InventoryLog.id)).all()
    assert len(logs) == 2
    assert logs[0].type == "admin_adjust" and logs[0].delta == 15 and logs[0].stock_after == 25
    assert logs[0].note == "盘点修正" and logs[0].operator_admin_id is not None
    assert logs[1].delta == 0 and logs[1].stock_after == 25 and "不限库存" in (logs[1].note or "")
    assert db.scalar(select(AdminAuditLog).where(AdminAuditLog.action == "sku.stock_adjust")) is not None

    # 参数校验
    assert client.patch(f"/api/v1/admin/skus/{sku_id}/stock", json={}, headers=h).status_code == 422
    assert client.patch(f"/api/v1/admin/skus/{sku_id}/stock", json={"stock": -1}, headers=h).status_code == 422
    r = client.patch("/api/v1/admin/skus/999999/stock", json={"stock": 1}, headers=h)
    assert r.status_code == 404 and r.json()["code"] == "SKU_NOT_FOUND"


def test_admin_product_list_filters(client, catalog):
    data, h = catalog

    def query(qs: str = "") -> tuple[list[int], int]:
        r = client.get(f"/api/v1/admin/products{qs}", headers=h)
        assert r.status_code == 200, r.text
        body = r.json()
        return [item["id"] for item in body["items"]], body["total"]

    ids, total = query()
    assert total == 5 and set(ids) == {data["p1"], data["p2"], data["p3"], data["p4"], data["p5"]}

    ids, _ = query("?status=draft")
    assert ids == [data["p4"]]
    ids, _ = query("?status=on_sale")
    assert set(ids) == {data["p1"], data["p2"], data["p3"]}
    ids, _ = query("?status=off_sale")
    assert ids == [data["p5"]]

    # v2.0 分类一级平铺：精确匹配，不含下级
    ids, _ = query(f"?category_id={data['top_acrylic']}")
    assert ids == []
    ids, _ = query(f"?category_id={data['stand']}")
    assert set(ids) == {data["p1"], data["p4"], data["p5"]}
    ids, _ = query(f"?ip_id={data['ip_star']}")
    assert set(ids) == {data["p1"], data["p3"]}
    ids, _ = query("?product_type=official")
    assert ids == [data["p2"]]
    ids, _ = query("?sale_mode=presale")
    assert ids == [data["p1"]]
    ids, _ = query("?keyword=星海")
    assert set(ids) == {data["p1"], data["p3"]}

    # 库存预警：p3 售罄；p4/p5 库存 5 且阈值 5 → 低库存
    ids, _ = query("?stock_warning=true")
    assert data["p3"] in ids and data["p1"] not in ids and data["p2"] not in ids
    assert data["p4"] in ids and data["p5"] in ids

    # 不限库存商品不算售罄 / 低库存
    unlimited = create_product(
        client,
        h,
        category_id=data["stand"],
        title="不限库存商品",
        skus=[{"price": 999, "stock": 0, "unlimited_stock": True}],
        status="on_sale",
    )
    ids, _ = query("?stock_warning=true")
    assert unlimited["id"] not in ids
    listed = client.get("/api/v1/admin/products?keyword=不限库存", headers=h).json()["items"][0]
    assert listed["has_unlimited"] is True and listed["sold_out"] is False and listed["low_stock"] is False

    # 调整 p2 库存到 3 后进入预警
    p2_detail = client.get(f"/api/v1/admin/products/{data['p2']}", headers=h).json()
    client.patch(f"/api/v1/admin/skus/{p2_detail['skus'][0]['id']}/stock", json={"stock": 3}, headers=h)
    ids, _ = query("?stock_warning=true")
    assert data["p2"] in ids

    # 分页
    body = client.get("/api/v1/admin/products?page_size=2&page=1", headers=h).json()
    assert len(body["items"]) == 2 and body["total"] == 6
    assert client.get("/api/v1/admin/products?status=bogus", headers=h).status_code == 422


def test_admin_product_permissions_and_operator_access(client, db):
    h, cat = _setup(client, db)
    create_admin(db, "operator", OPERATOR_PASSWORD, "operator", "小运营")
    op = login_admin(client, "operator", OPERATOR_PASSWORD)

    # 运营可建、可改、可下架
    created = create_product(client, op, category_id=cat, title="运营建的商品", status="on_sale")
    assert created["status"] == "on_sale"
    r = client.patch(f"/api/v1/admin/products/{created['id']}/status", json={"status": "off_sale"}, headers=op)
    assert r.status_code == 200

    # 未登录 / 普通用户
    assert client.get("/api/v1/admin/products").status_code == 401
    assert client.post("/api/v1/admin/products", json=product_payload(category_id=cat)).status_code == 401
    pair = register_user(client, "shopper@example.com")
    uh = {"Authorization": f"Bearer {pair['access_token']}"}
    assert client.get("/api/v1/admin/products", headers=uh).status_code == 401
    assert client.patch(f"/api/v1/admin/skus/{created['skus'][0]['id']}/stock", json={"stock": 1}, headers=uh).status_code == 401

    # 审计日志记录了操作人用户名
    logs = db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "product.create")).all()
    assert len(logs) == 1 and logs[0].admin_username == "operator" and logs[0].target_id == str(created["id"])
