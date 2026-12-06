from collections import deque
from dataclasses import dataclass
import ipaddress
import math
import threading
import time

from fastapi import Request

from app.core.config import settings


@dataclass(frozen=True)
class RateLimitResult:
    allowed: bool
    retry_after_seconds: int = 0
    remaining: int = 0


def extract_client_ip(request: Request) -> str:
    """Extrai o IP do cliente de forma segura, usando o primeiro IP válido de X-Forwarded-For."""
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        for raw_part in forwarded_for.split(","):
            candidate = raw_part.strip()
            if not candidate:
                continue
            try:
                return str(ipaddress.ip_address(candidate))
            except ValueError:
                continue
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    """Rate limiter em memória por janela deslizante para pares (IP, username) e por IP."""

    def __init__(
        self,
        max_attempts: int | None = None,
        window_seconds: int | None = None,
    ) -> None:
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _get_limits(self) -> tuple[int, int]:
        max_attempts = (
            self._max_attempts
            if self._max_attempts is not None
            else settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS
        )
        window_seconds = (
            self._window_seconds
            if self._window_seconds is not None
            else settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )
        return max(1, max_attempts), max(1, window_seconds)

    @staticmethod
    def _prune(bucket: deque[float], now: float, window_seconds: int) -> None:
        cutoff = now - window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check_and_record(self, ip: str, username: str) -> RateLimitResult:
        max_attempts, window_seconds = self._get_limits()
        ip_max_attempts = max_attempts * 3
        now = time.monotonic()

        pair_key = f"pair:{ip}:{username}"
        ip_key = f"ip:{ip}"

        with self._lock:
            pair_bucket = self._buckets.setdefault(pair_key, deque())
            ip_bucket = self._buckets.setdefault(ip_key, deque())
            self._prune(pair_bucket, now, window_seconds)
            self._prune(ip_bucket, now, window_seconds)

            retry_after = 0
            if len(pair_bucket) >= max_attempts:
                retry_after = max(
                    retry_after,
                    max(1, math.ceil(window_seconds - (now - pair_bucket[0]))),
                )
            if len(ip_bucket) >= ip_max_attempts:
                retry_after = max(
                    retry_after,
                    max(1, math.ceil(window_seconds - (now - ip_bucket[0]))),
                )

            if retry_after > 0:
                return RateLimitResult(
                    allowed=False,
                    retry_after_seconds=retry_after,
                    remaining=0,
                )

            pair_bucket.append(now)
            ip_bucket.append(now)
            remaining = max(0, max_attempts - len(pair_bucket))
            return RateLimitResult(
                allowed=True,
                retry_after_seconds=0,
                remaining=remaining,
            )

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


login_rate_limiter = SlidingWindowRateLimiter()
