from datetime import datetime, timezone


def utcnow() -> datetime:
    """统一使用带 UTC 时区的当前时间，数据库层再按方言落库。"""
    return datetime.now(timezone.utc)


def ensure_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def iso_utc(value: datetime | None) -> str | None:
    """接口输出统一为 ISO 8601 UTC 字符串，如 2026-12-23T01:35:00Z。"""
    value = ensure_utc(value)
    if value is None:
        return None
    return value.isoformat(timespec="seconds").replace("+00:00", "Z")
