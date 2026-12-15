import hashlib
import io
import os
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from ai.consent import ImageConsents

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app


BASE = "https://localhost"
ISSUE = "/api/cloud/image-consent"
IMAGE = b"\xff\xd8\xff\xe0" + b"synthetic" * 20 + b"\xff\xd9"
DIGEST = hashlib.sha256(IMAGE).hexdigest()
HEADERS = {"X-CSRF-Token": "fixture"}
SELECTION = {"provider": "gemini", "mode": "manual", "image_sha256": DIGEST, "consent": True}


class CloudPrivacyTests(unittest.TestCase):
    def setUp(self):
        self.now = 1000
        self.store = ImageConsents(clock=lambda: self.now)
        self.enterContext(patch.object(app, "IMAGE_CONSENTS", self.store))
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        transport = self.enterContext(patch("requests.sessions.Session.send"))
        self.addCleanup(transport.assert_not_called)
        self.client = self.authenticated_client()

    def authenticated_client(self):
        client = app.app.test_client()
        with client.session_transaction(base_url=BASE) as session:
            session.update(authenticated=True, csrf_token="fixture")
        return client

    def issue(self):
        response = self.client.post(ISSUE, base_url=BASE, headers=HEADERS, json=SELECTION)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["expires_in"], 60)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        return response.json["consent_token"]

    def analyze(self, token, *, client=None, headers=HEADERS, image=IMAGE, **fields):
        data = {"image": (io.BytesIO(image), "selection.jpg"), "provider": "gemini",
                "mode": "manual", "consent_token": token, **fields}
        return (client or self.client).post("/api/analyze", base_url=BASE, headers=headers, data=data)

    def test_both_endpoints_require_authentication(self):
        anon = app.app.test_client()
        self.assertEqual(anon.post(ISSUE, base_url=BASE, json=SELECTION).status_code, 401)
        self.assertEqual(self.analyze(self.issue(), client=anon).status_code, 401)

    def test_both_endpoints_require_csrf(self):
        self.assertEqual(self.client.post(ISSUE, base_url=BASE, json=SELECTION).status_code, 400)
        token = self.issue()
        self.assertEqual(self.analyze(token, headers={}).status_code, 400)
        self.assertEqual(self.analyze(token).status_code, 503)

    def test_malformed_consent(self):
        for data in ([], {}, {**SELECTION, "periodic": True}, {**SELECTION, "image_sha256": None},
                     {**SELECTION, "image_sha256": "a" * 63}):
            self.assertEqual(self.client.post(ISSUE, base_url=BASE, headers=HEADERS, json=data).status_code, 400)

    def test_explicit_manual_approval_required(self):
        for change in ({"consent": False}, {"consent": 1}, {"consent": "true"},
                       {"provider": "other"}, {"mode": "periodic"}, {"mode": "auto"}):
            response = self.client.post(ISSUE, base_url=BASE, headers=HEADERS, json={**SELECTION, **change})
            self.assertEqual(response.status_code, 403)

    def test_missing_or_forged_permission(self):
        for token in ("", "forged"):
            self.assertEqual(self.analyze(token).status_code, 403)

    def test_omitted_mode_or_token_cannot_use_pending_consent(self):
        token = self.issue()
        for extra in ({"mode": "manual"}, {"consent_token": token}):
            data = {"image": (io.BytesIO(IMAGE), "frame.jpg"), "provider": "gemini", **extra}
            response = self.client.post("/api/analyze", base_url=BASE, headers=HEADERS, data=data)
            self.assertEqual(response.status_code, 403)

    def test_legacy_scan_stays_local_with_pending_consent(self):
        token = self.issue()
        with patch.object(app.LOCAL_AI, "analyze_image", return_value='{"components":[]}') as local:
            response = self.client.post("/api/analyze", base_url=BASE, headers=HEADERS,
                                        data={"image": (io.BytesIO(IMAGE), "frame.jpg")})
            self.assertEqual(response.status_code, 200)
            local.assert_called_once()
        self.assertEqual(self.analyze(token).status_code, 503)

    def test_disabled_even_with_consent_and_replay_denied(self):
        token = self.issue()
        response = self.analyze(token)
        self.assertEqual(response.status_code, 503)
        self.assertIn("disabled", response.json["error"])
        self.assertEqual(self.analyze(token).status_code, 403)

    def test_image_substitution_burns_permission(self):
        token = self.issue()
        self.assertEqual(self.analyze(token, image=IMAGE.replace(b"s", b"x")).status_code, 403)
        self.assertEqual(self.analyze(token).status_code, 403)

    def test_other_session_cannot_consume_permission(self):
        token = self.issue()
        self.assertEqual(self.analyze(token, client=self.authenticated_client()).status_code, 403)
        self.assertEqual(self.analyze(token).status_code, 503)

    def test_provider_binding(self):
        token = self.store.issue("session", "gemini", DIGEST)
        self.assertFalse(self.store.consume("session", "other", IMAGE, token))
        self.assertFalse(self.store.consume("session", "gemini", IMAGE, token))

    def test_expiry_boundary(self):
        token = self.issue()
        self.now += 60
        self.assertEqual(self.analyze(token).status_code, 403)
        token = self.issue()
        self.now += 59
        self.assertEqual(self.analyze(token).status_code, 503)

    def test_new_selection_supersedes_prior_permission(self):
        old = self.issue()
        new = self.issue()
        self.assertEqual(self.analyze(old).status_code, 403)
        self.assertEqual(self.analyze(new).status_code, 503)

    def test_concurrent_replay(self):
        token = self.store.issue("session", "gemini", DIGEST)
        barrier = Barrier(8)

        def consume(_):
            barrier.wait(timeout=5)
            return self.store.consume("session", "gemini", IMAGE, token)

        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(sum(pool.map(consume, range(8))), 1)

    def test_automatic_or_ambiguous_requests_denied(self):
        token = self.issue()
        for mode in ("periodic", "automatic", ""):
            self.assertEqual(self.analyze(token, mode=mode).status_code, 403)
        self.assertEqual(self.analyze(token, periodic="true").status_code, 400)
        self.assertEqual(self.analyze(token, provider=["ollama", "gemini"]).status_code, 400)
        self.assertEqual(self.analyze(token, provider="other").status_code, 403)

    def test_relay_does_not_use_permission_or_infer(self):
        relay = app.FrameRelay()
        relay.clock = lambda: self.now
        self.enterContext(patch.object(app, "RELAY", relay))
        token = self.issue()
        phone = self.authenticated_client()
        for frame in (IMAGE, IMAGE.replace(b"s", b"x")):
            self.now += 1
            response = phone.post("/api/relay/frame", base_url=BASE, content_type="image/jpeg",
                                  headers={**HEADERS, "X-Relay-Session": "testphone"}, data=frame)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(self.client.get("/api/relay/frame", base_url=BASE).data, frame)
        self.assertEqual(self.analyze(token).status_code, 503)
