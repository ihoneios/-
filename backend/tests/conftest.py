from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

_TEST_TMP = Path(tempfile.mkdtemp(prefix="acg_mall_test_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_TEST_TMP / 'test.db').as_posix()}"
os.environ["UPLOAD_DIR"] = str(_TEST_TMP / "uploads")
os.environ["JWT_SECRET"] = "test-secret-0123456789abcdef0123456789abcdef"
os.environ["LOGIN_MAX_FAILURES"] = "5"
os.environ["LOGIN_LOCK_MINUTES"] = "10"
# 测试中关闭后台超时扫描任务，改由用例直接调用 close_expired_orders 验证
os.environ["ORDER_CLOSER_ENABLED"] = "false"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.rate_limit import login_limiter  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _cleanup_tmp_dir():
    yield
    shutil.rmtree(_TEST_TMP, ignore_errors=True)


@pytest.fixture(autouse=True)
def fresh_database():
    # SQLite 开启外键后，带自引用外键的 categories 表在存在数据时无法直接 DROP，重置前临时关闭外键检查
    with engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        conn.commit()
        Base.metadata.drop_all(conn)
        conn.commit()
        Base.metadata.create_all(conn)
        conn.commit()
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        conn.commit()
    login_limiter.clear()
    yield


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def catalog(client, db):
    """建好管理员 + 基础目录数据（3 在售、1 草稿、1 下架），返回 (id 映射, 后台请求头)。"""
    from tests.helpers import build_catalog, create_admin, login_admin

    create_admin(db)
    headers = login_admin(client)
    return build_catalog(client, headers), headers
