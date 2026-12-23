"""阶段二起的测试辅助函数（不含任何业务断言）。"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import UserRole, UserStatus
from app.models.user import User

ADMIN_PASSWORD = "Admin@123456"
OPERATOR_PASSWORD = "Operator@123456"
BUYER_PASSWORD = "Demo@123456"


def create_buyer(
    db: Session,
    *,
    email: str = "buyer@example.com",
    password: str = BUYER_PASSWORD,
    nickname: str = "小星",
    status: str = UserStatus.ACTIVE.value,
) -> User:
    user = User(
        role=UserRole.USER.value,
        email=email.strip().lower(),
        nickname=nickname,
        password_hash=hash_password(password),
        status=status,
        token_version=0,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def create_admin(
    db: Session,
    *,
    username: str = "admin",
    password: str = ADMIN_PASSWORD,
    display_name: str = "店主",
    role: str = UserRole.SUPER_ADMIN.value,
    status: str = UserStatus.ACTIVE.value,
) -> User:
    admin = User(
        role=role,
        username=username,
        nickname=display_name,
        password_hash=hash_password(password),
        status=status,
        token_version=0,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return admin


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def fresh_user(db: Session, user_id: int) -> User:
    """读取由 API 请求在另一会话中写入的用户行（先过期本会话 identity map）。"""
    db.expire_all()
    return db.get(User, user_id)


def login_buyer(client, email: str = "buyer@example.com", password: str = BUYER_PASSWORD) -> dict:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def login_admin(client, username: str = "admin", password: str = ADMIN_PASSWORD) -> dict:
    resp = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def admin_headers(client, username: str = "admin", password: str = ADMIN_PASSWORD) -> dict[str, str]:
    return bearer(login_admin(client, username, password)["access_token"])


def buyer_headers(
    client, email: str = "buyer@example.com", password: str = BUYER_PASSWORD
) -> dict[str, str]:
    return bearer(login_buyer(client, email, password)["access_token"])


def create_category(
    db: Session,
    name: str,
    *,
    parent_id: int | None = None,
    sort_order: int = 0,
    is_active: bool = True,
):
    from app.models.catalog import Category

    row = Category(name=name, parent_id=parent_id, sort_order=sort_order, is_active=is_active)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def create_product(
    db: Session,
    category_id: int,
    *,
    title: str = "测试周边",
    status: str = "on_sale",
    sale_mode: str = "in_stock",
    price: int = 3500,
    stock: int = 20,
    presale_end_at=None,
    estimated_ship_at=None,
    published_at=None,
    sales_count: int = 0,
    circle_name: str | None = None,
    detail_html: str = "<p>商品详情</p>",
    cover_url: str = "/uploads/seed/test.png",
):
    """直接落库构造商品（含 1 张图、1 个启用 SKU 与汇总字段），供前台/收藏/审计测试复用。"""
    from datetime import timedelta

    from app.core.timeutil import utcnow
    from app.models.catalog import Product, ProductImage, ProductSku
    from app.services.product_service import recalc_product_summary

    now = utcnow()
    product = Product(
        category_id=category_id,
        title=title,
        subtitle="副标题",
        circle_name=circle_name,
        product_type="doujin",
        sale_mode=sale_mode,
        status=status,
        cover_url=cover_url,
        detail_html=detail_html,
        purchase_notice="购买须知",
        presale_end_at=presale_end_at,
        estimated_ship_at=estimated_ship_at,
        sales_count=sales_count,
        published_at=published_at if published_at is not None else (now if status == "on_sale" else None),
    )
    db.add(product)
    db.flush()
    db.add(ProductImage(product_id=product.id, url=cover_url, sort_order=0))
    db.add(
        ProductSku(
            product_id=product.id,
            specs_text="",
            spec_values_json={},
            price=price,
            original_price=price + 500,
            stock=stock,
            unlimited_stock=False,
            is_active=True,
        )
    )
    db.flush()
    recalc_product_summary(db, product.id, touch_updated_at=bool(presale_end_at is None))
    db.commit()
    db.refresh(product)
    if presale_end_at is None and status == "on_sale":
        assert product.published_at is not None
    return product


def product_payload(category_id: int, **overrides) -> dict:
    """A23 / A25 合法请求体模板。"""
    from datetime import datetime, timedelta, timezone

    payload = {
        "title": "星海旅人 画集《星轨》",
        "subtitle": "同人社团星屑社 二创周边",
        "studio_name": "星屑社",
        "product_type": "doujin",
        "sale_mode": "in_stock",
        "category_id": category_id,
        "images": [{"url": "/uploads/seed/p01_1.png", "sort_order": 0}],
        "description": "## 材质\n- 亚克力\n\n精美周边",
        "purchase_notice": "拆封后不支持无理由退换",
        "presale_end_at": None,
        "estimated_ship_at": None,
        "sort_weight": 100,
        "is_featured": False,
        "specs": [
            {"name": "款式", "values": ["A 款", "B 款"], "sort_order": 0},
        ],
        "skus": [
            {
                "spec_values": {"款式": "A 款"},
                "price": 3500,
                "original_price": 4500,
                "stock": 30,
                "unlimited_stock": False,
                "is_active": True,
                "sort_order": 0,
            },
            {
                "spec_values": {"款式": "B 款"},
                "price": 3800,
                "original_price": None,
                "stock": 10,
                "unlimited_stock": False,
                "is_active": True,
                "sort_order": 1,
            },
        ],
    }
    payload.update(overrides)
    return payload


def future_presale_dates(days: int = 20):
    from datetime import datetime, timedelta, timezone

    cutoff = (datetime.now(timezone.utc) + timedelta(days=days)).replace(microsecond=0)
    return cutoff.isoformat().replace("+00:00", "Z"), (cutoff + timedelta(days=10)).date().isoformat()
