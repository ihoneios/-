"""Alembic 收敛验证：空库 `alembic upgrade head` 的结构与 docs/sql/schema_sqlite.sql 完全一致。"""
from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from tests.conftest import SCHEMA_PATH
from tests.schema_utils import diff_signatures, signature, totals

BACKEND_DIR = Path(__file__).resolve().parents[1]
BASELINE_REVISION = "3f8c1d2a9b47"

EXPECTED_TOTALS = {
    "tables": 17,
    "explicit_indexes": 51,
    "foreign_keys": 19,
    "unique_constraints": 6,
    "checks": 143,
    "named_checks": 24,
    "generated_columns": 1,
}


def test_alembic_upgrade_head_equals_ddl(work_tmp):
    db_path = work_tmp / "alembic_baseline.db"
    env = dict(os.environ, DATABASE_URL=f"sqlite:///{db_path.as_posix()}")
    proc = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr

    ddl_conn = sqlite3.connect(":memory:")
    ddl_conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    mig_conn = sqlite3.connect(db_path)
    try:
        assert totals(signature(mig_conn)) == EXPECTED_TOTALS
        diffs = diff_signatures(signature(ddl_conn), signature(mig_conn))
        assert diffs == [], "\n".join(diffs)
        version = mig_conn.execute("SELECT version_num FROM alembic_version").fetchall()
        assert version == [(BASELINE_REVISION,)]
    finally:
        ddl_conn.close()
        mig_conn.close()
