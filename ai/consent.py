"""One-shot cloud image permissions for BoardBuddy's single-process server."""

import hashlib
import hmac
import secrets
import threading
import time
from dataclasses import dataclass


@dataclass(frozen=True)
class _Grant:
    token_hash: bytes
    provider: str
    image_digest: str
    expires_at: float


class ImageConsents:
    def __init__(self, ttl=60, clock=time.monotonic):
        self.ttl = ttl
        self._clock = clock
        self._lock = threading.Lock()
        self._grants = {}

    def issue(self, sid, provider, image_digest):
        token = secrets.token_urlsafe(32)
        with self._lock:
            now = self._clock()
            self._grants = {
                key: grant for key, grant in self._grants.items() if grant.expires_at > now
            }
            # A new selection supersedes any earlier permission in this session.
            self._grants[sid] = _Grant(
                hashlib.sha256(token.encode()).digest(), provider, image_digest, now + self.ttl
            )
        return token

    def consume(self, sid, provider, image_bytes, token):
        token_hash = hashlib.sha256(token.encode()).digest()
        digest = hashlib.sha256(image_bytes).hexdigest()
        with self._lock:
            grant = self._grants.get(sid)
            if grant is None or not hmac.compare_digest(grant.token_hash, token_hash):
                return False
            # Burn a presented grant even on mismatch or downstream failure.
            del self._grants[sid]
            return (
                self._clock() < grant.expires_at
                and grant.provider == provider
                and hmac.compare_digest(grant.image_digest, digest)
            )
