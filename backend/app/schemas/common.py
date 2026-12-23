from __future__ import annotations

from datetime import datetime
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, PlainSerializer

from app.core.timeutil import iso_utc

T = TypeVar("T")

# 所有对外时间字段统一序列化为 ISO 8601 UTC 字符串（...Z）
UTCDT = Annotated[datetime, PlainSerializer(iso_utc, return_type=str, when_used="json")]
UTCDTNullable = Annotated[datetime | None, PlainSerializer(iso_utc, return_type=str | None, when_used="json")]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int
