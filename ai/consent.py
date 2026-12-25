"""One-shot cloud image permissions for BoardBuddy's single-process server."""

import hashlib
import hmac
import math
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
    send: bool


class ConsentLimit(Exception):
    def __init__(self, retry_after):
        self.retry_after = retry_after


class ImageConsents:
    def __init__(self, ttl=60, clock=time.monotonic):
        self.ttl = ttl
        self._clock = clock
        self._lock = threading.Lock()
        self._grants = {}
        self._issued = []

    def issue(self, sid, provider, image_digest, *, send=False):
        token = secrets.token_urlsafe(32)
        with self._lock:
            now = self._clock()
            # Sliding window independent of grant use. Bound session rotation too.
            self._issued = [(key, t) for key, t in self._issued if t + 60 > now]
            personal = [t for key, t in self._issued if key == sid]
            if len(personal) >= 5:
                raise ConsentLimit(math.ceil(personal[0] + 60 - now))
            if len(self._issued) >= 30:
                raise ConsentLimit(math.ceil(self._issued[0][1] + 60 - now))
            self._issued.append((sid, now))
            self._grants = {
                key: grant for key, grant in self._grants.items() if grant.expires_at > now
            }
            # A new selection supersedes any earlier permission in this session.
            self._grants[sid] = _Grant(
                hashlib.sha256(token.encode()).digest(), provider, image_digest, now + self.ttl, send
            )
        return token

    def consume(self, sid, provider, image_bytes, token, *, send=False):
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
                and grant.send == send
                and grant.provider == provider
                and hmac.compare_digest(grant.image_digest, digest)
            )
