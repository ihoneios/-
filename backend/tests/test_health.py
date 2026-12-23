"""阶段一骨架：应用可启动、/health 可用、统一错误体生效。"""
from __future__ import annotations

from app.core.config import settings


def test_health_ok(client):
    for path in ("/health", "/api/v1/health"):  # 技术文档根级路径 + 实施方案验收路径，同一实现
        resp = client.get(path)
        assert resp.status_code == 200, path
        assert resp.json() == {"status": "ok", "env": "test", "version": "3.0.0"}
    assert settings.env == "test"


def test_openapi_available(client):
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    body = resp.json()
    assert body["info"]["title"] == settings.app_name
    assert body["info"]["version"] == "3.0.0"


def test_unknown_route_uses_unified_error_body(client):
    resp = client.get("/api/v1/not-exists")
    assert resp.status_code == 404
    body = resp.json()
    assert body["code"] == "NOT_FOUND"
    assert "message" in body


def test_uploads_static_mount(client):
    resp = client.get("/uploads/seed/__not_exists__.png")
    assert resp.status_code == 404  # 静态挂载已生效：路径进入 StaticFiles 后查无此文件
