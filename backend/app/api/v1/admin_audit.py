from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import require_super_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin_ops import AuditActionOut, AuditLogOut
from app.schemas.common import Page
from app.services import audit as audit_service

router = APIRouter(prefix="/admin/audit-logs", tags=["后台 · 操作日志"])


@router.get("", response_model=Page[AuditLogOut])
def admin_list_audit_logs(
    admin_id: int | None = Query(None, ge=1),
    action: str | None = Query(None, max_length=50),
    date_from: datetime | None = Query(None),
    date_to: datetime | None = Query(None),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    items, total = audit_service.list_audit_logs(
        db,
        admin_id=admin_id,
        action=action,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/actions", response_model=list[AuditActionOut])
def admin_list_audit_actions(
    _: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return audit_service.list_actions(db)


@router.get("/{log_id}", response_model=AuditLogOut)
def admin_get_audit_log(
    log_id: int,
    _: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return audit_service.get_audit_log(db, log_id)
