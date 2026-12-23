from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.core.timeutil import utcnow
from app.db.session import SessionLocal
from app.models.admin import AdminUser
from app.models.catalog import Sku
from app.models.trade import Order, OrderItem
from app.models.user import User

SHIP_DATE = (utcnow().date() + timedelta(days=30)).isoformat()
PRESALE_END_AT = (utcnow() + timedelta(days=10)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
ADMIN_PASSWORD = "Admin@123456"
OPERATOR_PASSWORD = "Operator@123456"
USER_PASSWORD = "User@123456"


def create_admin(
    db: Session,
    username: str = "admin",
    password: str = ADMIN_PASSWORD,
    role: str = "super_admin",
    display_name: str = "管理员",
    status: str = "active",
) -> AdminUser:
    admin = AdminUser(
        username=username,
        password_hash=hash_password(password),
        display_name=display_name,
        role=role,
        status=status,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return admin


def login_admin(client, username: str = "admin", password: str = ADMIN_PASSWORD) -> dict[str, str]:
    resp = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def login_user(client, email: str, password: str = USER_PASSWORD) -> dict[str, str]:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def register_user(client, email: str = "buyer@example.com", password: str = USER_PASSWORD, nickname: str | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {"email": email, "password": password}
    if nickname is not None:
        payload["nickname"] = nickname
    resp = client.post("/api/v1/auth/register", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


def setup_buyer(client, email: str = "buyer@example.com", password: str = USER_PASSWORD) -> dict[str, str]:
    """注册并登录一个买家，返回带令牌的请求头。"""
    register_user(client, email=email, password=password)
    return login_user(client, email, password)


ADDRESS_PAYLOAD: dict[str, Any] = {
    "receiver_name": "星野",
    "phone": "13800001234",
    "province": "上海市",
    "city": "上海市",
    "district": "徐汇区",
    "detail": "某某路 1 号 101 室",
}


def make_address(client, headers: dict[str, str], **overrides: Any) -> dict[str, Any]:
    payload = {**ADDRESS_PAYLOAD, **overrides}
    resp = client.post("/api/v1/addresses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def set_order_fields(db: Session, order_no: str, **fields: Any) -> Order:
    """直接改库模拟运营发货 / 退款审核等后续状态。"""
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order is not None, order_no
    for key, value in fields.items():
        setattr(order, key, value)
    db.commit()
    return order


def sku_stock(db: Session, sku_id: int) -> int:
    db.expire_all()
    return int(db.scalar(select(Sku.stock).where(Sku.id == sku_id)))


def sku_ids_of(db: Session, product_id: int) -> list[int]:
    """按 SKU 创建顺序返回某商品的全部 SKU id。"""
    db.expire_all()
    return [int(x) for x in db.scalars(select(Sku.id).where(Sku.product_id == product_id).order_by(Sku.id)).all()]


def product_sales(db: Session, product_id: int) -> int:
    from app.models.catalog import Product

    db.expire_all()
    return int(db.scalar(select(Product.sales_count).where(Product.id == product_id)))


def product_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "title": "测试商品",
        "subtitle": "测试副标题",
        "product_type": "doujin",
        "sale_mode": "in_stock",
        "category_id": 1,
        "images": [{"url": "/uploads/test/cover.png"}],
        "description": "## 描述\n测试",
        "purchase_notice": "购买须知",
        "specs": [],
        "skus": [{"price": 3500, "stock": 10}],
    }
    payload.update(overrides)
    return payload


def setup_taxonomy(client, headers: dict[str, str]) -> dict[str, int]:
    """通过后台接口创建分类 / IP / 角色 / 标签，返回名称到 ID 的映射。"""

    def cat(name: str) -> int:
        r = client.post("/api/v1/admin/categories", json={"name": name}, headers=headers)
        assert r.status_code == 201, r.text
        return r.json()["id"]

    def ip(name: str) -> int:
        r = client.post("/api/v1/admin/ips", json={"name": name}, headers=headers)
        assert r.status_code == 201, r.text
        return r.json()["id"]

    def ch(ip_id: int, name: str) -> int:
        r = client.post("/api/v1/admin/characters", json={"ip_id": ip_id, "name": name}, headers=headers)
        assert r.status_code == 201, r.text
        return r.json()["id"]

    def tag(name: str) -> int:
        r = client.post("/api/v1/admin/tags", json={"name": name}, headers=headers)
        assert r.status_code == 201, r.text
        return r.json()["id"]

    acrylic = cat("亚克力制品")
    stand = cat("立牌")
    charm = cat("挂件")
    badge = cat("徽章 / 吧唧")
    round_badge = cat("圆形吧唧")
    ip_star = ip("星海旅人")
    ip_moon = ip("月下茶会")
    xingye = ch(ip_star, "星野")
    lin = ch(ip_star, "凛")
    qianxia = ch(ip_moon, "千夏")
    return {
        "top_acrylic": acrylic,
        "stand": stand,
        "charm": charm,
        "top_badge": badge,
        "round_badge": round_badge,
        "ip_star": ip_star,
        "ip_moon": ip_moon,
        "star_xingye": xingye,
        "star_lin": lin,
        "moon_qianxia": qianxia,
        "tag_limited": tag("限定"),
        "tag_new": tag("新品"),
    }


def create_product(client, headers: dict[str, str], **overrides: Any) -> dict[str, Any]:
    r = client.post("/api/v1/admin/products", json=product_payload(**overrides), headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def build_catalog(client, headers: dict[str, str]) -> dict[str, Any]:
    """建立用于前台目录测试的数据集：3 个在售商品 + 1 草稿 + 1 已下架。"""
    t = setup_taxonomy(client, headers)

    p1 = create_product(
        client,
        headers,
        title="星海旅人 星野 亚克力立牌",
        subtitle="星屑社 二创周边",
        product_type="doujin",
        sale_mode="presale",
        category_id=t["stand"],
        ip_id=t["ip_star"],
        character_id=t["star_xingye"],
        studio_name="星屑社",
        images=[{"url": "/uploads/test/p1_1.png"}, {"url": "/uploads/test/p1_2.png"}],
        presale_end_at=PRESALE_END_AT,
        estimated_ship_at=SHIP_DATE,
        is_featured=True,
        sort_weight=100,
        tag_ids=[t["tag_limited"]],
        specs=[
            {"name": "角色", "values": ["星野", "凛"], "sort_order": 0},
            {"name": "款式", "values": ["立牌", "挂件"], "sort_order": 1},
        ],
        skus=[
            {"spec_values": {"角色": "星野", "款式": "立牌"}, "price": 4500, "original_price": 5200, "stock": 50},
            {"spec_values": {"角色": "星野", "款式": "挂件"}, "price": 3200, "stock": 60},
            {"spec_values": {"角色": "凛", "款式": "立牌"}, "price": 4500, "original_price": 5200, "stock": 40},
            {"spec_values": {"角色": "凛", "款式": "挂件"}, "price": 3200, "stock": 30},
        ],
        status="on_sale",
    )
    p2 = create_product(
        client,
        headers,
        title="月下茶会 千夏 圆形吧唧",
        subtitle="现货徽章",
        product_type="official",
        sale_mode="in_stock",
        category_id=t["round_badge"],
        ip_id=t["ip_moon"],
        character_id=t["moon_qianxia"],
        studio_name="月下茶会官方",
        images=[{"url": "/uploads/test/p2_1.png"}],
        sort_weight=50,
        tag_ids=[t["tag_new"]],
        skus=[{"price": 1800, "stock": 10}],
        status="on_sale",
    )
    p3 = create_product(
        client,
        headers,
        title="星海旅人 凛 亚克力挂件",
        subtitle="场贩余量",
        product_type="doujin",
        sale_mode="in_stock",
        category_id=t["charm"],
        ip_id=t["ip_star"],
        character_id=t["star_lin"],
        studio_name="星屑社",
        images=[{"url": "/uploads/test/p3_1.png"}],
        sort_weight=20,
        skus=[{"price": 2500, "stock": 0}],
        status="on_sale",
    )
    p4 = create_product(
        client,
        headers,
        title="草稿商品 不应出现",
        category_id=t["stand"],
        images=[{"url": "/uploads/test/p4_1.png"}],
        skus=[{"price": 1000, "stock": 5}],
    )
    p5 = create_product(
        client,
        headers,
        title="已下架商品 不应出现",
        category_id=t["stand"],
        images=[{"url": "/uploads/test/p5_1.png"}],
        skus=[{"price": 1000, "stock": 5}],
        status="on_sale",
    )
    r = client.patch(f"/api/v1/admin/products/{p5['id']}/status", json={"status": "off_sale"}, headers=headers)
    assert r.status_code == 200, r.text

    # 设定销量，便于验证销量排序
    from app.models.catalog import Product

    with SessionLocal() as session:
        for pid, sales in ((p1["id"], 10), (p2["id"], 100), (p3["id"], 50)):
            product = session.get(Product, pid)
            product.sales_count = sales
        session.commit()

    return {
        **t,
        "p1": p1["id"],
        "p2": p2["id"],
        "p3": p3["id"],
        "p4": p4["id"],
        "p5": p5["id"],
        "p1_skus": p1["skus"],
    }


def make_order_item_for_sku(db: Session, email: str, sku_id: int, *, order_no: str = "AC202612230000000001") -> Order:
    """直接在库里造一笔待支付订单并引用指定 SKU，用于验证 SKU / 商品的订单引用保护。"""
    user = db.scalar(select(User).where(User.email == email))
    sku = db.get(Sku, sku_id)
    assert user is not None and sku is not None
    now = utcnow()
    order = Order(
        order_no=order_no,
        user_id=user.id,
        status="pending_payment",
        goods_amount=sku.price,
        shipping_fee=0,
        payable_amount=sku.price,
        receiver_name="测试收货人",
        receiver_phone="13800001234",
        receiver_province="上海市",
        receiver_city="上海市",
        receiver_district="徐汇区",
        receiver_detail="某某路 1 号 101 室",
        expire_at=now + timedelta(minutes=15),
    )
    db.add(order)
    db.flush()
    db.add(
        OrderItem(
            order_id=order.id,
            product_id=sku.product_id,
            sku_id=sku.id,
            title="测试商品",
            product_type="doujin",
            sale_mode="in_stock",
            specs_text=sku.specs_text,
            spec_values=sku.spec_values,
            unit_price=sku.price,
            quantity=1,
            subtotal=sku.price,
            stock_deducted=False,
        )
    )
    db.commit()
    db.refresh(order)
    return order
