"""Hosted Studio must work without Ollama, billing or live network tests."""
import hashlib
import io
import os
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))
import app
from ai.consent import ImageConsents

BASE = "https://localhost"


class HostedTests(unittest.TestCase):
    def setUp(self):
        self.password = secrets.token_urlsafe(24)
        self.enterContext(patch.dict(app.app.config, HOSTED=True, IMAGE_PROVIDER="gemini",
                                     TEACHER_VISION=False, LIVE_EVALUATION=False, LIVE_MOCK=False,
                                     OFFLINE_MEDIA=False, DEBUG=False))
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.enterContext(patch.object(app, "LOGIN_FAILURES", {}))
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        self.enterContext(patch.object(app, "IMAGE_CONSENTS", ImageConsents()))
        self.local = self.enterContext(patch.object(app, "LOCAL_AI"))
        self.provider = self.enterContext(patch.object(app, "GeminiProvider"))
        self.provider.return_value.model = "mock-model"
        transport = self.enterContext(patch("requests.sessions.Session.send"))
        self.addCleanup(transport.assert_not_called)
        self.addCleanup(self.local.chat.assert_not_called)
        self.addCleanup(self.local.analyze_image.assert_not_called)
        self.client = app.app.test_client()

    def approve(self):
        os.environ.update(BOARDBUDDY_DEMO_APPROVED="private-adult-professional-free-tier",
                          BOARDBUDDY_DEMO_REGION="IN", BOARDBUDDY_DEMO_HOST_REGION="US",
                          BOARDBUDDY_EVALUATOR_PASSWORD=self.password,
                          BOARDBUDDY_CHAT_APPROVED="manual-gemini",
                          GEMINI_API_KEY=secrets.token_hex(16))

    def headers(self):
        with self.client.session_transaction(base_url=BASE) as session:
            return {"X-CSRF-Token": session["csrf_token"]}

    def login(self, password, consent=False):
        self.client.get("/login", base_url=BASE)
        data = dict(password=password, csrf_token=self.headers()["X-CSRF-Token"])
        if consent:
            data["demo_consent"] = "yes"
        return self.client.post("/login", data=data, base_url=BASE).status_code

    def chat(self):
        return self.client.post("/api/chat", base_url=BASE, headers=self.headers(), json={"message": "LED?"})

    def test_public_landing_and_locked_workspace_never_infer(self):
        self.assertEqual(self.client.get("/", base_url=BASE).status_code, 200)
        self.assertEqual(self.client.get("/monitor", base_url=BASE).status_code, 302)
        self.assertEqual(self.client.post("/api/chat", base_url=BASE, json={}).status_code, 401)
        self.assertEqual(self.login(app.app.config["BOARDBUDDY_PASSWORD"]), 302)
        self.assertEqual(self.client.get("/api/health", base_url=BASE).json["chat_provider"], "disabled")
        self.assertEqual(self.chat().status_code, 403)
        self.assertEqual(self.client.post("/api/analyze", base_url=BASE, headers=self.headers(),
                                          data={"image": (io.BytesIO(b"test"), "fixture.jpg")}).status_code, 403)
        self.approve()
        self.assertEqual(self.chat().status_code, 403)
        self.provider.assert_not_called()

    def test_demo_requires_dedicated_password_consent_and_current_authorization(self):
        self.approve()
        self.assertEqual(self.login(app.app.config["BOARDBUDDY_PASSWORD"], True), 401)
        self.assertEqual(self.login(self.password), 401)
        self.assertEqual(self.login(self.password, True), 302)
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn("Private Gemini chat", page.text)
        self.assertNotIn(os.environ["GEMINI_API_KEY"], page.text)
        self.assertNotIn(self.password, page.text)
        self.assertEqual(self.client.post("/api/chat", base_url=BASE, json={"message": "LED?"}).status_code, 400)
        for key in ("DEMO_APPROVED", "DEMO_REGION", "DEMO_HOST_REGION", "CHAT_APPROVED"):
            with patch.dict(os.environ, {"BOARDBUDDY_" + key: "invalid"}):
                self.assertEqual(self.chat().status_code, 403)
        with app.GEMINI_INFERENCE_LOCK:
            self.assertEqual(self.chat().status_code, 429)
        self.provider.assert_not_called()
        self.provider.return_value.chat.return_value = "Mock answer"
        response = self.chat()
        self.assertEqual(response.json["reply"], "Mock answer")
        self.assertEqual(response.json["model"], "mock-model")
        self.provider.return_value.chat.assert_called_once()
        self.provider.return_value.chat.side_effect = app.ProviderError("quota", 429, "Quota")
        self.assertEqual(self.chat().status_code, 429)
        self.assertEqual(self.provider.return_value.chat.call_count, 2)

    def test_image_only_demo_requires_separate_grant_without_chat(self):
        self.approve()
        os.environ.pop("BOARDBUDDY_CHAT_APPROVED")
        self.assertEqual(self.login(self.password, True), 302)
        self.assertEqual(self.chat().status_code, 403)
        image = b"RIFF1234WEBPfixture"
        def issue():
            return self.client.post("/api/cloud/image-consent", base_url=BASE, headers=self.headers(),
                                    json=dict(mode="manual", provider="gemini", consent=True,
                                              image_sha256=hashlib.sha256(image).hexdigest(),
                                              send_teacher_image=True))
        self.assertEqual(issue().status_code, 400)
        app.app.config["TEACHER_VISION"] = True
        token = issue().json["consent_token"]
        def send():
            return self.client.post("/api/analyze", base_url=BASE, headers=self.headers(),
                                    data=dict(provider="gemini", mode="manual", consent_token=token,
                                              send_teacher_image="1", image=(io.BytesIO(image), "selection")))
        self.provider.return_value.analyze_image.return_value = '{"components":[]}'
        self.assertEqual(send().json["components"], [])
        self.assertEqual(send().status_code, 403)
        self.provider.return_value.analyze_image.assert_called_once()
