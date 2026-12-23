from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile, status

from app.core.config import settings
from app.core.deps import get_current_admin
from app.models.user import User
from app.schemas.content import UploadOut
from app.services import upload_service

router = APIRouter(prefix="/admin/uploads", tags=["后台 · 上传"])


@router.post("/images", response_model=UploadOut, status_code=status.HTTP_201_CREATED)
def upload_image(
    file: UploadFile = File(...),
    _: User = Depends(get_current_admin),
):
    return upload_service.save_image(file, settings.upload_path, settings.max_upload_size)
