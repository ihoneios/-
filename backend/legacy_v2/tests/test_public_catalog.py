from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.timeutil import utcnow
from app.models.content import Announcement, Banner
from app.models.user import ProductFavorite, User
from tests.helpers import PRESALE_END_AT, setup_buyer


def _ids(payload):
    return [item["id"] for item in payload["items"]]


def test_home_aggregate(client, catalog):
    data, _ = catalog
    resp = client.get("/api/v1/home")
    assert resp.status_code == 200, resp.text
    home = resp.json()

    assert home["settings"]["site_name"] == "次元小铺"
    assert home["settings"]["shipping_fee"] == 800
    assert home["settings"]["free_shipping_threshold"] == 9900
    assert home["banners"] == []
    assert home["announcements"] == []

    assert [c["name"] for c in home["categories"]] == [
        "亚克力制品", "立牌", "挂件", "徽章 / 吧唧", "圆形吧唧"
    ]
    assert all(c["parent_id"] is None and c["children"] == [] for c in home["categories"])
    assert len(home["ips"]) == 2
    assert [p["id"] for p in home["featured_products"]] == [data["p1"]]
    assert [p["id"] for p in home["presale_products"]] == [data["p1"]]


def test_public_list_only_on_sale_and_default_sort(client, catalog):
    data, _ = catalog
    resp = client.get("/api/v1/products")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 3
    assert _ids(body) == [data["p1"], data["p2"], data["p3"]]
    assert data["p4"] not in _ids(body) and data["p5"] not in _ids(body)
    assert body["page"] == 1 and body["page_size"] == 20

    by_id = {item["id"]: item for item in body["items"]}
    assert by_id[data["p1"]]["sold_out"] is False
    assert by_id[data["p3"]]["sold_out"] is True
    assert by_id[data["p1"]]["price_min"] == 3200
    assert by_id[data["p1"]]["price_max"] == 4500
    assert by_id[data["p1"]]["original_price"] == 5200
    assert by_id[data["p2"]]["original_price"] is None
    assert by_id[data["p2"]]["category"]["name"] == "圆形吧唧"
    assert by_id[data["p1"]]["ip"]["name"] == "星海旅人"
    assert by_id[data["p1"]]["tags"] == [{"id": data["tag_limited"], "name": "限定"}]
    assert by_id[data["p1"]]["estimated_ship_at"]
    assert by_id[data["p1"]]["presale_end_at"] == PRESALE_END_AT
    assert by_id[data["p1"]]["presale_ended"] is False
    assert by_id[data["p2"]]["estimated_ship_at"] is None
    assert by_id[data["p2"]]["presale_end_at"] is None
    assert by_id[data["p2"]]["presale_ended"] is False


def test_public_filters(client, catalog):
    data, _ = catalog

    def ids(query: str) -> list[int]:
        r = client.get(f"/api/v1/products?{query}")
        assert r.status_code == 200, r.text
        return _ids(r.json())

    assert ids("product_type=official") == [data["p2"]]
    assert ids("product_type=doujin") == [data["p1"], data["p3"]]
    assert ids("sale_mode=presale") == [data["p1"]]
    assert ids(f"ip_id={data['ip_star']}") == [data["p1"], data["p3"]]
    assert ids(f"character_id={data['star_lin']}") == [data["p3"]]
    assert ids(f"tag_id={data['tag_limited']}") == [data["p1"]]
    # v2.0 分类一级平铺：category_id 精确匹配，不含下级
    assert ids(f"category_id={data['top_acrylic']}") == []
    assert ids(f"category_id={data['stand']}") == [data["p1"]]
    assert ids(f"category_id={data['charm']}") == [data["p3"]]
    assert ids(f"category_id={data['round_badge']}") == [data["p2"]]
    assert ids("is_featured=true") == [data["p1"]]
    # 组合筛选
    assert ids(f"ip_id={data['ip_star']}&product_type=doujin&sale_mode=in_stock") == [data["p3"]]
    assert ids("sale_mode=presale&product_type=official") == []


def test_public_keyword_search(client, catalog):
    data, _ = catalog

    def ids(keyword: str) -> list[int]:
        r = client.get("/api/v1/products", params={"keyword": keyword})
        assert r.status_code == 200
        return _ids(r.json())

    assert ids("星海") == [data["p1"], data["p3"]]  # 标题 + IP 名
    assert ids("千夏") == [data["p2"]]  # 标题 + 角色名
    assert ids("月下茶会官方") == [data["p2"]]  # 社团 / 画师
    assert ids("星屑社") == [data["p1"], data["p3"]]
    assert ids("不存在的关键词") == []


def test_public_sorting(client, catalog):
    data, _ = catalog

    def ids(sort: str) -> list[int]:
        r = client.get("/api/v1/products", params={"sort": sort})
        assert r.status_code == 200, r.text
        return _ids(r.json())

    assert ids("price_asc") == [data["p2"], data["p3"], data["p1"]]
    assert ids("price_desc") == [data["p1"], data["p3"], data["p2"]]
    assert ids("sales") == [data["p2"], data["p3"], data["p1"]]
    assert ids("latest") == [data["p3"], data["p2"], data["p1"]]
    assert ids("default") == [data["p1"], data["p2"], data["p3"]]


def test_public_pagination_and_validation(client, catalog):
    data, _ = catalog
    page1 = client.get("/api/v1/products", params={"page_size": 2, "page": 1}).json()
    assert _ids(page1) == [data["p1"], data["p2"]]
    assert page1["total"] == 3 and page1["page_size"] == 2
    page2 = client.get("/api/v1/products", params={"page_size": 2, "page": 2}).json()
    assert _ids(page2) == [data["p3"]]
    page3 = client.get("/api/v1/products", params={"page_size": 2, "page": 3}).json()
    assert page3["items"] == [] and page3["total"] == 3

    for bad in (
        "product_type=unknown",
        "sale_mode=unknown",
        "sort=random",
        "page=0",
        "page_size=101",
        "page_size=0",
    ):
        resp = client.get(f"/api/v1/products?{bad}")
        assert resp.status_code == 422, bad
        assert resp.json()["code"] == "VALIDATION_ERROR"


def test_product_detail_full_shape(client, catalog):
    data, _ = catalog
    resp = client.get(f"/api/v1/products/{data['p1']}")
    assert resp.status_code == 200, resp.text
    detail = resp.json()

    assert detail["images"] == ["/uploads/test/p1_1.png", "/uploads/test/p1_2.png"]
    assert detail["cover_url"] == "/uploads/test/p1_1.png"
    assert detail["studio_name"] == "星屑社"
    assert detail["description"].startswith("## 描述")
    assert detail["purchase_notice"] == "购买须知"
    assert detail["sold_out"] is False
    assert detail["original_price"] == 5200
    assert detail["is_featured"] is True
    assert detail["presale_end_at"] == PRESALE_END_AT
    assert detail["presale_ended"] is False
    assert detail["is_favorited"] is False
    assert detail["specs"] == [
        {"id": detail["specs"][0]["id"], "name": "角色", "values": ["星野", "凛"], "sort_order": 0},
        {"id": detail["specs"][1]["id"], "name": "款式", "values": ["立牌", "挂件"], "sort_order": 1},
    ]
    assert len(detail["skus"]) == 4
    first = detail["skus"][0]
    assert first["spec_values"] == {"角色": "星野", "款式": "立牌"}
    assert first["specs_text"] == "星野 / 立牌"
    assert first["price"] == 4500 and first["original_price"] == 5200 and first["stock"] == 50
    assert first["available"] is True and first["unlimited_stock"] is False
    assert {s["specs_text"] for s in detail["skus"]} == {"星野 / 立牌", "星野 / 挂件", "凛 / 立牌", "凛 / 挂件"}
    # 相关推荐：同 IP 或同分类的其他在售商品，排除自身
    related_ids = [p["id"] for p in detail["related_products"]]
    assert data["p1"] not in related_ids
    assert data["p3"] in related_ids
    assert data["p4"] not in related_ids and data["p5"] not in related_ids

    # 浏览量累加
    first_view = detail["view_count"]
    second = client.get(f"/api/v1/products/{data['p1']}").json()
    assert second["view_count"] == first_view + 1


def test_product_detail_is_favorited(client, catalog, db):
    data, _ = catalog
    pid = data["p1"]
    h = setup_buyer(client, "fav@example.com")

    # 未登录 / 无效令牌均按游客处理（不返回 401）
    assert client.get(f"/api/v1/products/{pid}").json()["is_favorited"] is False
    bogus = {"Authorization": "Bearer not-a-real-token"}
    resp = client.get(f"/api/v1/products/{pid}", headers=bogus)
    assert resp.status_code == 200 and resp.json()["is_favorited"] is False

    # 登录但未收藏
    assert client.get(f"/api/v1/products/{pid}", headers=h).json()["is_favorited"] is False

    # 写入收藏记录后返回真实状态（收藏写接口在后续批次提供）
    user = db.scalar(select(User).where(User.email == "fav@example.com"))
    assert user is not None
    db.add(ProductFavorite(user_id=user.id, product_id=pid))
    db.commit()
    detail = client.get(f"/api/v1/products/{pid}", headers=h).json()
    assert detail["is_favorited"] is True

    # 其他用户不受影响
    other_h = setup_buyer(client, "other@example.com")
    assert client.get(f"/api/v1/products/{pid}", headers=other_h).json()["is_favorited"] is False


def test_product_detail_sold_out_and_not_found(client, catalog):
    data, _ = catalog
    p3 = client.get(f"/api/v1/products/{data['p3']}").json()
    assert p3["sold_out"] is True
    assert p3["skus"][0]["stock"] == 0 and p3["skus"][0]["available"] is False

    for product_id, expected in ((data["p4"], 404), (data["p5"], 404), (999999, 404)):
        resp = client.get(f"/api/v1/products/{product_id}")
        assert resp.status_code == expected
        assert resp.json()["code"] == "PRODUCT_NOT_FOUND"

    assert client.get("/api/v1/products/abc").status_code == 422


def test_public_settings_endpoint(client):
    resp = client.get("/api/v1/settings/public")
    assert resp.status_code == 200
    body = resp.json()
    assert body["site_name"] == "次元小铺"
    assert body["shipping_fee"] == 800
    assert body["free_shipping_threshold"] == 9900
    assert body["icp_no"] == ""
    assert set(body.keys()) == {
        "site_name",
        "logo_url",
        "shipping_fee",
        "free_shipping_threshold",
        "contact",
        "disclaimer",
        "icp_no",
        "presale_notice",
    }


def test_announcements_list_and_detail_visibility(client, db):
    now = utcnow()
    db.add_all(
        [
            Announcement(title="置顶旧公告", content="正文1", is_pinned=True, is_active=True, published_at=now - timedelta(days=2)),
            Announcement(title="普通新公告", content="正文2", is_pinned=False, is_active=True, published_at=now - timedelta(hours=1)),
            Announcement(title="停用公告", content="正文3", is_pinned=False, is_active=False, published_at=now - timedelta(hours=2)),
            Announcement(title="定时公告", content="正文4", is_pinned=False, is_active=True, published_at=now + timedelta(days=1)),
        ]
    )
    db.commit()

    listing = client.get("/api/v1/announcements")
    assert listing.status_code == 200
    body = listing.json()
    assert [a["title"] for a in body["items"]] == ["置顶旧公告", "普通新公告"]
    assert body["total"] == 2
    assert "content" not in body["items"][0]

    detail = client.get(f"/api/v1/announcements/{body['items'][0]['id']}")
    assert detail.status_code == 200
    assert detail.json()["content"] == "正文1"
    assert detail.json()["published_at"].endswith("Z")

    # 停用 / 未到发布时间的公告对前台不可见
    all_rows = db.query(Announcement).all()
    hidden = [a.id for a in all_rows if a.title in ("停用公告", "定时公告")]
    for ann_id in hidden:
        resp = client.get(f"/api/v1/announcements/{ann_id}")
        assert resp.status_code == 404
        assert resp.json()["code"] == "NOT_FOUND"


def test_banners_visibility_window_and_order(client, db):
    now = utcnow()
    db.add_all(
        [
            Banner(title="生效-后", image_url="/uploads/b1.png", sort_order=20, is_active=True),
            Banner(title="生效-前", image_url="/uploads/b2.png", sort_order=10, is_active=True, start_at=now - timedelta(days=1), end_at=now + timedelta(days=1)),
            Banner(title="停用", image_url="/uploads/b3.png", sort_order=0, is_active=False),
            Banner(title="尚未开始", image_url="/uploads/b4.png", sort_order=0, is_active=True, start_at=now + timedelta(hours=1)),
            Banner(title="已过期", image_url="/uploads/b5.png", sort_order=0, is_active=True, end_at=now - timedelta(hours=1)),
        ]
    )
    db.commit()

    resp = client.get("/api/v1/banners")
    assert resp.status_code == 200
    assert [b["title"] for b in resp.json()] == ["生效-前", "生效-后"]

    home = client.get("/api/v1/home").json()
    assert [b["title"] for b in home["banners"]] == ["生效-前", "生效-后"]


def test_empty_catalog_degrades_gracefully(client):
    home = client.get("/api/v1/home")
    assert home.status_code == 200
    body = home.json()
    assert body["categories"] == [] and body["ips"] == []
    assert body["featured_products"] == [] and body["presale_products"] == []
    assert body["settings"]["site_name"] == "次元小铺"

    listing = client.get("/api/v1/products").json()
    assert listing == {"items": [], "total": 0, "page": 1, "page_size": 20}
    assert client.get("/api/v1/categories").json() == []
    assert client.get("/api/v1/ips").json() == []
    assert client.get("/api/v1/tags").json() == []
    assert client.get("/api/v1/banners").json() == []
