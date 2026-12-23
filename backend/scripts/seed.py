"""可重复执行的演示种子脚本：在 backend 目录下运行 `python scripts/seed.py`。

面向数据库 v3.0（17 表）：**幂等补齐**，缺什么补什么，已存在的数据不覆盖、不重复插入；
连续执行两次结果一致。写入内容全部为虚构示例与程序生成的占位图，仅用于课程设计演示：

- 站点设置 10 个约定键（取值来自 app.core.defaults.DEFAULT_SETTINGS，与 seed_minimal.sql 逐字一致）
- 账号 3 个（bcrypt 哈希）：超管 admin、运营 operator、演示买家 demo@example.com（口令见文末输出）
- 分类 12 个：5 个一级 + 7 个二级（level 为生成列，脚本不写该列）；商品只挂叶子分类
- 商品 12 个（覆盖现货 / 预售、多规格、不限库存、低库存、售罄样例），含图集 24、规格 8、SKU 22
- 首页轮播 3 条（主题 A/B/C，站内跳转：商品 / 分类 / 预售专区）
- 公告 1 条（「次元小铺上线公告」）
- uploads/seed 下每商品 2 张占位图（共 24 张，已存在则跳过）

适用于空库（`schema_sqlite.sql` 或 `alembic upgrade head` 之后）与 `migrate_v2_to_v3.py`
迁移后的库：迁移库已有的分类 / 商品 / 轮播 / 设置会被识别并跳过，只补缺失项。
"""
from __future__ import annotations

import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from PIL import Image, ImageDraw, ImageFont  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.defaults import DEFAULT_SETTINGS  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.core.timeutil import utcnow  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models.catalog import Category, Product, ProductImage, ProductSku, ProductSpec  # noqa: E402
from app.models.content import Announcement, Banner, SiteSetting  # noqa: E402
from app.models.enums import ProductStatus, SaleMode  # noqa: E402
from app.models.user import User  # noqa: E402

CST = timezone(timedelta(hours=8))  # 截单时间按 Asia/Shanghai 口径计算自然日

# ---------------------------------------------------------------------------
# 演示账号（与 PRD / 技术文档 / UI-UX 规范一致；密码仅用于演示，bcrypt 落库）
# ---------------------------------------------------------------------------
DEMO_ACCOUNTS = [
    # role, email, username, password, nickname
    ("super_admin", None, "admin", "Admin@123456", "店主"),
    ("operator", None, "operator", "Operator@123456", "小运营"),
    ("user", "demo@example.com", None, "Demo@123456", "小星"),
]

# ---------------------------------------------------------------------------
# 分类：5 个一级 + 7 个二级（与 docs/sql/seed_minimal.sql 的 id / sort_order 一致）
# ---------------------------------------------------------------------------
CATEGORY_ROOTS = [
    ("同人本", 1),
    ("徽章挂件", 2),
    ("色纸立牌", 3),
    ("毛绒玩偶", 4),
    ("其他周边", 5),
]

CATEGORY_CHILDREN = [
    # name, parent_name, sort_order
    ("同人志", "同人本", 1),
    ("画集", "同人本", 2),
    ("设定集", "同人本", 3),
    ("吧唧", "徽章挂件", 1),
    ("亚克力挂件", "徽章挂件", 2),
    ("色纸", "色纸立牌", 1),
    ("亚克力立牌", "色纸立牌", 2),
]

PALETTES = [
    ((255, 228, 236), (255, 143, 177), (255, 255, 255)),
    ((226, 236, 255), (124, 156, 255), (255, 255, 255)),
    ((232, 228, 255), (156, 132, 255), (255, 255, 255)),
    ((222, 246, 240), (92, 196, 176), (255, 255, 255)),
    ((255, 240, 220), (247, 178, 103), (255, 255, 255)),
    ((240, 232, 224), (176, 140, 112), (255, 255, 255)),
]

# ---------------------------------------------------------------------------
# 商品（category 一律为叶子分类：有子级的示例挂二级，无子级的一级本身即叶子）
# skus: (spec_values, price, original_price, stock, unlimited_stock)，单位分
# ---------------------------------------------------------------------------
PRODUCTS = [
    {
        "key": "p01", "title": "「星海旅人」同人画集《星轨》",
        "subtitle": "星屑社 104P 全彩插画集 · 预售",
        "product_type": "doujin", "sale_mode": "presale", "category": "画集", "circle": "星屑社",
        "presale_days": 21, "ship_after": 25,
        "is_featured": True, "sort_weight": 100,
        "specs": [("版本", ["特典版", "普通版"])],
        "skus": [
            ({"版本": "特典版"}, 8800, 9800, 30, False),
            ({"版本": "普通版"}, 5800, None, 80, False),
        ],
        "description": (
            "A4 精装，104 页全彩，收录 60 余幅《星海旅人》主题插画与设定稿。"
            "特典版额外附赠亚克力书签 ×2。\n\n"
            "## 工期\n预售截单后开始排产，预计 {ship_date} 按付款顺序发货。"
        ),
        "notice": "预售商品，截单时间 {cutoff}，预计 {ship_date} 发货；截单后不再接受下单，流团全额退款。",
        "palette": 5,
    },
    {
        "key": "p02", "title": "「月下茶会」设定集《茶会手帖》",
        "subtitle": "月见工房 · A5 全彩 72P 设定集 · 现货",
        "product_type": "doujin", "sale_mode": "in_stock", "category": "设定集", "circle": "月见工房",
        "is_featured": False, "sort_weight": 70,
        "specs": [],
        "skus": [({}, 4200, 4900, 90, False)],
        "description": "A5 横开本，72 页全彩，收录角色日常插画、茶会场景与设定手稿。",
        "notice": "现货商品，付款后 48 小时内发货。书籍类商品拆封后不支持无理由退换。",
        "palette": 3,
    },
    {
        "key": "p03", "title": "「星海旅人」全员 圆形吧唧",
        "subtitle": "58mm 亮面徽章 · 现货发售",
        "product_type": "doujin", "sale_mode": "in_stock", "category": "吧唧", "circle": "星屑社",
        "is_featured": True, "sort_weight": 90,
        "specs": [("款式", ["星野", "凛", "星海旅人全员"])],
        "skus": [
            ({"款式": "星野"}, 1800, None, 120, False),
            ({"款式": "凛"}, 1800, None, 80, False),
            ({"款式": "星海旅人全员"}, 1800, None, 200, False),
        ],
        "description": "58mm 马口铁徽章，亮面覆膜，背面别针。适合痛包与日常佩戴。",
        "notice": "现货商品，付款后 48 小时内发货。徽章表面轻微划痕不属质量问题。",
        "palette": 1,
    },
    {
        "key": "p04", "title": "「月下茶会」方形徽章",
        "subtitle": "月见工房 · 65mm 方吧唧 · 现货",
        "product_type": "doujin", "sale_mode": "in_stock", "category": "吧唧", "circle": "月见工房",
        "is_featured": False, "sort_weight": 55,
        "specs": [("款式", ["千夏", "柚"])],
        "skus": [
            ({"款式": "千夏"}, 1500, None, 45, False),
            ({"款式": "柚"}, 1500, None, 55, False),
        ],
        "description": "65mm 方形徽章，哑光覆膜，背面安全别针。",
        "notice": "现货商品，付款后 48 小时内发货。",
        "palette": 0,
    },
    {
        "key": "p05", "title": "「星海旅人」星野 / 凛 亚克力挂件",
        "subtitle": "星屑社 · 双面印刷 · 预售",
        "product_type": "doujin", "sale_mode": "presale", "category": "亚克力挂件", "circle": "星屑社",
        "presale_days": 14, "ship_after": 30,
        "is_featured": False, "sort_weight": 85,
        "specs": [("角色", ["星野", "凛"])],
        "skus": [
            ({"角色": "星野"}, 2500, None, 60, False),
            ({"角色": "凛"}, 2500, None, 50, False),
        ],
        "description": "5mm 透明亚克力挂件，双面 UV 印刷，附银色挂链，约 7cm。",
        "notice": "预售商品，截单时间 {cutoff}，预计 {ship_date} 发货；截单后不再接受下单。",
        "palette": 2,
    },
    {
        "key": "p06", "title": "「星海旅人」星野 / 凛 亚克力立牌",
        "subtitle": "星屑社 二创周边 · 双面印刷 · 预售",
        "product_type": "doujin", "sale_mode": "presale", "category": "亚克力立牌", "circle": "星屑社",
        "presale_days": 30, "ship_after": 45,
        "is_featured": True, "sort_weight": 95,
        "specs": [("角色", ["星野", "凛"]), ("款式", ["标准版", "豪华版"])],
        "skus": [
            ({"角色": "星野", "款式": "标准版"}, 4500, 5200, 60, False),
            ({"角色": "星野", "款式": "豪华版"}, 6500, 7200, 40, False),
            ({"角色": "凛", "款式": "标准版"}, 4500, 5200, 55, False),
            ({"角色": "凛", "款式": "豪华版"}, 6500, 7200, 35, False),
        ],
        "description": (
            "## 商品说明\n- 材质：5mm 透明亚克力，双面 UV 印刷\n"
            "- 尺寸：标准版约 15cm，豪华版约 20cm 并附赠同柄色纸\n"
            "- 同人社团二创制品，虚构演示商品；图片为程序生成的占位图\n\n"
            "## 工期\n预售截单后开始排产，预计 {ship_date} 按付款顺序发货。"
        ),
        "notice": "预售商品，截单时间 {cutoff}，预计 {ship_date} 发货；流团全额退款。拆封后不支持无理由退换。",
        "palette": 0,
    },
    {
        "key": "p07", "title": "「月下茶会」千夏 / 柚 流沙亚克力立牌",
        "subtitle": "月见工房 · 流沙手工灌制 · 再贩预售",
        "product_type": "doujin", "sale_mode": "presale", "category": "亚克力立牌", "circle": "月见工房",
        "presale_days": 10, "ship_after": 40,
        "is_featured": False, "sort_weight": 80,
        "specs": [("角色", ["千夏", "柚"])],
        "skus": [
            ({"角色": "千夏"}, 6800, 7500, 0, True),
            ({"角色": "柚"}, 6800, 7500, 0, True),
        ],
        "description": "亚克力内部封入流沙与亮片，晃动时呈现流动效果。\n\n- 尺寸：约 16cm × 9cm\n- 请避免高温与剧烈磕碰",
        "notice": "预售商品，截单时间 {cutoff}，预计 {ship_date} 发货。流沙款为手工灌制，个别气泡不属瑕疵。",
        "palette": 2,
    },
    {
        "key": "p08", "title": "「星海旅人」星野 色纸套组",
        "subtitle": "星屑社 · 含烫金签名款 · 现货",
        "product_type": "doujin", "sale_mode": "in_stock", "category": "色纸", "circle": "星屑社",
        "is_featured": False, "sort_weight": 60,
        "specs": [],
        "skus": [({}, 2800, None, 3, False)],
        "description": "套装含 2 张色纸（约 24cm × 27cm），其中 1 张为烫金签名款。",
        "notice": "现货商品，付款后 48 小时内发货。色纸请避免弯折。",
        "palette": 4,
    },
    {
        "key": "p09", "title": "「月下茶会」柚 毛绒挂件",
        "subtitle": "月见工房 · 12cm 水晶超柔面料 · 现货",
        "product_type": "official", "sale_mode": "in_stock", "category": "毛绒玩偶", "circle": "月见工房",
        "is_featured": False, "sort_weight": 65,
        "specs": [],
        "skus": [({}, 7900, 8900, 25, False)],
        "description": "高约 12cm，水晶超柔面料，附赠挂链。原创企划虚构角色周边。",
        "notice": "现货商品，付款后 48 小时内发货；毛绒制品拆封后不支持无理由退换。",
        "palette": 3,
    },
    {
        "key": "p10", "title": "「星海旅人」星野 毛绒玩偶（场贩余量）",
        "subtitle": "场贩余量 · 已售罄展示样例",
        "product_type": "official", "sale_mode": "in_stock", "category": "毛绒玩偶", "circle": "星屑社",
        "is_featured": False, "sort_weight": 45,
        "specs": [],
        "skus": [({}, 8900, None, 0, False)],
        "description": "场贩余量，高约 20cm。已售罄，仅作展示样例。",
        "notice": "已售罄，补货时间待定。",
        "palette": 1,
    },
    {
        "key": "p11", "title": "「星海旅人」文件夹两件套",
        "subtitle": "星屑社 · A4 磨砂 PP · 现货",
        "product_type": "official", "sale_mode": "in_stock", "category": "其他周边", "circle": "星屑社",
        "is_featured": False, "sort_weight": 40,
        "specs": [],
        "skus": [({}, 1200, None, 200, False)],
        "description": "A4 磨砂 PP 文件夹 2 枚入，双面印刷。",
        "notice": "现货商品，付款后 48 小时内发货。",
        "palette": 2,
    },
    {
        "key": "p12", "title": "「月下茶会」贴纸包",
        "subtitle": "月见工房 · 两款可选 · 预售",
        "product_type": "doujin", "sale_mode": "presale", "category": "其他周边", "circle": "月见工房",
        "presale_days": 18, "ship_after": 25,
        "is_featured": False, "sort_weight": 50,
        "specs": [("款式", ["茶会 A 款", "茶会 B 款"])],
        "skus": [
            ({"款式": "茶会 A 款"}, 900, None, 0, True),
            ({"款式": "茶会 B 款"}, 900, None, 0, True),
        ],
        "description": "每包 6 枚防水合成纸贴纸，约 5–8cm。",
        "notice": "预售商品，截单时间 {cutoff}，预计 {ship_date} 发货。",
        "palette": 4,
    },
]

# 首页轮播 3 条：与 docs/sql/seed_minimal.sql 同标题 / 文案 / 主题；link_url 在写入时按实际 id 解析
BANNERS = [
    {
        "title": "「星海旅人」新刊画集开启预售",
        "eyebrow": "NEW RELEASE · 新刊预售",
        "sub_copy": "全彩插画集 · 截单前可下单 · 预计 2 月发货",
        "theme": "A", "link_type": "product", "product_key": "p01", "sort_order": 1,
    },
    {
        "title": "冬日周边企划 · 现货热卖中",
        "eyebrow": "IN STOCK · 现货专区",
        "sub_copy": "徽章、色纸、毛绒玩偶，满 ¥99 包邮",
        "theme": "B", "link_type": "category", "category_name": "徽章挂件", "sort_order": 2,
    },
    {
        "title": "预售专区上线，截单发货一目了然",
        "eyebrow": "PRESALE · 预售专区",
        "sub_copy": "全款预售 · 截单前可下单 · 发货时间提前公示",
        "theme": "C", "link_type": "presale", "link_url": "/presale", "sort_order": 3,
    },
]

ANNOUNCEMENTS = [
    {
        "title": "次元小铺上线公告",
        "content": "本站为课程设计演示站点，商品、社团与图片均为虚构示例，支付为模拟支付，不产生真实资金流转。",
        "is_pinned": True,
        "published_at": datetime(2026, 12, 20, 0, 0, 0, tzinfo=timezone.utc),
    },
]


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover - 旧版 Pillow
        return ImageFont.load_default()


def make_placeholder(path: Path, title: str, subtitle: str, palette_index: int, variant: int) -> None:
    """生成 800×800 占位图（已存在则跳过）。"""
    if path.exists():
        return
    bg, accent, white = PALETTES[palette_index % len(PALETTES)]
    image = Image.new("RGB", (800, 800), bg)
    draw = ImageDraw.Draw(image)
    draw.ellipse((420, -120, 860, 320), fill=white)
    draw.ellipse((500, 40, 760, 300), fill=accent)
    if variant % 2 == 0:
        draw.rounded_rectangle((80, 120, 360, 520), radius=36, fill=white, outline=accent, width=10)
        draw.ellipse((140, 190, 300, 350), fill=accent)
    else:
        draw.rounded_rectangle((120, 160, 380, 460), radius=60, fill=white, outline=accent, width=10)
        draw.polygon([(160, 430), (250, 300), (340, 430)], fill=accent)
    draw.text((70, 590), title, font=_font(58), fill=(40, 36, 52))
    draw.text((72, 690), subtitle, font=_font(26), fill=(90, 84, 104))
    draw.text((72, 740), "SAMPLE PLACEHOLDER", font=_font(20), fill=(140, 132, 152))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", optimize=True)


def _text_to_html(text: str) -> str:
    """把种子里的轻量 Markdown（## 标题、- 列表、空行分段）转成商品详情的简单 HTML。"""
    parts: list[str] = []
    in_list = False
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("- "):
            if not in_list:
                parts.append("<ul>")
                in_list = True
            parts.append(f"<li>{line[2:]}</li>")
            continue
        if in_list:
            parts.append("</ul>")
            in_list = False
        if not line:
            continue
        if line.startswith("## "):
            parts.append(f"<h3>{line[3:]}</h3>")
        else:
            parts.append(f"<p>{line}</p>")
    if in_list:
        parts.append("</ul>")
    return "\n".join(parts)


def _presale_schedule(now: datetime, presale_days: int, ship_after: int) -> tuple[datetime, date, str]:
    """按种子执行时刻计算截单时间、预计发货日期与展示文案（发货日不早于截单日的次日）。"""
    cutoff = (now.astimezone(CST) + timedelta(days=presale_days)).replace(second=0, microsecond=0)
    ship_at = (cutoff + timedelta(days=ship_after)).date()
    return cutoff, ship_at, cutoff.strftime("%Y-%m-%d %H:%M")


# ---------------------------------------------------------------------------
# 各实体的幂等补齐
# ---------------------------------------------------------------------------
def ensure_settings(db: Session) -> int:
    created = 0
    now = utcnow()
    for key, value in DEFAULT_SETTINGS.items():
        if db.get(SiteSetting, key) is None:
            db.add(SiteSetting(key=key, value_json=value, updated_at=now))
            created += 1
    db.flush()
    return created


def ensure_users(db: Session) -> int:
    created = 0
    for role, email, username, password, nickname in DEMO_ACCOUNTS:
        existing = None
        if email is not None:
            existing = db.scalar(select(User).where(User.email == email))
        if existing is None and username is not None:
            existing = db.scalar(select(User).where(User.username == username))
        if existing is not None:
            continue
        db.add(
            User(
                role=role,
                email=email,
                username=username,
                password_hash=hash_password(password),
                nickname=nickname,
                status="active",
            )
        )
        created += 1
    db.flush()
    return created


def ensure_categories(db: Session) -> tuple[int, dict[str, Category]]:
    """确保 12 个分类存在，返回 (新建数, 名称 → 分类对象)。不写 level（生成列）。"""
    created = 0
    by_name: dict[str, Category] = {}

    for name, sort_order in CATEGORY_ROOTS:
        cat = db.scalar(select(Category).where(Category.parent_id.is_(None), Category.name == name))
        if cat is None:
            cat = Category(parent_id=None, name=name, sort_order=sort_order, is_active=True)
            db.add(cat)
            created += 1
        else:
            cat.sort_order = sort_order
        db.flush()
        by_name[name] = cat

    for name, parent_name, sort_order in CATEGORY_CHILDREN:
        parent = by_name[parent_name]
        cat = db.scalar(select(Category).where(Category.parent_id == parent.id, Category.name == name))
        if cat is None:
            cat = Category(parent_id=parent.id, name=name, sort_order=sort_order, is_active=True)
            db.add(cat)
            created += 1
        db.flush()
        by_name[name] = cat

    return created, by_name


def ensure_products(
    db: Session, upload_root: Path, categories: dict[str, Category], now: datetime
) -> tuple[int, dict[str, int]]:
    """按标题判重补齐 12 个演示商品，返回 (新建数, key → 商品 id)。"""
    created = 0
    product_ids: dict[str, int] = {}
    seed_dir = upload_root / "seed"

    for index, item in enumerate(PRODUCTS, start=1):
        existing = db.scalar(select(Product).where(Product.title == item["title"]))
        if existing is not None:
            product_ids[item["key"]] = existing.id
            continue

        is_presale = item["sale_mode"] == SaleMode.PRESALE.value
        fmt = {"cutoff": "", "ship_date": ""}
        cutoff_at: datetime | None = None
        ship_at: date | None = None
        if is_presale:
            cutoff_at, ship_at, cutoff_text = _presale_schedule(now, item["presale_days"], item["ship_after"])
            fmt = {"cutoff": cutoff_text, "ship_date": ship_at.isoformat()}

        image_urls: list[str] = []
        for variant in range(2):
            file_name = f"{item['key']}_{variant + 1}.png"
            make_placeholder(
                seed_dir / file_name,
                item["key"].upper(),
                f"{'PRESALE' if is_presale else 'IN STOCK'} · "
                f"{'DOUJIN' if item['product_type'] == 'doujin' else 'ORIGINAL'}",
                item["palette"],
                variant,
            )
            image_urls.append(f"/uploads/seed/{file_name}")

        specs = item["specs"]
        spec_objs = [
            ProductSpec(name=name, values_json=list(values), sort_order=i)
            for i, (name, values) in enumerate(specs)
        ]
        skus: list[ProductSku] = []
        for s_idx, (spec_values, price, original_price, stock, unlimited) in enumerate(item["skus"]):
            specs_text = " / ".join(spec_values[name] for name, _ in specs) if specs else ""
            skus.append(
                ProductSku(
                    spec_values_json=dict(spec_values),
                    specs_text=specs_text,
                    price=price,
                    original_price=original_price,
                    stock=stock,
                    unlimited_stock=unlimited,
                    image_url=None,
                    is_active=True,
                    sort_order=s_idx,
                )
            )

        active_prices = [s.price for s in skus if s.is_active]
        product = Product(
            title=item["title"],
            subtitle=item["subtitle"],
            product_type=item["product_type"],
            sale_mode=item["sale_mode"],
            status=ProductStatus.ON_SALE.value,
            category_id=categories[item["category"]].id,
            circle_name=item["circle"],
            cover_url=image_urls[0],
            detail_html=_text_to_html(item["description"].format(**fmt)),
            purchase_notice=item["notice"].format(**fmt),
            price_min=min(active_prices),
            price_max=max(active_prices),
            stock_total=sum(s.stock for s in skus if s.is_active and not s.unlimited_stock),
            has_unlimited_stock=any(s.unlimited_stock for s in skus if s.is_active),
            presale_end_at=cutoff_at,
            estimated_ship_at=ship_at,
            sort_weight=item["sort_weight"],
            is_featured=item["is_featured"],
            sales_count=max(0, 36 - index * 2),
            view_count=max(0, 120 - index * 3),
            published_at=now - timedelta(days=index * 2),
            images=[ProductImage(url=url, sort_order=i) for i, url in enumerate(image_urls)],
            specs=spec_objs,
            skus=skus,
        )
        db.add(product)
        db.flush()
        product_ids[item["key"]] = product.id
        created += 1

    return created, product_ids


def ensure_banners(db: Session, product_ids: dict[str, int], categories: dict[str, Category]) -> int:
    """补齐 3 条演示轮播。

    轮播是运营内容，若库里已有任何轮播（例如 v2.0 迁移来的 3 条），整体跳过：
    既避免新旧两套文案并存导致「生效条数 ≤5」超限，也不覆盖运营已维护的内容。
    """
    if db.scalar(select(func.count()).select_from(Banner)):
        return 0
    created = 0
    for item in BANNERS:
        if item["link_type"] == "product":
            link_url = f"/products/{product_ids[item['product_key']]}"
        elif item["link_type"] == "category":
            link_url = f"/products?category={categories[item['category_name']].id}"
        else:
            link_url = item["link_url"]
        db.add(
            Banner(
                title=item["title"],
                eyebrow=item["eyebrow"],
                sub_copy=item["sub_copy"],
                theme=item["theme"],
                link_type=item["link_type"],
                link_url=link_url,
                sort_order=item["sort_order"],
                is_active=True,
            )
        )
        created += 1
    db.flush()
    return created


def ensure_announcements(db: Session) -> int:
    created = 0
    for item in ANNOUNCEMENTS:
        if db.scalar(select(Announcement.id).where(Announcement.title == item["title"])) is not None:
            continue
        db.add(
            Announcement(
                title=item["title"],
                content=item["content"],
                is_pinned=item["is_pinned"],
                is_active=True,
                published_at=item["published_at"],
            )
        )
        created += 1
    db.flush()
    return created


def seed_all(db: Session, upload_root: Path) -> dict[str, int]:
    """幂等补齐演示数据，返回本次新建的行数（第二次运行全部为 0）。"""
    now = utcnow()
    stats: dict[str, int] = {}
    stats["settings"] = ensure_settings(db)
    stats["users"] = ensure_users(db)
    stats["categories"], categories = ensure_categories(db)
    stats["products"], product_ids = ensure_products(db, upload_root, categories, now)
    stats["banners"] = ensure_banners(db, product_ids, categories)
    stats["announcements"] = ensure_announcements(db)
    db.commit()
    return stats


def table_totals(db: Session) -> dict[str, int]:
    """种子相关各表的当前总行数（供命令行输出与核验）。"""
    models = {
        "users": User,
        "categories": Category,
        "products": Product,
        "product_images": ProductImage,
        "product_specs": ProductSpec,
        "product_skus": ProductSku,
        "banners": Banner,
        "announcements": Announcement,
        "site_settings": SiteSetting,
    }
    return {name: int(db.scalar(select(func.count()).select_from(model)) or 0) for name, model in models.items()}


def main() -> None:  # pragma: no cover
    upload_root = settings.upload_path
    with SessionLocal() as db:
        created = seed_all(db, upload_root)
        totals = table_totals(db)
    print("种子数据补齐完成，本次新建：" + ", ".join(f"{k}={v}" for k, v in created.items()))
    print("当前总量：" + ", ".join(f"{k}={v}" for k, v in totals.items()))
    print("后台超管：admin / Admin@123456")
    print("后台运营：operator / Operator@123456")
    print("演示买家：demo@example.com / Demo@123456")
    print("入口：前台 http://localhost:5173 ｜ 后台 http://localhost:5173/admin ｜ 接口文档 /docs")


if __name__ == "__main__":  # pragma: no cover
    main()
