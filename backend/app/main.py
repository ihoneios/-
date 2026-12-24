from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import settings
from app.core.errors import register_exception_handlers
from app.db.session import SessionLocal, engine
from app.services.order_service import close_expired_orders

API_VERSION = "3.0.0"
logger = logging.getLogger("acg_mall")


def _close_expired_once() -> int:
    """在线程池中执行一次超时关单扫描（每笔订单独立事务）。"""
    db = SessionLocal()
    try:
        return close_expired_orders(db)
    finally:
        db.close()


async def _order_closer_loop() -> None:
    """定时扫描超时未支付订单；单轮异常只记日志，不终止任务。"""
    interval = max(1, settings.order_closer_interval_seconds)
    while True:
        await asyncio.sleep(interval)
        try:
            closed = await asyncio.to_thread(_close_expired_once)
            if closed:
                logger.info("超时关单：自动关闭 %d 笔订单并回补库存", closed)
        except Exception:  # pragma: no cover - 后台任务不因单轮失败退出
            logger.exception("超时关单扫描失败")


@asynccontextmanager
async def _lifespan(_: FastAPI):
    """应用级资源启停：按需启动超时关单后台任务。

    测试环境（ENV=test）不启动后台线程，避免扫描与 per-case 重建测试库竞争；
    测试用例直接调用 order_service.close_expired_orders(db) 验证逻辑。
    """
    task: asyncio.Task | None = None
    if settings.order_closer_enabled and settings.env != "test":
        task = asyncio.create_task(_order_closer_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        version=API_VERSION,
        description="次元小铺（acg-mall）API —— 动漫周边 / 同人制品商城（数据库 v3.0）",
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

    def health() -> dict[str, str]:
        """存活检查：进程可用 + 数据库可连接（不校验表结构）。"""
        with engine.connect() as conn:
            conn.exec_driver_sql("SELECT 1")
        return {"status": "ok", "env": settings.env, "version": API_VERSION}

    # 技术文档 / 部署脚本的约定路径是根级 `/health`；实施方案验收清单写作 `/api/v1/health`，
    # 两者同时暴露（同一实现），避免运维脚本与联调脚本各写一套。
    app.add_api_route("/health", health, methods=["GET"], tags=["运维"])
    app.add_api_route(f"{settings.api_prefix}/health", health, methods=["GET"], tags=["运维"])

    return app


app = create_app()
