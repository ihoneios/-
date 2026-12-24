"""后台数据看板路由 A05（API.md §3.1）。"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin_trade import DashboardOverviewOut
from app.services import dashboard_service

router = APIRouter(prefix="/admin/dashboard", tags=["后台 · 仪表盘"])


@router.get("/overview", response_model=DashboardOverviewOut)
def admin_dashboard_overview(
    range_key: Literal["today", "7d", "30d"] = Query("today", alias="range"),
    _: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return dashboard_service.overview(db, range_key)
