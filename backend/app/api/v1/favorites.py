from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.catalog import FavoriteCreateIn, FavoriteItem, FavoriteOut
from app.schemas.common import Page
from app.services import favorite_service

router = APIRouter(prefix="/favorites", tags=["前台 · 收藏"])


@router.get("", response_model=Page[FavoriteItem])
def list_favorites(
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return favorite_service.list_favorites(db, user.id, page=page, page_size=page_size)


@router.post("", response_model=FavoriteOut)
def add_favorite(
    data: FavoriteCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result, code = favorite_service.add_favorite(db, user, data.product_id)
    return Response(
        content=FavoriteOut.model_validate(result).model_dump_json(),
        status_code=code,
        media_type="application/json",
    )


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_favorite(
    product_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    favorite_service.remove_favorite(db, user.id, product_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
