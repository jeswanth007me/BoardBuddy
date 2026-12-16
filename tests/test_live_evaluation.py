"""Offline authorization and isolation tests. All outbound calls are replaced."""

import os
import secrets
import unittest
from datetime import datetime
from unittest.mock import patch

import requests

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))
import app
from ai import live


BASE = "https://localhost"
PATH = "/api/live/evaluation"
HEADERS = {"Origin": BASE, "X-CSRF-Token": "csrf"}
START = dict(action="start", microphone=True, eligible=True, camera=False,
             choice="primary", attempt="12994a4b-56a3-4417-92ce-3f13e21ffb11")
CHECK = dict(action="check", id=START["attempt"])


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.password = secrets.token_urlsafe(32)
        self.key = secrets.token_urlsafe(32)
        self.enterContext(patch.dict(os.environ, {
            "BOARDBUDDY_EVALUATOR_PASSWORD": self.password, "GEMINI_API_KEY": self.key,
            "BOARDBUDDY_LIVE_APPROVED": "1", "BOARDBUDDY_LIVE_REGION": "US",
            "BOARDBUDDY_LIVE_REVIEWED": "private-adult-professional-free-tier",
            "BOARDBUDDY_LIVE_ORIGIN": BASE, "BOARDBUDDY_LIVE_PRIMARY": live.PRIMARY,
            "BOARDBUDDY_LIVE_FALLBACK": live.FALLBACK,
        }))
        self.enterContext(patch.dict(app.app.config, LIVE_EVALUATION=True, LIVE_MOCK=False, DEBUG=False))
        self.enterContext(patch.object(app, "EVALUATION", live.Evaluation()))
        self.enterContext(patch.object(app, "LOGIN_FAILURES", {}))
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        self.post = self.enterContext(patch("requests.Session.post"))
        self.post.return_value.status_code = 200
        self.post.return_value.json.return_value = {"name": "auth_tokens/fixture"}
        network = self.enterContext(patch("requests.Session.send"))
        self.addCleanup(network.assert_not_called)
        self.client = self.student(True)

    def student(self, evaluator):
        client = app.app.test_client()
        with client.session_transaction(base_url=BASE) as session:
            session.update(authenticated=True, evaluator=evaluator, csrf_token="csrf")
        return client

    def request(self, data=START, client=None, headers=HEADERS):
        return (client or self.client).post(PATH, base_url=BASE, json=data, headers=headers)

    def test_off_and_misconfigured_never_provision(self):
        for settings in (dict(LIVE_EVALUATION=False), dict(LIVE_MOCK=True), dict(DEBUG=True)):
            with patch.dict(app.app.config, settings):
                self.assertEqual(self.request().status_code, 403)
        for name, value in [("APPROVED", "0"), ("REGION", "DE"), ("REGION", "ZZ"),
                            ("REVIEWED", ""), ("ORIGIN", "http://localhost"), ("PRIMARY", "unknown")]:
            with patch.dict(os.environ, {"BOARDBUDDY_LIVE_" + name: value}):
                self.assertEqual(self.request().status_code, 403)
        with patch.dict(os.environ, BOARDBUDDY_EVALUATOR_PASSWORD=" " * 24):
            self.assertEqual(self.request().status_code, 403)
        self.post.assert_not_called()

    def test_dedicated_login_and_camera_isolation(self):
        c = app.app.test_client()
        with c.session_transaction(base_url=BASE) as session:
            session["csrf_token"] = "csrf"
        for password, expected in [(app.app.config["BOARDBUDDY_PASSWORD"], 401), (self.password, 302)]:
            result = c.post("/login", base_url=BASE, data={"password": password}, headers=HEADERS)
            self.assertEqual(result.status_code, expected)
        page = c.get("/monitor", base_url=BASE)
        self.assertIn(b"live-evaluation.js", page.data)
        self.assertNotIn(b"monitor.js", page.data)
        self.assertIn("camera=()", page.headers["Permissions-Policy"])
        for secret in (self.key, self.password):
            self.assertNotIn(secret, page.text)
        for path in ("/camera", "/api/relay/frame", "/dashboard"):
            self.assertEqual(c.get(path, base_url=BASE).status_code, 403)
        for path in ("/api/relay/frame", "/api/analyze", "/api/cloud/image-consent", "/api/live/session"):
            self.assertEqual(self.client.post(path, base_url=BASE, headers=HEADERS).status_code, 403)
        self.post.assert_not_called()

    def test_login_origin_csrf_evaluator_and_explicit_choices(self):
        self.assertEqual(self.request(client=app.app.test_client()).status_code, 401)
        self.assertEqual(self.request(client=self.student(False)).status_code, 403)
        self.assertEqual(self.request(headers={}).status_code, 400)
        self.assertEqual(self.request(headers={**HEADERS, "Origin": "https://other.test"}).status_code, 403)
        for fields in ({"microphone": 1}, {"eligible": False}, {"camera": True}, {"choice": ["primary"]},
                       {"attempt": ""}, {"setup": {}}, {"model": live.PRIMARY}):
            self.assertEqual(self.request({**START, **fields}).status_code, 400)
        self.post.assert_not_called()

    def test_single_use_model_lock_and_lifetime(self):
        result = self.request()
        self.assertEqual(result.status_code, 200)
        self.assertIn("no-store", result.headers["Cache-Control"])
        self.assertNotIn(self.key, result.text)
        self.assertEqual(result.json["model"], live.PRIMARY)
        kwargs = self.post.call_args.kwargs
        self.assertFalse(kwargs["allow_redirects"])
        body = kwargs["json"]
        self.assertEqual(body["uses"], 1)
        self.assertEqual(datetime.fromisoformat(body["expireTime"]).timestamp() -
                         datetime.fromisoformat(body["newSessionExpireTime"]).timestamp(), 90)
        setup = body["bidiGenerateContentSetup"]
        self.assertEqual(result.json["setup"], setup)
        self.assertEqual(setup["model"], "models/gemini-4-live")
        self.assertEqual(setup["generationConfig"]["responseModalities"], ["AUDIO"])
        self.assertEqual(setup["sessionResumption"], {})
        self.assertIn("slidingWindow", setup["contextWindowCompression"])
        self.assertFalse(setup["realtimeInputConfig"]["automaticActivityDetection"]["disabled"])
        self.assertIn("Never claim completion", setup["systemInstruction"]["parts"][0]["text"])
        self.assertNotIn("auth_tokens/", repr(app.app.session_interface.sessions))

    def test_manual_fallback_only_and_session_isolation(self):
        self.assertEqual(self.request(dict(START, choice="fallback")).json["model"], live.FALLBACK)
        other = self.student(True)
        self.assertFalse(self.request(CHECK, other).json["active"])
        self.request(dict(CHECK, action="stop"), other)
        self.assertTrue(self.request(CHECK).json["active"])
        self.request(dict(CHECK, action="stop"))
        self.assertFalse(self.request(CHECK).json["active"])
        self.assertEqual(self.request().status_code, 429)
        self.post.assert_called_once()

    def test_expiration_and_logout(self):
        with patch.object(live.time, "monotonic", return_value=100):
            self.assertEqual(self.request().status_code, 200)
        with patch.object(live.time, "monotonic", return_value=221):
            self.assertFalse(self.request(CHECK).json["active"])
            self.assertEqual(self.request().status_code, 200)
            self.client.post("/logout", base_url=BASE, headers=HEADERS)
            self.assertIsNone(app.EVALUATION.active)
            self.assertEqual(self.request(CHECK).status_code, 401)

    def test_quota_does_not_trigger_fallback_or_retry(self):
        self.post.return_value.status_code = 429
        self.assertEqual(self.request().status_code, 429)
        self.assertEqual(self.request().status_code, 429)
        self.post.assert_called_once()

    def test_provider_failure_and_malformed_credentials_are_redacted(self):
        for error in (requests.Timeout(self.key), None):
            with patch.object(app, "EVALUATION", live.Evaluation()):
                self.post.side_effect = error
                self.post.return_value.json.return_value = {"name": self.key}
                result = self.request()
                self.assertEqual(result.status_code, 502)
                self.assertNotIn(self.key, result.text)
