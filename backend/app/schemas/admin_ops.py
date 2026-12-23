from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import UserStatus
from app.schemas.auth import validate_password_strength
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable


class AdminRole(str, Enum):
    """后台账号允许的角色（v3.0 合并到 users 表的子集）。"""

    OPERATOR = "operator"
    SUPER_ADMIN = "super_admin"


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


class AuditLogOut(ORMModel):
    id: int
    created_at: UTCDT
    admin_id: int | None = None
    admin_username: str
    action: str
    target_type: str
    target_id: str
    detail: dict[str, Any] = Field(default_factory=dict, validation_alias="detail_json")
    ip: str | None = None


class AuditActionOut(BaseModel):
    action: str
    label: str
