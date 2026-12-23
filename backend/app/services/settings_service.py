from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.admin import AdminUser
from app.models.content import SiteSetting
from app.services.audit import log_action

DEFAULT_DISCLAIMER = (
    "本店为课程设计演示站点，站内商品名称、社团名称与图片均为虚构示例与程序生成的占位图，"
    "不对应任何真实作品、品牌或授权商品，仅用于功能演示。\n\n"
    "购买前请确认商品类型、规格与预计发货时间；同人制品拆封后不支持无理由退换，"
    "未发货订单可在订单详情页申请退款。如有问题请联系客服。"
)

DEFAULT_PRESALE_NOTICE = (
    "预售说明\n\n"
    "- 预售商品会在商品页标注**截单时间**与**预计发货时间**，截单后不再接受新订单，按付款顺序排产发货。\n"
    "- 预售商品需一次性支付全款；本站为演示环境，支付为模拟支付，不产生真实扣款。\n"
    "- 预计发货时间为最晚发货参考，可能因排期提前或顺延；如有变动会通过公告同步。\n"
    "- 未发货订单可在「我的订单」中申请退款，审核通过后原路退回；若项目流团将全额退款。\n"
    "- 预售商品按单排产，请确认能够等待再下单。"
)

DEFAULT_SETTINGS: dict[str, Any] = {
    "site.name": "次元小铺",
    "site.logo_url": "",
    "shop.shipping_fee": 800,
    "shop.free_shipping_threshold": 9900,
    "shop.order_timeout_minutes": 15,
    "shop.low_stock_threshold": 5,
    "shop.disclaimer": DEFAULT_DISCLAIMER,
    "shop.contact": "客服邮箱：support@example.com（工作日 10:00–18:00）",
    "shop.icp_no": "",
    "shop.presale_notice": DEFAULT_PRESALE_NOTICE,
}

SETTING_DESCRIPTIONS: dict[str, str] = {
    "site.name": "站点名称（1–30 字）",
    "site.logo_url": "Logo 地址（站内绝对路径或 http(s) 链接，可空）",
    "shop.shipping_fee": "统一运费，单位分（0–50000）",
    "shop.free_shipping_threshold": "包邮门槛，单位分（0 表示关闭包邮）",
    "shop.order_timeout_minutes": "支付超时时长，单位分钟（5–120）",
    "shop.low_stock_threshold": "低库存阈值，单位件（0–999）",
    "shop.disclaimer": "免责声明与购买须知（≤2000 字）",
    "shop.contact": "客服联系方式（≤200 字）",
    "shop.icp_no": "备案号（≤50 字，可空）",
    "shop.presale_notice": "预售专区顶部预售说明（≤2000 字）",
}


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def validate_setting(key: str, value: Any) -> Any:
    """校验并规范化单个配置值；非法时抛 ValueError（由调用方汇总为 SETTING_INVALID）。"""
    if key not in DEFAULT_SETTINGS:
        raise ValueError("未知的配置项")

    if key == "site.name":
        if not isinstance(value, str):
            raise ValueError("必须为字符串")
        value = value.strip()
        if not (1 <= len(value) <= 30):
            raise ValueError("站点名称需为 1–30 个字符")
        return value

    if key == "site.logo_url":
        if value is None:
            return ""
        if not isinstance(value, str):
            raise ValueError("必须为字符串")
        value = value.strip()
        if not value:
            return ""
        if len(value) > 500:
            raise ValueError("Logo 地址过长")
        if not (value.startswith("/") or value.startswith("http://") or value.startswith("https://")):
            raise ValueError("Logo 地址需为站内绝对路径或 http(s) 链接")
        return value

    if key == "shop.shipping_fee":
        if not _is_int(value) or not (0 <= value <= 50000):
            raise ValueError("统一运费需为 0–50000 的整数（单位分）")
        return value

    if key == "shop.free_shipping_threshold":
        if not _is_int(value) or not (0 <= value <= 5_000_000):
            raise ValueError("包邮门槛需为 0–5000000 的整数（单位分）")
        return value

    if key == "shop.order_timeout_minutes":
        if not _is_int(value) or not (5 <= value <= 120):
            raise ValueError("支付超时时长需为 5–120 的整数（分钟）")
        return value

    if key == "shop.low_stock_threshold":
        if not _is_int(value) or not (0 <= value <= 999):
            raise ValueError("低库存阈值需为 0–999 的整数（件）")
        return value

    if key == "shop.disclaimer":
        if not isinstance(value, str) or len(value) > 2000:
            raise ValueError("免责声明需为不超过 2000 字的文本")
        return value.strip()

    if key == "shop.contact":
        if not isinstance(value, str) or len(value.strip()) > 200:
            raise ValueError("客服联系方式需为不超过 200 字的文本")
        return value.strip()

    if key == "shop.icp_no":
        if value is None:
            return ""
        if not isinstance(value, str) or len(value.strip()) > 50:
            raise ValueError("备案号需为不超过 50 字的文本")
        return value.strip()

    if key == "shop.presale_notice":
        if value is None:
            return ""
        if not isinstance(value, str) or len(value) > 2000:
            raise ValueError("预售说明需为不超过 2000 字的文本")
        return value.strip()

    raise ValueError("未知的配置项")  # pragma: no cover


def get_all_settings(db: Session) -> dict[str, Any]:
    merged = dict(DEFAULT_SETTINGS)
    for row in db.scalars(select(SiteSetting)).all():
        if row.key in DEFAULT_SETTINGS:
            merged[row.key] = row.value
    return merged


def to_public_settings(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "site_name": data["site.name"],
        "logo_url": data["site.logo_url"] or None,
        "shipping_fee": data["shop.shipping_fee"],
        "free_shipping_threshold": data["shop.free_shipping_threshold"],
        "contact": data["shop.contact"],
        "disclaimer": data["shop.disclaimer"],
        "icp_no": data["shop.icp_no"],
        "presale_notice": data["shop.presale_notice"],
    }


def get_public_settings(db: Session) -> dict[str, Any]:
    return to_public_settings(get_all_settings(db))


def update_settings(
    db: Session, updates: dict[str, Any], admin: "AdminUser", ip: str | None = None
) -> dict[str, Any]:
    errors: list[dict[str, str]] = []
    normalized: dict[str, Any] = {}
    for key, value in updates.items():
        try:
            normalized[key] = validate_setting(key, value)
        except ValueError as exc:
            errors.append({"key": str(key), "msg": str(exc)})
    if errors:
        raise AppError(422, "SETTING_INVALID", "站点设置校验失败", details=errors)

    before = get_all_settings(db)
    now = utcnow()
    for key, value in normalized.items():
        row = db.get(SiteSetting, key)
        if row is None:
            db.add(SiteSetting(key=key, value=value, updated_by=admin.id, updated_at=now))
        else:
            row.value = value
            row.updated_by = admin.id
            row.updated_at = now

    changes = {
        key: {"from": before.get(key), "to": value}
        for key, value in normalized.items()
        if before.get(key) != value
    }
    if changes:
        log_action(db, admin, "settings.update", "site_settings", "site_settings", {"changes": changes}, ip)
    db.commit()
    return get_all_settings(db)
