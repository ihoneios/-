from __future__ import annotations

from datetime import timedelta

from app.core.timeutil import utcnow
from tests.helpers import create_buyer, create_category, create_product, buyer_headers

PREFIX = "/api/v1"


def test_categories_two_level_tree_and_removed_legacy_routes(client, db):
    root = create_category(db, "同人本", sort_order=1)
    child_a = create_category(db, "同人志", parent_id=root.id, sort_order=2)
    child_b = create_category(db, "画集", parent_id=root.id, sort_order=1)
    other = create_category(db, "徽章挂件", sort_order=0)
    create_category(db, "停用二级", parent_id=other.id, is_active=False)
    db.expire_all()
    assert root.level == 1 and child_a.level == 2 and other.level == 1

    resp = client.get(f"{PREFIX}/categories")
    assert resp.status_code == 200
    data = resp.json()
    assert [node["name"] for node in data] == ["徽章挂件", "同人本"]
    assert data[0]["children"] == []
    assert [node["name"] for node in data[1]["children"]] == ["画集", "同人志"]
    assert all(node["children"][0]["level"] == 2 for node in data if node["children"])

    # 停用一级后，其子级不再出现在前台分类树
    other.is_active = False
    db.commit()
    assert [node["name"] for node in client.get(f"{PREFIX}/categories").json()] == ["同人本"]

    # v3.0 已移除 IP / 角色 / 标签接口
    assert client.get(f"{PREFIX}/ips").status_code == 404
    assert client.get(f"{PREFIX}/tags").status_code == 404


def test_products_filter_sort_and_category_expansion(client, db):
    root = create_category(db, "同人本")
    child = create_category(db, "画集", parent_id=root.id)
    other = create_category(db, "徽章挂件")
    now = utcnow()
    p1 = create_product(
        db, child.id, title="星海旅人 画集", circle_name="星屑社", price=1000, sales_count=5,
        published_at=now - timedelta(days=2),
    )
    p2 = create_product(
        db, child.id, title="星轨特典", price=3000, sales_count=20,
        published_at=now - timedelta(days=1),
    )
    p3 = create_product(
        db, other.id, title="星野吧唧", price=2000, sales_count=1,
        published_at=now,
    )
    create_product(db, other.id, title="草稿商品", status="draft")
    create_product(db, other.id, title="下架商品", status="off_sale")
    sold_out = create_product(db, other.id, title="售罄商品", stock=0, price=100)

    def ids(**params):
        resp = client.get(f"{PREFIX}/products", params=params)
        assert resp.status_code == 200
        return [item["id"] for item in resp.json()["items"]]

    # 一级分类筛选自动展开二级
    assert set(ids(category_id=root.id)) == {p1.id, p2.id}
    assert set(ids(category_id=child.id)) == {p1.id, p2.id}
    # 关键词匹配标题与社团名
    assert set(ids(keyword="星屑社")) == {p1.id}
    assert set(ids(keyword="星")) == {p1.id, p2.id, p3.id}
    # 5 种排序稳定
    assert ids(sort="price_asc")[0] == sold_out.id
    assert ids(sort="price_desc")[0] == p2.id
    assert ids(sort="sales")[0] == p2.id
    assert ids(sort="latest")[0] in (p3.id, sold_out.id)
    assert set(ids(sort="default")) == {p1.id, p2.id, p3.id, sold_out.id}  # 含售罄，不含草稿 / 下架
    assert "sold_out" in client.get(f"{PREFIX}/products", params={"page_size": 1}).json()["items"][0]
    assert [item["id"] for item in client.get(f"{PREFIX}/products", params={"keyword": "星屑社"}).json()["items"]] == [p1.id]


def test_product_detail_aggregate_view_count_and_favorites(client, db):
    root = create_category(db, "同人本")
    p1 = create_product(db, root.id, title="主商品", circle_name="星屑社", detail_html="<p>详情</p>")
    p2 = create_product(db, root.id, title="同分类推荐 A", sales_count=10)
    p3 = create_product(db, root.id, title="同分类推荐 B", sales_count=30)
    create_product(db, root.id, title="草稿不推荐", status="draft")
    db.expire_all()
    assert p1.view_count == 0

    resp = client.get(f"{PREFIX}/products/{p1.id}")
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "主商品"
    assert data["studio_name"] == "星屑社"
    assert data["description"] == "<p>详情</p>"
    assert data["is_favorited"] is False
    assert data["images"] == ["/uploads/seed/test.png"]
    assert len(data["specs"]) == 0 and len(data["skus"]) == 1
    assert [item["id"] for item in data["related_products"]] == [p3.id, p2.id]
    db.expire_all()
    assert db.get(type(p1), p1.id).view_count == 1

    create_buyer(db)
    headers = buyer_headers(client)
    assert client.post(f"{PREFIX}/favorites", json={"product_id": p1.id}, headers=headers).status_code == 201
    assert client.get(f"{PREFIX}/products/{p1.id}", headers=headers).json()["is_favorited"] is True

    assert client.get(f"{PREFIX}/products/999999").json()["code"] == "PRODUCT_NOT_FOUND"
    off = create_product(db, root.id, title="已下架", status="off_sale")
    assert client.get(f"{PREFIX}/products/{off.id}").json()["code"] == "PRODUCT_NOT_FOUND"


def test_home_six_fields_and_floor_rules(client, db):
    root = create_category(db, "同人本")
    create_category(db, "画集", parent_id=root.id)
    now = utcnow()
    cutoff = now + timedelta(days=10)
    p_new = create_product(db, root.id, title="新品", published_at=now, sales_count=1)
    p_hot = create_product(db, root.id, title="热销", published_at=now - timedelta(days=5), sales_count=99)
    p_pre = create_product(
        db, root.id, title="预售中", sale_mode="presale", presale_end_at=cutoff,
        estimated_ship_at=(cutoff + timedelta(days=10)).date(),
        published_at=now - timedelta(days=2),
    )
    p_ended = create_product(
        db, root.id, title="已截单预售", sale_mode="presale", presale_end_at=now - timedelta(days=1),
        estimated_ship_at=(now + timedelta(days=10)).date(),
        published_at=now - timedelta(days=3),
    )
    create_product(db, root.id, title="草稿", status="draft")

    resp = client.get(f"{PREFIX}/home")
    assert resp.status_code == 200
    data = resp.json()
    assert set(data.keys()) == {
        "settings", "banners", "categories", "new_products", "hot_products", "presale_products"
    }
    assert data["settings"]["site_name"] == "次元小铺"
    assert data["banners"] == []
    assert len(data["categories"]) == 1 and len(data["categories"][0]["children"]) == 1
    assert [item["id"] for item in data["new_products"]] == [p_new.id, p_pre.id, p_ended.id, p_hot.id]
    assert data["hot_products"][0]["id"] == p_hot.id
    assert [item["id"] for item in data["presale_products"]] == [p_pre.id]


def test_presale_zone_tabs_and_notice(client, db):
    from app.models.content import SiteSetting

    root = create_category(db, "同人本")
    now = utcnow()
    cutoff = now + timedelta(days=7)
    in_presale = create_product(
        db, root.id, title="预售中", sale_mode="presale", presale_end_at=cutoff,
        estimated_ship_at=(cutoff + timedelta(days=10)).date(),
    )
    create_product(
        db, root.id, title="已截单", sale_mode="presale", presale_end_at=now - timedelta(days=1),
        estimated_ship_at=(now + timedelta(days=10)).date(),
    )
    new_stock = create_product(db, root.id, title="30 天内现货", published_at=now - timedelta(days=3))
    create_product(db, root.id, title="老现货", published_at=now - timedelta(days=60))
    db.add(SiteSetting(key="shop.presale_notice", value_json="自定义预售说明"))
    db.commit()

    r1 = client.get(f"{PREFIX}/presale", params={"tab": "presale"})
    assert r1.status_code == 200
    assert r1.json()["notice"] == "自定义预售说明"
    assert [item["id"] for item in r1.json()["items"]] == [in_presale.id]
    assert r1.json()["total"] == 1

    r2 = client.get(f"{PREFIX}/presale", params={"tab": "new"})
    assert r2.status_code == 200
    assert [item["id"] for item in r2.json()["items"]] == [new_stock.id]
    assert client.get(f"{PREFIX}/presale", params={"tab": "bad"}).status_code == 422


def test_public_settings_banners_and_announcements(client, db):
    from app.models.content import Announcement, Banner

    db.add(
        Banner(
            title="当前生效", theme="A", link_type="presale", link_url="/presale",
            start_at=utcnow() - timedelta(days=1), end_at=utcnow() + timedelta(days=1), sort_order=0,
        )
    )
    db.add(
        Banner(
            title="未到时间", theme="B", link_type="page", link_url="/products",
            start_at=utcnow() + timedelta(days=1), sort_order=1,
        )
    )
    db.add(
        Announcement(
            title="置顶公告", content="正文", is_pinned=True, is_active=True,
            published_at=utcnow() - timedelta(days=1),
        )
    )
    db.add(
        Announcement(
            title="定时公告", content="未来", is_active=True, published_at=utcnow() + timedelta(days=1)
        )
    )
    db.commit()

    settings = client.get(f"{PREFIX}/settings/public").json()
    assert settings["shipping_fee"] == 800 and settings["site_name"] == "次元小铺"
    banners = client.get(f"{PREFIX}/banners").json()
    assert [item["title"] for item in banners] == ["当前生效"]
    assert banners[0]["theme"] == "A" and "image_url" not in banners[0]

    anns = client.get(f"{PREFIX}/announcements").json()
    assert anns["total"] == 1 and anns["items"][0]["title"] == "置顶公告"
    assert "content" not in anns["items"][0]
    detail = client.get(f"{PREFIX}/announcements/{anns['items'][0]['id']}")
    assert detail.status_code == 200 and detail.json()["content"] == "正文"
