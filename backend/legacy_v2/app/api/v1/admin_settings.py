from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin, require_super_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin import SettingsUpdateIn
from app.services import settings_service

router = APIRouter(prefix="/admin/settings", tags=["后台 · 站点设置"])


@router.get("", response_model=dict[str, Any])
def admin_get_settings(
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return settings_service.get_all_settings(db)


@router.put("", response_model=dict[str, Any])
def admin_update_settings(
    data: SettingsUpdateIn,
    request: Request,
    admin: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return settings_service.update_settings(db, data.settings, admin, ip=client_ip(request))
