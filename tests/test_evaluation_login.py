import hashlib
import os
import re
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))
import app
from ai import live


ORIGIN = "https://sample-5081.app.github.dev"
BASE = "https://localhost:5081"


class EvaluationLoginTests(unittest.TestCase):
    def setUp(self):
        self.ticket = secrets.token_urlsafe(32)
        self.password = secrets.token_urlsafe(32)
        self.ticket_hash = hashlib.sha256(self.ticket.encode("ascii")).hexdigest()
        self.enterContext(patch.dict(os.environ, {
            "BOARDBUDDY_EVALUATOR_PASSWORD": self.password,
            "GEMINI_API_KEY": secrets.token_urlsafe(32),
            "BOARDBUDDY_LIVE_APPROVED": "1",
            "BOARDBUDDY_LIVE_REVIEWED": "private-adult-professional-free-tier",
            "BOARDBUDDY_LIVE_VIDEO_APPROVED": "one-private-av-session",
            "BOARDBUDDY_LIVE_REGION": "US",
            "BOARDBUDDY_LIVE_ORIGIN": ORIGIN,
            "BOARDBUDDY_LIVE_PRIMARY": live.PRIMARY,
            "BOARDBUDDY_LIVE_FALLBACK": live.FALLBACK,
            "BOARDBUDDY_LIVE_CHOICE": "primary",
            "BOARDBUDDY_LIVE_NO_RESUME": "1",
            "BOARDBUDDY_LIVE_CODESPACES": "1",
            "BOARDBUDDY_LIVE_LINK_LOGIN": "1",
            "BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH": self.ticket_hash,
            "CODESPACE_NAME": "sample",
        }))
        self.enterContext(patch.dict(app.app.config, {
            "HOSTED": False,
            "LIVE_EVALUATION": True,
            "LIVE_MULTIMODAL": True,
            "LIVE_PREFLIGHT": False,
            "LIVE_MOCK": False,
            "OFFLINE_MEDIA": False,
            "DEBUG": False,
            "LIVE_LINK_LOGIN": True,
            "BOARDBUDDY_PASSWORD": "internal-password-not-used",
        }))
        self.enterContext(patch.object(app, "LIVE_LOGIN", app.EvaluationLogin(self.ticket_hash)))
        self.enterContext(patch.object(app, "LOGIN_FAILURES", {}))
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))

    def headers(self, csrf):
        return {
            "Origin": "http://localhost:5081",
            "X-CSRF-Token": csrf,
            "X-Forwarded-Host": ORIGIN[8:],
            "X-Forwarded-Proto": "https",
            "Sec-Fetch-Site": "same-origin",
            "Referer": ORIGIN + "/login",
        }

    def csrf(self, response):
        match = re.search(rb'<meta name="csrf-token" content="([^"]+)"', response.data)
        if match is None:
            match = re.search(rb'name="csrf_token" value="([^"]+)"', response.data)
        return match[1].decode()

    def test_one_use_link_authenticates_evaluator_without_password_form(self):
        client = app.app.test_client()
        page = client.get("/login", base_url=BASE)
        self.assertEqual(page.status_code, 200)
        self.assertIn(b"evaluation-login.js", page.data)
        self.assertNotIn(b'name="password"', page.data)
        self.assertEqual(page.headers["Cache-Control"], "no-store")
        self.assertEqual(page.headers["Referrer-Policy"], "same-origin")

        response = client.post(
            "/api/evaluation/login", base_url=BASE, json={"ticket": self.ticket},
            headers=self.headers(self.csrf(page)),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"next": "/monitor"})
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        with client.session_transaction(base_url=BASE) as session:
            self.assertTrue(session["authenticated"])
            self.assertTrue(session["evaluator"])
        self.assertEqual(client.get("/monitor", base_url=BASE).status_code, 200)

        second = app.app.test_client()
        second_page = second.get("/login", base_url=BASE)
        rejected = second.post(
            "/api/evaluation/login", base_url=BASE, json={"ticket": self.ticket},
            headers=self.headers(self.csrf(second_page)),
        )
        self.assertEqual(rejected.status_code, 401)

    def test_invalid_csrf_does_not_consume_ticket(self):
        client = app.app.test_client()
        page = client.get("/login", base_url=BASE)
        response = client.post(
            "/api/evaluation/login", base_url=BASE, json={"ticket": self.ticket},
            headers=self.headers("wrong"),
        )
        self.assertEqual(response.status_code, 400)
        self.assertTrue(app.LIVE_LOGIN.available())

    def test_wrong_forwarded_origin_does_not_consume_ticket(self):
        client = app.app.test_client()
        page = client.get("/login", base_url=BASE)
        headers = self.headers(self.csrf(page))
        headers["X-Forwarded-Host"] = "attacker.example"
        response = client.post(
            "/api/evaluation/login", base_url=BASE, json={"ticket": self.ticket},
            headers=headers,
        )
        self.assertEqual(response.status_code, 403)
        self.assertTrue(app.LIVE_LOGIN.available())

    def test_launcher_mode_blocks_password_post_and_is_reversible(self):
        client = app.app.test_client()
        page = client.get("/login", base_url=BASE)
        blocked = client.post("/login", base_url=BASE, data={
            "csrf_token": self.csrf(page), "password": self.password,
        })
        self.assertEqual(blocked.status_code, 403)
        self.assertNotIn(b'name="password"', blocked.data)

        with patch.dict(app.app.config, LIVE_LINK_LOGIN=False):
            fallback_client = app.app.test_client()
            fallback = fallback_client.get("/login", base_url=BASE)
            self.assertIn(b'name="password"', fallback.data)
            accepted = fallback_client.post("/login", base_url=BASE, data={
                "csrf_token": self.csrf(fallback), "password": self.password,
            })
            self.assertEqual(accepted.status_code, 302)

    def test_ticket_is_single_use_and_expires(self):
        now = [10.0]
        state = app.EvaluationLogin(self.ticket_hash, lifetime=5, clock=lambda: now[0])
        self.assertTrue(state.available())
        self.assertFalse(state.consume(secrets.token_urlsafe(32)))
        self.assertTrue(state.consume(self.ticket))
        self.assertFalse(state.available())
        self.assertFalse(state.consume(self.ticket))

        expiring = app.EvaluationLogin(self.ticket_hash, lifetime=5, clock=lambda: now[0])
        now[0] = 16.0
        self.assertFalse(expiring.available())
        self.assertFalse(expiring.consume(self.ticket))


if __name__ == "__main__":
    unittest.main()
