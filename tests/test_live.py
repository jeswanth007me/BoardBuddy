"""Only session control metadata can pass between Studio and Flask."""

import os
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app


BASE = "https://localhost"
PATH = "/api/live/session"
START = {"action": "start", "microphone": True, "camera": False}
HEADERS = {"X-CSRF-Token": "fixture"}


class LiveTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(app.app.config, LIVE_MOCK=True))
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        outbound = self.enterContext(patch("requests.sessions.Session.send"))
        self.addCleanup(outbound.assert_not_called)
        self.client = self.student()

    def student(self):
        client = app.app.test_client()
        with client.session_transaction(base_url=BASE) as session:
            session.update(authenticated=True, csrf_token="fixture")
        return client

    def post(self, data, client=None):
        return (client or self.client).post(PATH, base_url=BASE, headers=HEADERS, json=data)

    def test_disabled_even_with_provider_key(self):
        with patch.dict(os.environ, GEMINI_API_KEY="never-expose-fixture"):
            for enabled in (False, True):
                with patch.dict(app.app.config, LIVE_MOCK=enabled):
                    html = self.client.get("/monitor", base_url=BASE).data
                    response = self.post(START)
                    self.assertEqual(response.status_code, 200 if enabled else 403)
                    self.assertEqual(b"live-session.js" in html, enabled)
                    self.assertNotIn(b"never-expose-fixture", html + response.data)
                    if enabled:
                        self.assertEqual(response.json["transport"], "mock")
                        self.assertEqual(set(response.json), {"model", "id", "seconds", "camera",
                                                              "microphone", "transport"})

    def test_session_and_csrf_required(self):
        self.assertEqual(self.post(START, app.app.test_client()).status_code, 401)
        self.assertEqual(self.client.post(PATH, base_url=BASE, json=START).status_code, 400)
        grant = self.post(START).json
        for action in ("check", "remove_camera", "stop"):
            self.assertEqual(self.post({"action": action, "id": grant["id"]}, self.student()).status_code, 403)

    def test_explicit_choices_and_no_media_or_provider_override(self):
        for data in ([], {"action": "start", "microphone": True}, {**START, "microphone": 1},
                     {**START, "microphone": False}, {**START, "camera": "yes"},
                     {**START, "provider": "gemini"}, {**START, "audio": "bytes"}):
            self.assertEqual(self.post(data).status_code, 400)
        self.assertFalse(self.post(START).json["camera"])

    def test_revocation_and_reconnect(self):
        grant = self.post({**START, "camera": True}).json
        self.assertTrue(grant["camera"])
        self.assertEqual(self.post(START).status_code, 409)
        key = {"id": grant["id"]}
        self.assertFalse(self.post(dict(key, action="remove_camera")).json["camera"])
        self.assertFalse(self.post(dict(key, action="check")).json["camera"])
        self.assertFalse(self.post(dict(key, action="stop")).json["active"])
        self.assertNotEqual(self.post(START).json["id"], grant["id"])
        self.assertEqual(self.post(dict(key, action="stop")).status_code, 403)

    def test_expiry_and_logout(self):
        with patch.object(app.time, "monotonic", return_value=1):
            grant = self.post(START).json
        check = {"action": "check", "id": grant["id"]}
        with patch.object(app.time, "monotonic", return_value=122):
            self.assertEqual(self.post(check).status_code, 403)
        self.client.post("/logout", base_url=BASE, headers=HEADERS)
        self.assertEqual(self.post(check).status_code, 401)


class EvaluationProviderTests(unittest.TestCase):
    def test_preflight_requires_isolation_and_absent_credentials(self):
        config = {"LIVE_EVALUATION": True, "LIVE_PREFLIGHT": True}
        with patch.dict(os.environ, clear=True, BOARDBUDDY_LIVE_REGION="IN",
                        BOARDBUDDY_LIVE_ORIGIN=BASE,
                        BOARDBUDDY_EVALUATOR_PASSWORD=secrets.token_urlsafe(32)):
            self.assertTrue(app.live.configured(config))
            for invalid in (dict(LIVE_EVALUATION=False), dict(DEBUG=True),
                            dict(LIVE_MOCK=True), dict(LIVE_PREFLIGHT=False)):
                self.assertFalse(app.live.configured({**config, **invalid}))
            for field in ("GEMINI_API_KEY", "BOARDBUDDY_LIVE_APPROVED"):
                with patch.dict(os.environ, {field: "1"}):
                    self.assertFalse(app.live.configured(config))

    @patch.dict(os.environ, GEMINI_API_KEY="private-fixture")
    @patch("requests.Session.post")
    def test_only_status_and_category_survive_provider_failures(self, post):
        post.return_value.json.side_effect = ValueError("private-fixture")
        for status, category in ((401, "auth"), (403, "auth"), (400, "request"),
                                 (429, "quota"), (503, "unavailable"), (302, "response"),
                                 (200, "response"), (None, "transport")):
            with self.subTest(status=status):
                post.reset_mock()
                post.return_value.status_code = status
                post.side_effect = None if status else app.live.requests.Timeout("private-fixture")
                with self.assertRaises(app.live.GrantError) as caught:
                    app.live.issue(app.live.setup_for(app.live.PRIMARY))
                error = caught.exception
                self.assertEqual(error.args, (429 if status == 429 else 502,))
                self.assertEqual(error.category, "provider_" + category)
                self.assertEqual(error.provider_status, status)
                self.assertNotIn("private-fixture", repr(error))
                post.assert_called_once()
