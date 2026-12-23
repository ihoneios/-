from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import settings
from app.core.errors import register_exception_handlers
from app.db.session import engine

API_VERSION = "3.0.0"


@asynccontextmanager
async def _lifespan(_: FastAPI):
    """应用级资源启停。

    阶段一骨架只保留占位；未支付订单超时关闭的后台扫描任务在阶段四（交易链路）接入，
    届时在此启动 / 取消 asyncio 任务（对应 settings.order_closer_enabled）。
    """
    yield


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
