from __future__ import annotations

import threading
import time

from app.core.config import settings
from app.core.errors import AppError


class LoginRateLimiter:
    """进程内登录失败限流：同 key 在窗口内失败 N 次后锁定 M 分钟。

    单实例部署足够；多实例部署时应替换为 Redis 实现（接口保持一致）。
    """

    def __init__(self, max_failures: int, lock_minutes: int, window_seconds: int | None = None) -> None:
        self.max_failures = max_failures
        self.lock_seconds = lock_minutes * 60
        self.window_seconds = window_seconds if window_seconds is not None else self.lock_seconds
        self._failures: dict[str, list[float]] = {}
        self._locked_until: dict[str, float] = {}
        self._mutex = threading.Lock()

    def _now(self) -> float:
        return time.monotonic()

    def check(self, key: str) -> None:
        with self._mutex:
            now = self._now()
            locked_until = self._locked_until.get(key)
            if locked_until is not None:
                if locked_until > now:
                    retry_after = int(locked_until - now) + 1
                    raise AppError(
                        429,
                        "RATE_LIMITED",
                        "尝试次数过多，请稍后再试",
                        headers={"Retry-After": str(retry_after)},
                    )
                self._locked_until.pop(key, None)

    def record_failure(self, key: str) -> None:
        """记一次失败；窗口内达到上限则锁定。"""
        self._record(key)

    def record_attempt(self, key: str) -> None:
        """记一次尝试（成功与失败都计），用于注册限流。"""
        self._record(key)

    def _record(self, key: str) -> None:
        with self._mutex:
            now = self._now()
            attempts = [ts for ts in self._failures.get(key, []) if now - ts < self.window_seconds]
            attempts.append(now)
            if len(attempts) >= self.max_failures:
                self._locked_until[key] = now + self.lock_seconds
                self._failures.pop(key, None)
            else:
                self._failures[key] = attempts

    def reset(self, key: str) -> None:
        with self._mutex:
            self._failures.pop(key, None)
            self._locked_until.pop(key, None)

    def clear(self) -> None:
        with self._mutex:
            self._failures.clear()
            self._locked_until.clear()


login_limiter = LoginRateLimiter(
    max_failures=settings.login_max_failures, lock_minutes=settings.login_lock_minutes
)
register_limiter = LoginRateLimiter(
    max_failures=settings.register_max_attempts, lock_minutes=settings.login_lock_minutes
)


def clear_all_limiters() -> None:
    """测试隔离用：清空所有进程内限流状态。"""
    login_limiter.clear()
    register_limiter.clear()
