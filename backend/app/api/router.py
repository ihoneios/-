from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import admin_accounts, admin_audit, admin_auth, auth

# 业务路由按《项目开发实施方案》分阶段挂载：
# - 阶段二（鉴权，已挂载）：/auth、/users/me、/admin/auth、/admin/accounts、/admin/audit-logs
# - 阶段三（商品与内容）：/categories、/products、/home、/banners、/announcements、/settings、
#   /favorites、/presale、/admin/categories、/admin/products、/admin/uploads、/admin/banners 等
# - 阶段四（交易）：/cart、/addresses、/orders、/admin/orders、/admin/customers、/admin/dashboard、
#   /admin/inventory-logs、/admin/settings
api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(auth.users_router)
api_router.include_router(admin_auth.router)
api_router.include_router(admin_accounts.router)
api_router.include_router(admin_audit.router)
