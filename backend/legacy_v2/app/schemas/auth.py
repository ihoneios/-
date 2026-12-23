from __future__ import annotations

import re

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.models.enums import AdminRole, UserStatus
from app.schemas.common import ORMModel, UTCDTNullable

_EMAIL_SPLIT = re.compile(r"\s+")


def validate_password_strength(password: str) -> str:
    if not (8 <= len(password) <= 32):
        raise ValueError("密码长度需为 8–32 位")
    if len(password.encode("utf-8")) > 72:
        raise ValueError("密码过长，请减少字符数")
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        raise ValueError("密码需同时包含字母和数字")
    return password


class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    nickname: str | None = Field(default=None, max_length=30)

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        return validate_password_strength(v)

    @field_validator("nickname")
    @classmethod
    def _nickname(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            return None
        if len(v) > 30:
            raise ValueError("昵称最长 30 个字符")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=64)


class RefreshIn(BaseModel):
    refresh_token: str = Field(min_length=10)


class UserUpdateIn(BaseModel):
    nickname: str = Field(min_length=1, max_length=30)

    @field_validator("nickname")
    @classmethod
    def _nickname(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("昵称不能为空")
        return v


class PasswordChangeIn(BaseModel):
    old_password: str = Field(min_length=1, max_length=64)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _new_password(cls, v: str) -> str:
        return validate_password_strength(v)


class UserOut(ORMModel):
    id: int
    email: str
    nickname: str
    status: UserStatus
    created_at: UTCDTNullable
    last_login_at: UTCDTNullable


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class RefreshOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class AdminLoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=64)


class AdminOut(ORMModel):
    id: int
    username: str
    display_name: str
    role: AdminRole
    status: UserStatus
    created_at: UTCDTNullable
    last_login_at: UTCDTNullable


class AdminTokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    admin: AdminOut
