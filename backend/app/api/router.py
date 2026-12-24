from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import (
    addresses,
    admin_accounts,
    admin_audit,
    admin_auth,
    admin_catalog,
    admin_content,
    admin_customers,
    admin_dashboard,
    admin_orders,
    admin_products,
    admin_settings,
    admin_uploads,
    auth,
    cart,
    catalog,
    favorites,
    orders,
)

# 业务路由按《项目开发实施方案》分阶段挂载：
# - 阶段二（鉴权）：/auth、/users/me、/admin/auth、/admin/accounts、/admin/audit-logs
# - 阶段三（商品与内容）：/home、/settings/public、/categories、/banners、/announcements、
#   /products、/presale、/favorites；/admin/categories、/admin/products、/admin/skus、/admin/uploads、
#   /admin/banners、/admin/announcements、/admin/settings
# - 阶段四（交易）：/cart、/addresses、/orders；/admin/orders、/admin/customers、
#   /admin/dashboard、/admin/inventory-logs
api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(auth.users_router)
api_router.include_router(admin_auth.router)
api_router.include_router(admin_accounts.router)
api_router.include_router(admin_audit.router)
api_router.include_router(catalog.router)
api_router.include_router(favorites.router)
api_router.include_router(admin_catalog.router)
api_router.include_router(admin_products.router)
api_router.include_router(admin_uploads.router)
api_router.include_router(admin_content.router)
api_router.include_router(admin_settings.router)
api_router.include_router(cart.router)
api_router.include_router(addresses.router)
api_router.include_router(orders.router)
api_router.include_router(admin_orders.router)
api_router.include_router(admin_customers.router)
api_router.include_router(admin_dashboard.router)
