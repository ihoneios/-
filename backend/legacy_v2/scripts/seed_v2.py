"""可重复执行的种子数据脚本：python scripts/seed.py（在 backend 目录下运行）。

v2.0 种子数据（全部为虚构示例与程序生成的占位图，仅用于课程设计演示）：
- 站点设置（含预售说明与免责声明，共 10 项）、管理员、演示买家
- 5 个一级分类（同人本、徽章挂件、色纸立牌、毛绒玩偶、其他周边）
- 12 个虚构商品：每类至少 2 个，覆盖现货 / 预售（含截单时间与预计发货日期）、多规格、不限库存、售罄、低库存样例
- 3 条首页轮播（跳转商品 / 分类 / 预售专区）、3 条公告
- uploads/seed 下的占位图（每商品 2 张 + 每轮播 1 张，共 27 张）

已存在管理员数据时直接跳过（幂等）。
"""
from __future__ import annotations

import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from PIL import Image, ImageDraw, ImageFont  # noqa: E402
from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.core.timeutil import utcnow  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models.admin import AdminUser  # noqa: E402
from app.models.catalog import Character, Category, Ip, Product, ProductImage, ProductSpec, Sku, Tag  # noqa: E402
from app.models.content import Announcement, Banner, SiteSetting  # noqa: E402
from app.models.enums import AdminRole, ProductStatus, ProductType, SaleMode  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.settings_service import DEFAULT_SETTINGS  # noqa: E402

PALETTES = [
    ((255, 228, 236), (255, 143, 177), (255, 255, 255)),
    ((226, 236, 255), (124, 156, 255), (255, 255, 255)),
    ((232, 228, 255), (156, 132, 255), (255, 255, 255)),
    ((222, 246, 240), (92, 196, 176), (255, 255, 255)),
    ((255, 240, 220), (247, 178, 103), (255, 255, 255)),
    ((240, 232, 224), (176, 140, 112), (255, 255, 255)),
]

# v2.0：5 个一级分类平铺
CATEGORIES = ["同人本", "徽章挂件", "色纸立牌", "毛绒玩偶", "其他周边"]

TAG_NAMES = ["限定", "新品", "微瑕", "再贩", "场贩"]

IPS = [
    ("星海旅人", "虚构原创幻想企划：少年少女们驾驶方舟穿越星海的旅程。", ["星野", "凛"]),
    ("月下茶会", "虚构原创日常企划：月夜里举办茶会的少女们的故事。", ["千夏", "柚"]),
]

# 预售商品：截单时间 = 种子执行时刻（Asia/Shanghai 口径）+ presale_days 天（精确到分钟）；
# 预计发货日期 = 截单所在自然日 + ship_after 天（满足「不早于截单日次日」）。
PRODUCTS = [
    {
        "key": "p01", "title": "「星海旅人」同人画集《星轨》",
        "subtitle": "星屑社 104P 全彩插画集 · 预售",
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.PRESALE, "category": "同人本",
        "ip": "星海旅人", "character": None, "studio": "星屑社",
        "presale_days": 21, "ship_after": 25,
        "is_featured": True, "sort_weight": 100, "tags": ["限定"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.IN_STOCK, "category": "同人本",
        "ip": "月下茶会", "character": None, "studio": "月见工房",
        "is_featured": False, "sort_weight": 70, "tags": ["新品"],
        "specs": [],
        "skus": [({}, 4200, 4900, 90, False)],
        "description": "A5 横开本，72 页全彩，收录角色日常插画、茶会场景与设定手稿。",
        "notice": "现货商品，付款后 48 小时内发货。书籍类商品拆封后不支持无理由退换。",
        "palette": 3,
    },
    {
        "key": "p03", "title": "「星海旅人」全员 圆形吧唧",
        "subtitle": "58mm 亮面徽章 · 现货发售",
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.IN_STOCK, "category": "徽章挂件",
        "ip": "星海旅人", "character": "星野", "studio": "星屑社",
        "is_featured": True, "sort_weight": 90, "tags": ["新品"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.IN_STOCK, "category": "徽章挂件",
        "ip": "月下茶会", "character": "千夏", "studio": "月见工房",
        "is_featured": False, "sort_weight": 55, "tags": ["新品"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.PRESALE, "category": "徽章挂件",
        "ip": "星海旅人", "character": "星野", "studio": "星屑社",
        "presale_days": 14, "ship_after": 30,
        "is_featured": False, "sort_weight": 85, "tags": ["限定"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.PRESALE, "category": "色纸立牌",
        "ip": "星海旅人", "character": "星野", "studio": "星屑社",
        "presale_days": 30, "ship_after": 45,
        "is_featured": True, "sort_weight": 95, "tags": ["限定"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.PRESALE, "category": "色纸立牌",
        "ip": "月下茶会", "character": "千夏", "studio": "月见工房",
        "presale_days": 10, "ship_after": 40,
        "is_featured": False, "sort_weight": 80, "tags": ["限定", "再贩"],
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
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.IN_STOCK, "category": "色纸立牌",
        "ip": "星海旅人", "character": "星野", "studio": "星屑社",
        "is_featured": False, "sort_weight": 60, "tags": [],
        "specs": [],
        "skus": [({}, 2800, None, 3, False)],
        "description": "套装含 2 张色纸（约 24cm × 27cm），其中 1 张为烫金签名款。",
        "notice": "现货商品，付款后 48 小时内发货。色纸请避免弯折。",
        "palette": 4,
    },
    {
        "key": "p09", "title": "「月下茶会」柚 毛绒挂件",
        "subtitle": "月见工房 · 12cm 水晶超柔面料 · 现货",
        "product_type": ProductType.OFFICIAL, "sale_mode": SaleMode.IN_STOCK, "category": "毛绒玩偶",
        "ip": "月下茶会", "character": "柚", "studio": "月见工房",
        "is_featured": False, "sort_weight": 65, "tags": ["新品"],
        "specs": [],
        "skus": [({}, 7900, 8900, 25, False)],
        "description": "高约 12cm，水晶超柔面料，附赠挂链。原创企划虚构角色周边。",
        "notice": "现货商品，付款后 48 小时内发货；毛绒制品拆封后不支持无理由退换。",
        "palette": 3,
    },
    {
        "key": "p10", "title": "「星海旅人」星野 毛绒玩偶（场贩余量）",
        "subtitle": "场贩余量 · 已售罄展示样例",
        "product_type": ProductType.OFFICIAL, "sale_mode": SaleMode.IN_STOCK, "category": "毛绒玩偶",
        "ip": "星海旅人", "character": "星野", "studio": "星屑社",
        "is_featured": False, "sort_weight": 45, "tags": ["场贩"],
        "specs": [],
        "skus": [({}, 8900, None, 0, False)],
        "description": "场贩余量，高约 20cm。已售罄，仅作展示样例。",
        "notice": "已售罄，补货时间待定。",
        "palette": 1,
    },
    {
        "key": "p11", "title": "「星海旅人」文件夹两件套",
        "subtitle": "星屑社 · A4 磨砂 PP · 现货",
        "product_type": ProductType.OFFICIAL, "sale_mode": SaleMode.IN_STOCK, "category": "其他周边",
        "ip": "星海旅人", "character": None, "studio": "星屑社",
        "is_featured": False, "sort_weight": 40, "tags": [],
        "specs": [],
        "skus": [({}, 1200, None, 200, False)],
        "description": "A4 磨砂 PP 文件夹 2 枚入，双面印刷。",
        "notice": "现货商品，付款后 48 小时内发货。",
        "palette": 2,
    },
    {
        "key": "p12", "title": "「月下茶会」贴纸包",
        "subtitle": "月见工房 · 两款可选 · 预售",
        "product_type": ProductType.DOUJIN, "sale_mode": SaleMode.PRESALE, "category": "其他周边",
        "ip": "月下茶会", "character": None, "studio": "月见工房",
        "presale_days": 18, "ship_after": 25,
        "is_featured": False, "sort_weight": 50, "tags": [],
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

# 轮播：link 为可调用对象 (product_ids, category_ids) -> 站内地址；覆盖商品 / 分类 / 预售专区三种跳转
BANNERS = [
    ("星海旅人 画集《星轨》开订", lambda pids, cids: f"/products/{pids['p01']}", 1),
    ("色纸立牌 专区上新", lambda pids, cids: f"/products?category_id={cids['色纸立牌']}", 2),
    ("预售专区 截单倒计时", lambda pids, cids: "/presale", 5),
]

ANNOUNCEMENTS = [
    (
        "预售商品截单与发货说明",
        "## 关于预售\n- 预售商品会在商品页标注**截单时间**与**预计发货时间**，截单后不再接受新订单，按付款顺序排产；\n- 预售商品需一次性支付全款，截单后开始排产，工期可能因工厂排期微调，变动会通过公告同步；\n- 未发货订单可在「我的订单」中申请退款，审核通过后原路退回；若项目流团将全额退款。\n\n## 关于演示数据\n本站为课程设计演示站点，商品、社团与图片均为虚构示例与占位图，支付为模拟支付。",
        True,
        3,
    ),
    (
        "《星海旅人》同人画集《星轨》特典版开订",
        "特典版额外附赠亚克力书签 ×2，数量有限，订完即止。\n\n截单时间与预计发货日期以商品页显示为准。",
        False,
        2,
    ),
    (
        "客服工作时间调整",
        "即日起客服工作时间调整为工作日 10:00–18:00，周末及法定节假日不定时回复，敬请谅解。",
        False,
        1,
    ),
]


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover - 旧版 Pillow
        return ImageFont.load_default()


def make_placeholder(path: Path, title: str, subtitle: str, palette_index: int, variant: int) -> None:
    if path.exists():
        return
    bg, accent, white = PALETTES[palette_index % len(PALETTES)]
    image = Image.new("RGB", (800, 800), bg)
    draw = ImageDraw.Draw(image)
    # 做几块简单的几何装饰，避免占位图过于单调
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


def _get_or_create_tag(db: Session, name: str) -> Tag:
    tag = db.scalar(select(Tag).where(Tag.name == name))
    if tag is None:
        tag = Tag(name=name)
        db.add(tag)
        db.flush()
    return tag


def _ensure_categories(db: Session) -> dict[str, Category]:
    """确保 5 个一级分类存在（平铺、parent_id 恒为 NULL），返回名称到对象的映射。"""
    result: dict[str, Category] = {}
    for idx, name in enumerate(CATEGORIES):
        cat = db.scalar(select(Category).where(Category.name == name))
        if cat is None:
            cat = Category(name=name, parent_id=None, sort_order=(idx + 1) * 10, is_active=True)
            db.add(cat)
            db.flush()
        else:
            cat.parent_id = None
            cat.sort_order = (idx + 1) * 10
        result[name] = cat
    return result


CST = timezone(timedelta(hours=8))  # 截单时间按 Asia/Shanghai 口径展示与计算自然日


def _presale_schedule(now: datetime, presale_days: int, ship_after: int) -> tuple[datetime, date, str]:
    """按种子执行时刻计算截单时间、预计发货日期与中文展示文案（发货日不早于截单日次日）。"""
    cutoff = (now.astimezone(CST) + timedelta(days=presale_days)).replace(second=0, microsecond=0)
    ship_at = (cutoff + timedelta(days=ship_after)).date()
    return cutoff, ship_at, cutoff.strftime("%Y-%m-%d %H:%M")


def seed_all(db: Session, upload_root: Path) -> dict[str, int]:
    """写入种子数据；检测到已有管理员则跳过，返回各类数量统计。"""
    if db.scalar(select(AdminUser.id).limit(1)) is not None:
        return {"skipped": 1}

    now = utcnow()
    counts: dict[str, int] = {}

    # 站点设置（10 项默认键，含 shop.presale_notice）
    for key, value in DEFAULT_SETTINGS.items():
        if db.get(SiteSetting, key) is None:
            db.add(SiteSetting(key=key, value=value, updated_at=now))

    # 管理员与演示用户
    super_admin = AdminUser(
        username="admin", password_hash=hash_password("Admin@123456"),
        display_name="店主", role=AdminRole.SUPER_ADMIN.value, status="active",
    )
    operator = AdminUser(
        username="operator", password_hash=hash_password("Operator@123456"),
        display_name="小运营", role=AdminRole.OPERATOR.value, status="active",
    )
    demo_user = User(email="demo@example.com", password_hash=hash_password("Demo@123456"), nickname="小星", status="active")
    db.add_all([super_admin, operator, demo_user])
    counts["admins"] = 2
    counts["users"] = 1

    # 分类：5 个一级分类平铺
    categories = _ensure_categories(db)
    counts["categories"] = len(categories)

    # 标签（扩展能力保留，前台不露出）
    tags = {name: _get_or_create_tag(db, name) for name in TAG_NAMES}
    counts["tags"] = len(tags)

    # IP 与角色（扩展能力保留，前台不露出）
    ips: dict[str, Ip] = {}
    characters: dict[str, Character] = {}
    for idx, (ip_name, ip_desc, char_names) in enumerate(IPS):
        ip_obj = Ip(name=ip_name, description=ip_desc, sort_order=idx * 10, is_active=True)
        db.add(ip_obj)
        db.flush()
        ips[ip_name] = ip_obj
        for c_idx, c_name in enumerate(char_names):
            ch = Character(ip_id=ip_obj.id, name=c_name, sort_order=c_idx * 10, is_active=True)
            db.add(ch)
            db.flush()
            characters[c_name] = ch
    counts["ips"] = len(ips)
    counts["characters"] = len(characters)

    # 商品
    seed_dir = upload_root / "seed"
    product_ids: dict[str, int] = {}
    for index, item in enumerate(PRODUCTS, start=1):
        is_presale = item["sale_mode"] == SaleMode.PRESALE
        cutoff_at: datetime | None = None
        ship_at: date | None = None
        fmt: dict[str, str] = {"cutoff": "", "ship_date": ""}
        if is_presale:
            cutoff_at, ship_at, cutoff_text = _presale_schedule(now, item["presale_days"], item["ship_after"])
            fmt = {"cutoff": cutoff_text, "ship_date": ship_at.isoformat()}

        image_urls: list[str] = []
        for variant in range(2):
            file_name = f"{item['key']}_{variant + 1}.png"
            make_placeholder(
                seed_dir / file_name,
                item["key"].upper(),
                f"{'PRESALE' if is_presale else 'IN STOCK'} · {'DOUJIN' if item['product_type'] == ProductType.DOUJIN else 'ORIGINAL'}",
                item["palette"],
                variant,
            )
            image_urls.append(f"/uploads/seed/{file_name}")

        spec_objs = [ProductSpec(name=name, values=list(values), sort_order=i) for i, (name, values) in enumerate(item["specs"])]
        skus: list[Sku] = []
        for s_idx, (spec_values, price, original_price, stock, unlimited) in enumerate(item["skus"]):
            specs_text = " / ".join(spec_values[name] for name, _ in item["specs"]) if item["specs"] else ""
            skus.append(
                Sku(
                    spec_values=dict(spec_values), specs_text=specs_text, price=price, original_price=original_price,
                    stock=stock, unlimited_stock=unlimited, image_url=None, is_active=True, sort_order=s_idx,
                )
            )
        active_prices = [s.price for s in skus if s.is_active]
        product = Product(
            title=item["title"], subtitle=item["subtitle"], product_type=item["product_type"].value,
            sale_mode=item["sale_mode"].value, status=ProductStatus.ON_SALE.value,
            category_id=categories[item["category"]].id,
            ip_id=ips[item["ip"]].id if item["ip"] else None,
            character_id=characters[item["character"]].id if item["character"] else None,
            studio_name=item["studio"], cover_url=image_urls[0],
            description=item["description"].format(**fmt),
            purchase_notice=item["notice"].format(**fmt),
            price_min=min(active_prices), price_max=max(active_prices),
            presale_end_at=cutoff_at,
            estimated_ship_at=ship_at,
            sort_weight=item["sort_weight"], is_featured=item["is_featured"],
            sales_count=max(0, 36 - index * 2), view_count=120 - index * 3,
            published_at=now - timedelta(days=index * 2),
            images=[ProductImage(url=url, sort_order=i) for i, url in enumerate(image_urls)],
            specs=spec_objs, skus=skus,
            tags=[tags[name] for name in item["tags"]],
        )
        db.add(product)
        db.flush()
        product_ids[item["key"]] = product.id
    counts["products"] = len(PRODUCTS)

    # 轮播（3 条：商品 / 分类 / 预售专区）
    category_ids = {name: cat.id for name, cat in categories.items()}
    for idx, (title, link_fn, palette) in enumerate(BANNERS):
        file_name = f"banner_{idx + 1}.png"
        make_placeholder(seed_dir / file_name, f"BANNER 0{idx + 1}", "SAMPLE PLACEHOLDER", palette, idx)
        db.add(
            Banner(
                title=title, image_url=f"/uploads/seed/{file_name}", link_url=link_fn(product_ids, category_ids),
                sort_order=idx * 10, is_active=True,
            )
        )
    counts["banners"] = len(BANNERS)

    # 公告
    for title, content, pinned, days_ago in ANNOUNCEMENTS:
        db.add(
            Announcement(
                title=title, content=content, is_pinned=pinned, is_active=True,
                published_at=now - timedelta(days=days_ago),
            )
        )
    counts["announcements"] = len(ANNOUNCEMENTS)

    db.commit()
    return counts


def main() -> None:  # pragma: no cover
    upload_root = settings.upload_path
    with SessionLocal() as db:
        counts = seed_all(db, upload_root)
    if counts.get("skipped"):
        print("检测到已有管理员账号，跳过种子数据（如需重置请删除数据库文件后重新执行 alembic upgrade head）。")
        return
    print("种子数据写入完成：", ", ".join(f"{k}={v}" for k, v in counts.items()))
    print("后台超管：admin / Admin@123456")
    print("后台运营：operator / Operator@123456")
    print("演示买家：demo@example.com / Demo@123456")


if __name__ == "__main__":  # pragma: no cover
    main()
