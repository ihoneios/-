from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import settings
from app.core.errors import register_exception_handlers
from app.db.session import SessionLocal
from app.services import order_service

logger = logging.getLogger("acg_mall")


def _close_expired_sync() -> int:
    """同步执行一轮超时订单关闭（在线程池中运行，不阻塞事件循环）。"""
    with SessionLocal() as db:
        return order_service.close_expired_orders(db)


async def _order_closer_loop(interval_seconds: int) -> None:
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            closed = await asyncio.to_thread(_close_expired_sync)
            if closed:
                logger.info("已自动关闭 %s 笔超时未支付订单", closed)
        except Exception:  # pragma: no cover - 后台任务异常不应影响服务
            logger.exception("超时订单扫描失败")


@asynccontextmanager
async def _lifespan(_: FastAPI):
    closer_task: asyncio.Task | None = None
    if settings.order_closer_enabled and settings.order_closer_interval_seconds > 0:
        closer_task = asyncio.create_task(_order_closer_loop(settings.order_closer_interval_seconds))
    try:
        yield
    finally:
        if closer_task is not None:
            closer_task.cancel()
            with suppress(asyncio.CancelledError):
                await closer_task


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="次元小铺（acg-mall）API —— 动漫周边 / 同人制品商城",
        lifespan=_lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    upload_path = settings.upload_path
    upload_path.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=str(upload_path)), name="uploads")

    app.include_router(api_router, prefix=settings.api_prefix)

    @app.get("/health", tags=["运维"])
    def health() -> dict[str, str]:
        return {"status": "ok", "env": settings.env}

    return app


app = create_app()
