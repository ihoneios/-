from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "次元小铺 API"
    env: str = "development"
    api_prefix: str = "/api/v1"

    # 默认 SQLite，便于无 Docker 环境直接运行；生产 / docker-compose 走 PostgreSQL
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'acg_mall.db').as_posix()}"
    db_echo: bool = False

    jwt_secret: str = "dev-secret-change-me-0123456789abcdef0123456789abcdef"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 120
    refresh_token_expire_days: int = 7

    upload_dir: str = str(BACKEND_DIR / "uploads")
    max_upload_size: int = 5 * 1024 * 1024
    allowed_image_types: tuple[str, ...] = ("JPEG", "PNG", "WEBP")

    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    login_max_failures: int = 5
    login_lock_minutes: int = 10
    register_max_attempts: int = 10  # 同 IP 10 分钟内注册尝试上限（含成功与失败）

    # 未支付订单超时关闭后台任务（每 60 秒扫描一次）
    order_closer_enabled: bool = True
    order_closer_interval_seconds: int = 60

    @property
    def upload_path(self) -> Path:
        return Path(self.upload_dir)

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
