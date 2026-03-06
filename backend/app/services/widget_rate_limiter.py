from __future__ import annotations

from collections import defaultdict, deque
from datetime import datetime, timezone
from threading import Lock


class InMemoryRateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def consume(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int]:
        if limit <= 0:
            return True, 0

        now = datetime.now(timezone.utc).timestamp()
        cutoff = now - window_seconds
        with self._lock:
            queue = self._buckets[key]
            while queue and queue[0] <= cutoff:
                queue.popleft()

            if len(queue) >= limit:
                retry_after = max(1, int(window_seconds - (now - queue[0])))
                return False, retry_after

            queue.append(now)
            return True, 0


WIDGET_RATE_LIMITER = InMemoryRateLimiter()


def reset_widget_rate_limiter() -> None:
    WIDGET_RATE_LIMITER.reset()
