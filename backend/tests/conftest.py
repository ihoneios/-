"""测试基座（数据库 v3.0）：每个用例都从 docs/sql/schema_sqlite.sql 重建一份干净的测试库。

- 环境变量在导入 app.* 之前设置，保证 settings / engine 指向临时目录，不触碰 backend/acg_mall.db；
- 用例之间用「删文件 + 重新执行 schema_sqlite.sql」隔离，SQLite 外键 / 生成列 / 部分索引均为 DDL 原样；
- 测试不使用 Alembic 或 ORM create_all 建库，保证校验的是「文档内嵌 SQL 脚本」这一唯一事实源。
"""
from __future__ import annotations

import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

_TEST_TMP = Path(tempfile.mkdtemp(prefix="acg_mall_test_"))
_DB_PATH = _TEST_TMP / "test.db"
TEST_DB_PATH = _DB_PATH
_WORK_TMP = Path(tempfile.mkdtemp(prefix="acg_mall_work_"))
_work_seq = 0

os.environ["DATABASE_URL"] = f"sqlite:///{_DB_PATH.as_posix()}"
os.environ["UPLOAD_DIR"] = str(_TEST_TMP / "uploads")
os.environ["ENV"] = "test"
os.environ["JWT_SECRET"] = "test-secret-0123456789abcdef0123456789abcdef"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.rate_limit import clear_all_limiters  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parents[1]
SCHEMA_PATH = BACKEND_DIR.parent / "docs" / "sql" / "schema_sqlite.sql"


def _load_schema() -> None:
    """重建测试库：释放连接池 → 删除旧文件 → 执行 schema_sqlite.sql。"""
    engine.dispose()
    if _DB_PATH.exists():
        _DB_PATH.unlink()
    conn = sqlite3.connect(_DB_PATH)
    try:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    finally:
        conn.close()


@pytest.fixture(scope="session", autouse=True)
def _cleanup_tmp_dir():
    yield
    engine.dispose()
    shutil.rmtree(_TEST_TMP, ignore_errors=True)
    shutil.rmtree(_WORK_TMP, ignore_errors=True)


@pytest.fixture
def work_tmp() -> Path:
    """用例级临时目录（位于本次测试会话的临时根下）。

    不用 pytest 自带的 `tmp_path`：它会在下次运行开始时清理系统临时目录里的旧目录，
    在受限沙箱中会触发批量删除拦截；这里统一由 conftest 在会话结束时清理。
    """
    global _work_seq
    _work_seq += 1
    path = _WORK_TMP / f"case_{_work_seq}"
    path.mkdir(parents=True, exist_ok=True)
    return path


@pytest.fixture(autouse=True)
def fresh_database(_cleanup_tmp_dir):
    _load_schema()
    clear_all_limiters()  # 登录 / 注册限流状态按用例隔离
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
