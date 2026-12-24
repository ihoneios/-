"""运费与下单时限配置（PRD 7.1 / 数据库 v3.0 site_settings）。"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.services.settings_service import get_all_settings


@dataclass(frozen=True)
class PricingConfig:
    shipping_fee: int
    free_shipping_threshold: int
    order_timeout_minutes: int


def get_pricing_config(db: Session) -> PricingConfig:
    data = get_all_settings(db)
    return PricingConfig(
        shipping_fee=int(data["shop.shipping_fee"]),
        free_shipping_threshold=int(data["shop.free_shipping_threshold"]),
        order_timeout_minutes=int(data["shop.order_timeout_minutes"]),
    )


def calc_shipping_fee(goods_amount: int, shipping_fee: int, free_shipping_threshold: int) -> int:
    """运费本身为 0 则免运费；门槛 > 0 且小计 ≥ 门槛时包邮。"""
    if shipping_fee <= 0:
        return 0
    if free_shipping_threshold > 0 and goods_amount >= free_shipping_threshold:
        return 0
    return shipping_fee
