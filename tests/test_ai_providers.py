import base64
import io
import json
import os
import secrets
import threading
import unittest
from unittest.mock import patch

import requests

from ai import ProviderError
from ai.gemini import GeminiProvider
from ai.ollama import OllamaProvider

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.post = self.enterContext(patch("requests.post"))
        self.response = self.post.return_value
        self.response.status_code = 200
        self.enterContext(patch.dict(os.environ, {
            "GEMINI_API_KEY": "mock-only",
            "BOARDBUDDY_AI_PROVIDER": "gemini",
            "BOARDBUDDY_CLOUD_IMAGES": "true",
        }))
        os.environ.pop("BOARDBUDDY_GEMINI_MODEL", None)
        self.gemini = GeminiProvider()
        self.lock = threading.Lock()
        self.ollama = OllamaProvider("local", "http://localhost:11434", self.lock)

    def answer(self, *parts, reason="STOP"):
        self.response.json.return_value = {
            "candidates": [{"finishReason": reason, "content": {"parts": list(parts)}}]
        }

    def test_chat_payload_and_text_parts(self):
        self.answer({"thought": True, "text": "internal"}, {"text": "Step "}, {"text": "one"})
        self.assertEqual(self.gemini.chat("context", "question"), "Step one")
        self.post.assert_called_once()
        url, = self.post.call_args.args
        self.assertEqual(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent")
        kwargs = self.post.call_args.kwargs
        self.assertFalse(kwargs["allow_redirects"])
        self.assertEqual(kwargs["headers"], {"x-goog-api-key": "mock-only"})
        self.assertEqual(kwargs["timeout"], (3, 25))
        body = kwargs["json"]
        self.assertEqual(body["systemInstruction"]["parts"], [{"text": "context"}])
        self.assertEqual(body["contents"], [{"role": "user", "parts": [{"text": "question"}]}])
        self.assertNotIn("mock-only", json.dumps(body))

    def test_image_contract_and_confirmation(self):
        self.answer({"text": json.dumps({"components": [{
            "name": "LED", "evidence": "visible leads", "uncertainty": "unknown rating",
            "confirmed": True,
        }]})})
        text = self.gemini.analyze_image(b"fixture", "image/webp", "identify")
        self.assertFalse(app.parse_components(text)[0]["confirmed"])
        body = self.post.call_args.kwargs["json"]
        prompt, image = body["contents"][0]["parts"]
        self.assertEqual(prompt, {"text": "identify"})
        self.assertEqual(image["inlineData"]["mimeType"], "image/webp")
        self.assertEqual(base64.b64decode(image["inlineData"]["data"]), b"fixture")
        config = body["generationConfig"]
        self.assertEqual(config["responseMimeType"], "application/json")
        self.assertEqual(config["responseJsonSchema"]["required"], ["components"])

    def test_model_override(self):
        os.environ["BOARDBUDDY_GEMINI_MODEL"] = "test-model"
        self.answer({"text": "ok"})
        GeminiProvider().chat("context", "question")
        self.assertTrue(self.post.call_args.args[0].endswith("/test-model:generateContent"))

    def test_invalid_model(self):
        os.environ["BOARDBUDDY_GEMINI_MODEL"] = "../other?param"
        with self.assertRaises(ProviderError):
            GeminiProvider()
        self.post.assert_not_called()

    def test_missing_key(self):
        del os.environ["GEMINI_API_KEY"]
        with self.assertRaises(ProviderError):
            GeminiProvider()
        self.post.assert_not_called()

    def test_incomplete_answer(self):
        for reason in ("SAFETY", "MAX_TOKENS"):
            self.answer({"text": "partial"}, reason=reason)
            with self.assertRaises(ProviderError) as error:
                self.gemini.chat("context", "question")
            self.assertEqual(error.exception.code, "incomplete")

    def test_bad_candidate(self):
        for payload in (None, {}, {"candidates": []}, {"candidates": [None]}):
            self.response.json.return_value = payload
            with self.assertRaises(ProviderError) as error:
                self.gemini.chat("context", "question")
            self.assertEqual(error.exception.code, "malformed_response")

    def test_invalid_text(self):
        for part in (None, {}, {"text": 5}, {"text": " "}, {"thought": True, "text": "hidden"}):
            self.answer(part)
            with self.assertRaises(ProviderError):
                self.gemini.chat("context", "question")

    def test_invalid_image_output(self):
        for text in ("bad json", "[]", '{"components":null}'):
            self.answer({"text": text})
            with self.assertRaises(ProviderError) as error:
                self.gemini.analyze_image(b"fixture", "image/png", "identify")
            self.assertEqual(error.exception.status, 502)

    def check_failure(self, code, status):
        for provider in (self.gemini, self.ollama):
            with self.subTest(provider=type(provider).__name__):
                self.post.reset_mock()
                with self.assertRaises(ProviderError) as error:
                    provider.analyze_image(b"fixture", "image/png", "identify")
                self.assertEqual((error.exception.code, error.exception.status), (code, status))
                self.assertNotIn("mock-only", str(error.exception))
                self.assertFalse(self.lock.locked())
                self.post.assert_called_once()

    def test_timeout(self):
        self.post.side_effect = requests.ConnectTimeout("mock-only")
        self.check_failure("timeout", 504)

    def test_rate_limit(self):
        self.response.status_code = 429
        self.check_failure("rate_limited", 429)

    def test_overload(self):
        self.response.status_code = 503
        self.check_failure("unavailable", 503)

    def test_redirect_rejected(self):
        self.response.status_code = 307
        self.check_failure("http_error", 502)

    def test_malformed_http_json(self):
        self.response.json.side_effect = ValueError("mock-only")
        self.check_failure("malformed_response", 502)

    def test_lock_reusable_after_bad_response(self):
        self.response.json.return_value = {"message": {"content": None}}
        with self.assertRaises(ProviderError):
            self.ollama.chat("context", "question")
        self.response.json.return_value = {"message": {"content": "ok"}}
        self.assertEqual(self.ollama.chat("context", "question"), "ok")
        self.assertFalse(self.lock.locked())

    def test_application_routes_stay_local(self):
        client = app.app.test_client()
        base = "https://localhost"
        with client.session_transaction(base_url=base) as session:
            session["authenticated"] = True
            session["csrf_token"] = "test-token"
        headers = {"X-CSRF-Token": "test-token"}
        self.response.json.return_value = {"message": {"content": '{"components":[]}'}}
        image = (io.BytesIO(b"\x89PNG\r\n\x1a\nfixture"), "test.png")
        scan = client.post("/api/analyze", data={"image": image}, headers=headers, base_url=base)
        chat = client.post("/api/chat", json={"message": "Help"}, headers=headers, base_url=base)
        self.assertEqual((scan.status_code, chat.status_code), (200, 200))
        self.assertEqual([call.args[0] for call in self.post.call_args_list],
                         ["http://localhost:11434/api/chat"] * 2)
