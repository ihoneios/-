"""站点设置的默认值（与 docs/sql/seed_minimal.sql、数据库设计文档 §3.6 / §7.5 逐字一致）。

后续阶段的 `app/services/settings_service.py`、种子脚本 `scripts/seed.py` 均从这里读取，
避免默认文案在多处复制后漂移。
"""
from __future__ import annotations

from typing import Any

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

__all__ = [
    "DEFAULT_DISCLAIMER",
    "DEFAULT_PRESALE_NOTICE",
    "DEFAULT_SETTINGS",
    "SETTING_DESCRIPTIONS",
]
