"""ORM 模型（数据库设计文档 v3.0，17 张表）。

导入本包即把全部模型注册到 `Base.metadata`；模型与 `docs/sql/schema_sqlite.sql` 的
表 / 列 / 索引 / 唯一约束 / 复合外键 / 生成列 / 命名 CHECK 逐项对齐（见 tests/test_schema_structure.py）。
"""

from app.db.base import Base
from app.models.audit import AdminAuditLog
from app.models.catalog import (
    Category,
    Product,
    ProductImage,
    ProductSku,
    ProductSpec,
)
from app.models.content import Announcement, Banner, SiteSetting
from app.models.trade import CartItem, InventoryLog, Order, OrderItem, Payment
from app.models.user import Address, Favorite, User

__all__ = [
    "Base",
    "User",
    "Address",
    "Favorite",
    "Category",
    "Product",
    "ProductImage",
    "ProductSpec",
    "ProductSku",
    "CartItem",
    "Order",
    "OrderItem",
    "Payment",
    "InventoryLog",
    "Banner",
    "Announcement",
    "SiteSetting",
    "AdminAuditLog",
]
