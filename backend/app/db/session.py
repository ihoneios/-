from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings

engine_kwargs: dict = {"echo": settings.db_echo, "future": True}
if settings.is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(settings.database_url, **engine_kwargs)

if settings.is_sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        """每个 SQLite 连接：打开外键（级联 / RESTRICT 生效）、WAL 并发、写锁等待。

        与数据库文档 §9 的约定一致：
        - foreign_keys=ON：SQLite 默认不校验外键，必须逐连接打开；
        - journal_mode=WAL：读写并发（演示为单文件库）；
        - busy_timeout=5000：写事务排队等待 5 秒，减少「database is locked」；
        - synchronous=NORMAL：WAL 模式下的推荐值（崩溃不丢已提交事务，性能更好）。
        """
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, class_=Session)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
