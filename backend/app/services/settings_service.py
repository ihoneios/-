from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.defaults import DEFAULT_SETTINGS, SETTING_DESCRIPTIONS
from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.content import SiteSetting
from app.models.user import User
from app.services.audit import log_action

__all__ = [
    "DEFAULT_SETTINGS",
    "SETTING_DESCRIPTIONS",
    "validate_setting",
    "get_all_settings",
    "get_public_settings",
    "update_settings",
]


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
            merged[row.key] = row.value_json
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
    db: Session, updates: dict[str, Any], admin: User, ip: str | None = None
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
            db.add(SiteSetting(key=key, value_json=value, updated_by=admin.id, updated_at=now))
        else:
            row.value_json = value
            row.updated_by = admin.id
            row.updated_at = now

    changes = {
        key: {"from": before.get(key), "to": value}
        for key, value in normalized.items()
        if before.get(key) != value
    }
    if changes:
        log_action(
            db, admin, "settings.update", "site_settings", "site_settings", {"changes": changes}, ip
        )
    db.commit()
    return get_all_settings(db)
