from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import AdminRole, UserStatus
from app.schemas.auth import validate_password_strength
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable


def _check_asset_url(value: str, label: str = "图片地址") -> str:
    if not (
        value.startswith("/")
        or value.startswith("http://")
        or value.startswith("https://")
    ):
        raise ValueError(f"{label}需为站内绝对路径或以 http(s):// 开头")
    return value


# --------------------------------------------------------------------------
# 仪表盘（API.md A05）
# --------------------------------------------------------------------------
class DashboardTrendPoint(BaseModel):
    date: date
    gmv: int
    order_count: int


class DashboardStatusCount(BaseModel):
    status: str
    count: int


class DashboardTopProduct(BaseModel):
    product_id: int
    title: str
    sold_quantity: int
    gmv: int


class DashboardOverviewOut(BaseModel):
    range: str
    gmv: int
    paid_order_count: int
    avg_order_value: int
    pending_ship_count: int
    refund_requested_count: int
    low_stock_sku_count: int
    on_sale_product_count: int
    sales_trend: list[DashboardTrendPoint]
    status_distribution: list[DashboardStatusCount]
    top_products: list[DashboardTopProduct]


# --------------------------------------------------------------------------
# 用户管理（API.md A38–A40）
# --------------------------------------------------------------------------
class CustomerListItemOut(BaseModel):
    id: int
    email: str
    nickname: str
    phone: str | None = None
    status: UserStatus
    order_count: int = 0
    total_paid_amount: int = 0
    last_login_at: UTCDTNullable = None
    created_at: UTCDT


class CustomerDetailOut(CustomerListItemOut):
    pass


class CustomerStatusIn(BaseModel):
    status: UserStatus


# --------------------------------------------------------------------------
# 轮播图（API.md A41–A44 / A52）
# --------------------------------------------------------------------------
class BannerCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=40)
    image_url: str = Field(min_length=1, max_length=500)
    link_url: str | None = Field(default=None, max_length=500)
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True
    start_at: datetime | None = None
    end_at: datetime | None = None

    @field_validator("image_url")
    @classmethod
    def _image(cls, v: str) -> str:
        return _check_asset_url(v)

    @field_validator("link_url")
    @classmethod
    def _link(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if not (v.startswith("/") or re.match(r"^https?://", v)):
            raise ValueError("跳转链接需以 / 开头或以 http(s):// 开头")
        return v


class BannerUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=40)
    image_url: str | None = Field(default=None, min_length=1, max_length=500)
    link_url: str | None = Field(default=None, max_length=500)
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None

    @field_validator("image_url")
    @classmethod
    def _image(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _check_asset_url(v)

    @field_validator("link_url")
    @classmethod
    def _link(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if not (v.startswith("/") or re.match(r"^https?://", v)):
            raise ValueError("跳转链接需以 / 开头或以 http(s):// 开头")
        return v

    @model_validator(mode="after")
    def _check(self) -> "BannerUpdate":
        if not self.model_fields_set:
            raise ValueError("至少需要修改一项")
        for name in ("title", "image_url", "sort_order", "is_active"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} 不能为空")
        return self


class BannerAdminOut(ORMModel):
    id: int
    title: str
    image_url: str
    link_url: str | None = None
    sort_order: int
    is_active: bool
    start_at: UTCDTNullable = None
    end_at: UTCDTNullable = None
    created_at: UTCDT
    updated_at: UTCDT


# --------------------------------------------------------------------------
# 公告（API.md A45–A48 / A51）
# --------------------------------------------------------------------------
class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=60)
    content: str = Field(min_length=1, max_length=20000)
    is_pinned: bool = False
    is_active: bool = True
    published_at: datetime | None = None

    @field_validator("content")
    @classmethod
    def _content(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("公告正文不能为空")
        return v


class AnnouncementUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=60)
    content: str | None = Field(default=None, min_length=1, max_length=20000)
    is_pinned: bool | None = None
    is_active: bool | None = None
    published_at: datetime | None = None

    @field_validator("content")
    @classmethod
    def _content(cls, v: str | None) -> str | None:
        if v is not None and not v.strip():
            raise ValueError("公告正文不能为空")
        return v

    @model_validator(mode="after")
    def _check(self) -> "AnnouncementUpdate":
        if not self.model_fields_set:
            raise ValueError("至少需要修改一项")
        for name in ("title", "content", "is_pinned", "is_active", "published_at"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} 不能为空")
        return self


class AnnouncementAdminOut(ORMModel):
    id: int
    title: str
    content: str
    is_pinned: bool
    is_active: bool
    published_at: UTCDT
    created_at: UTCDT
    updated_at: UTCDT


# --------------------------------------------------------------------------
# 管理员账号（API.md A53–A56）
# --------------------------------------------------------------------------
USERNAME_PATTERN = r"^[A-Za-z0-9_]+$"


class AdminAccountCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    username: str = Field(min_length=4, max_length=20, pattern=USERNAME_PATTERN)
    display_name: str = Field(min_length=1, max_length=30)
    password: str
    role: AdminRole
    status: UserStatus = UserStatus.ACTIVE

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        return validate_password_strength(v)


class AdminAccountUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    display_name: str | None = Field(default=None, min_length=1, max_length=30)
    role: AdminRole | None = None
    status: UserStatus | None = None

    @model_validator(mode="after")
    def _check(self) -> "AdminAccountUpdate":
        if not self.model_fields_set:
            raise ValueError("至少需要修改一项")
        for name in ("display_name", "role", "status"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} 不能为空")
        return self


class AdminPasswordResetIn(BaseModel):
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _password(cls, v: str) -> str:
        return validate_password_strength(v)


class AdminAccountOut(ORMModel):
    id: int
    username: str
    display_name: str
    role: AdminRole
    status: UserStatus
    last_login_at: UTCDTNullable = None
    created_at: UTCDT


# --------------------------------------------------------------------------
# 操作日志（API.md A57–A59）
# --------------------------------------------------------------------------
class AuditLogOut(ORMModel):
    id: int
    created_at: UTCDT
    admin_id: int | None = None
    admin_username: str
    action: str
    target_type: str
    target_id: str
    detail: dict[str, Any] = Field(default_factory=dict)
    ip: str | None = None


class AuditActionOut(BaseModel):
    action: str
    label: str
