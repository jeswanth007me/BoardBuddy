# Adapted from faith-ogun/Relay 8fa8af47 (Apache-2.0) by BoardBuddy.
# Changes and upstream paths in docs/OPEN_SOURCE_REUSE.md.
"""Relay's local circuit breaker. No retries or provider switching."""

import time
from threading import Lock


class CircuitBreaker:
    def __init__(self, name: str, fail_max: int = 5, reset_timeout: float = 30.0):
        self.name = name
        self.fail_max = fail_max
        self.reset_timeout = reset_timeout
        self._fails = 0
        self._opened_at: float | None = None
        self._lock = Lock()

    def allow(self) -> bool:
        """True if a call may proceed (closed or half-open), False if open."""
        with self._lock:
            if self._opened_at is None:
                return True
            if time.monotonic() - self._opened_at >= self.reset_timeout:
                return True  # half-open: let one trial call through
            return False

    def record_success(self) -> None:
        with self._lock:
            self._fails = 0
            self._opened_at = None

    def record_failure(self) -> None:
        with self._lock:
            self._fails += 1
            if self._fails >= self.fail_max and self._opened_at is None:
                self._opened_at = time.monotonic()
            elif self._opened_at is not None:
                self._opened_at = time.monotonic()  # half-open trial failed: stay open

    @property
    def state(self) -> str:
        with self._lock:
            if self._opened_at is None:
                return "closed"
            return "half-open" if time.monotonic() - self._opened_at >= self.reset_timeout else "open"
