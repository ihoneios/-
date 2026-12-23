from __future__ import annotations

from fastapi import Request

from app.db.session import get_db

__all__ = ["client_ip", "get_db"]


def client_ip(request: Request) -> str | None:
    """请求来源 IP（审计日志等使用）；无 client 信息时返回 None。"""
    return request.client.host if request.client else None
