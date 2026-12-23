from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.core.config import settings
from app.core.errors import AppError

SCOPE_USER = "user"
SCOPE_ADMIN = "admin"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        return False


def _create_token(
    *,
    subject: int | str,
    scope: str,
    token_type: str,
    expires_delta: timedelta,
    role: str | None = None,
    token_version: int = 0,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict = {
        "sub": str(subject),
        "scope": scope,
        "type": token_type,
        "ver": token_version,
        "iat": now,
        "exp": now + expires_delta,
        "jti": uuid.uuid4().hex,
    }
    if role is not None:
        payload["role"] = role
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def create_access_token(
    subject: int | str, scope: str, *, role: str | None = None, token_version: int = 0
) -> str:
    return _create_token(
        subject=subject,
        scope=scope,
        token_type="access",
        expires_delta=timedelta(minutes=settings.access_token_expire_minutes),
        role=role,
        token_version=token_version,
    )


def create_refresh_token(
    subject: int | str, scope: str, *, role: str | None = None, token_version: int = 0
) -> str:
    return _create_token(
        subject=subject,
        scope=scope,
        token_type="refresh",
        expires_delta=timedelta(days=settings.refresh_token_expire_days),
        role=role,
        token_version=token_version,
    )


def decode_token(token: str, *, expected_type: str | None = None) -> dict:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp", "scope", "type"]},
        )
    except jwt.ExpiredSignatureError:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录已过期，请重新登录")
    except jwt.InvalidTokenError:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")

    if expected_type is not None and payload.get("type") != expected_type:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    return payload
