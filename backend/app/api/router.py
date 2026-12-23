from __future__ import annotations

from fastapi import APIRouter

# 业务路由按《项目开发实施方案》分阶段挂载：
# - 阶段二（鉴权）：/auth、/admin/auth、/users/me、/admin/accounts、/admin/audit-logs
# - 阶段三（商品与内容）：/categories、/products、/home、/banners、/announcements、/settings、
#   /favorites、/presale、/admin/categories、/admin/products、/admin/uploads、/admin/banners 等
# - 阶段四（交易）：/cart、/addresses、/orders、/admin/orders、/admin/customers、/admin/dashboard、
#   /admin/inventory-logs、/admin/settings
# 阶段一仅保留空路由表，保证应用可启动、/health 可访问。
api_router = APIRouter()
