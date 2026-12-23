from __future__ import annotations

from enum import Enum


class UserRole(str, Enum):
    """账号角色（v3.0 买家与管理员合并到 users 表，按 role 区分）。"""

    USER = "user"
    OPERATOR = "operator"
    SUPER_ADMIN = "super_admin"


class UserStatus(str, Enum):
    ACTIVE = "active"
    DISABLED = "disabled"


class ProductType(str, Enum):
    DOUJIN = "doujin"
    OFFICIAL = "official"


class SaleMode(str, Enum):
    IN_STOCK = "in_stock"
    PRESALE = "presale"


class ProductStatus(str, Enum):
    DRAFT = "draft"
    ON_SALE = "on_sale"
    OFF_SALE = "off_sale"


class OrderStatus(str, Enum):
    PENDING_PAYMENT = "pending_payment"
    PAID = "paid"
    SHIPPED = "shipped"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    REFUNDED = "refunded"


class RefundStatus(str, Enum):
    NONE = "none"
    REQUESTED = "requested"
    REJECTED = "rejected"
    COMPLETED = "completed"


class CancelledBy(str, Enum):
    USER = "user"
    ADMIN = "admin"
    SYSTEM = "system"


class PaymentStatus(str, Enum):
    PENDING = "pending"
    SUCCESS = "success"
    FAILED = "failed"
    REFUNDED = "refunded"


class InventoryLogType(str, Enum):
    ORDER_DEDUCT = "order_deduct"
    ORDER_RELEASE = "order_release"
    REFUND_RESTOCK = "refund_restock"
    ADMIN_ADJUST = "admin_adjust"


class BannerTheme(str, Enum):
    A = "A"
    B = "B"
    C = "C"


class BannerLinkType(str, Enum):
    PRODUCT = "product"
    CATEGORY = "category"
    PRESALE = "presale"
    PAGE = "page"
    EXTERNAL = "external"
