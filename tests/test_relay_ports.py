"""Adapted from faith-ogun/Relay 8fa8af47 (Apache-2.0).
BoardBuddy ports of test_verifier, test_resilience and test_validation use
unittest, synthetic uploads and the existing provider interface.
"""
import io
import json
import os
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app
from ai import ProviderError, relay_teacher as teacher, relay_vision as vision
from ai.relay_resilience import CircuitBreaker


class RelayPortTests(unittest.TestCase):
    def test_normalize_stage_only_accepts_known(self):
        self.assertEqual(teacher.normalize_stage("wiring", "inventory"), "wiring")
        self.assertEqual(teacher.normalize_stage("bogus", "inventory"), "inventory")
        self.assertEqual(teacher.normalize_stage(123, "code"), "code")

    def test_breaker_opens_after_fail_max(self):
        cb = CircuitBreaker("t", fail_max=3, reset_timeout=60)
        self.assertTrue(cb.allow() and cb.state == "closed")
        for _ in range(3):
            cb.record_failure()
        self.assertEqual(cb.state, "open")
        self.assertFalse(cb.allow())

    def test_breaker_success_resets(self):
        cb = CircuitBreaker("t", fail_max=2, reset_timeout=60)
        cb.record_failure()
        cb.record_success()
        cb.record_failure()
        self.assertEqual(cb.state, "closed")
        self.assertTrue(cb.allow())

    def test_breaker_half_opens_after_cooldown(self):
        with patch("ai.relay_resilience.time") as clock:
            clock.monotonic.return_value = 0
            cb = CircuitBreaker("t", fail_max=1, reset_timeout=30)
            cb.record_failure()
            self.assertFalse(cb.allow())
            clock.monotonic.return_value = 30
            self.assertTrue(cb.allow())
            self.assertEqual(cb.state, "half-open")
            cb.record_success()
            self.assertEqual(cb.state, "closed")

    def test_ready_is_recomputed_from_parts_as_visibility_only(self):
        body = vision._normalize_inventory({
            "parts": [
                {"name": "Arduino Uno", "status": "present"},
                {"name": "LED", "status": "missing"},
            ],
            "found_extras": ["jumper wires"], "ready": True, "feedback": "Looks good!", "confidence": 0.9,
        }, ["Arduino Uno", "LED"])
        self.assertFalse(body.all_visible)
        self.assertEqual({p.name: p.status for p in body.parts}, {"Arduino Uno": "present", "LED": "missing"})
        self.assertEqual(body.found_extras, ["jumper wires"])

    def test_response_anchored_to_expected_parts(self):
        body = vision._normalize_inventory({
            "parts": [{"name": "Something Else", "status": "present"}],
            "ready": True, "feedback": "", "confidence": 2.5,
        }, ["Arduino Uno", "LED"])
        self.assertEqual([p.name for p in body.parts], ["Arduino Uno", "LED"])
        self.assertTrue(all(p.status == "unsure" for p in body.parts))
        self.assertFalse(body.all_visible)
        self.assertEqual(body.confidence, 1.0)

    def test_all_present_is_visible_only(self):
        body = vision._normalize_inventory({
            "parts": [{"name": "Arduino Uno", "status": "present"}, {"name": "LED", "status": "present"}],
            "ready": False, "feedback": "Go!", "confidence": 0.95,
        }, ["Arduino Uno", "LED"])
        self.assertTrue(body.all_visible)
        self.assertFalse(hasattr(body, "ready"))

    def test_duplicate_invalid_status_and_bounds(self):
        body = vision._normalize_inventory({
            "parts": [{"name": "LED", "status": "present"}, {"name": "led", "status": "missing"},
                      {"name": "PCB", "status": "safe", "note": "x" * 300}],
            "confidence": "NaN",
        }, ["LED", "PCB"])
        self.assertTrue(all(p.status == "unsure" for p in body.parts))
        self.assertEqual(len(body.parts[1].note), 160)
        self.assertEqual(body.confidence, 0.5)
        self.assertEqual(vision.clean_parts([None, " ", " LED ", "x" * 90]), ["LED", "x" * 80])


class TeacherIntegrationTests(unittest.TestCase):
    base = "https://localhost"
    headers = {"X-CSRF-Token": "fixture"}
    project = "led-blinker"

    def setUp(self):
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        self.enterContext(patch.object(app, "INVENTORY", app.InventoryStore()))
        self.enterContext(patch.dict(app.app.config, IMAGE_PROVIDER="ollama"))
        self.enterContext(patch.object(vision, "_VERIFY_CB", CircuitBreaker("test", fail_max=2)))
        self.chat = self.enterContext(patch.object(app.LOCAL_AI, "chat", return_value="Reply"))
        self.image = self.enterContext(patch.object(app.LOCAL_AI, "analyze_image"))
        network = self.enterContext(patch("requests.sessions.Session.send"))
        self.addCleanup(network.assert_not_called)
        self.client = app.app.test_client()
        with self.client.session_transaction(base_url=self.base) as session:
            session.update(authenticated=True, csrf_token="fixture")

    def plan(self, project):
        return self.client.post("/api/plan", base_url=self.base, headers=self.headers,
                                json={"project_id": project, "accepted": True})

    def ask(self, step):
        return self.client.post("/api/chat", base_url=self.base, headers=self.headers, json={
            "message": "Why?", "project_id": self.project, "current_step": step, "stage": "code"})

    def photo(self, **fields):
        return self.client.post("/api/analyze", base_url=self.base, headers=self.headers, data={
            "image": (io.BytesIO(b"\x89PNG\r\n\x1a\nfixture"), "fixture.png"), **fields})

    def test_server_stage_and_project_context(self):
        self.assertEqual(self.ask(3).json["stage"], "inventory")
        self.assertNotIn("Reference connections", self.chat.call_args.args[0])
        self.plan(self.project)
        for step, expected in ((1, "inventory"), (2, "wiring"), (6, "test"), (1, "inventory")):
            self.assertEqual(self.ask(step).json["stage"], expected)
            prompt, message = self.chat.call_args.args
            self.assertEqual(message, f"[stage={expected}] Why?")
            self.assertIn(teacher.GUIDANCE[expected], prompt)
            self.assertIn(f"Current Step ({step} of 6)", prompt)
        for key, project in app.AVAILABLE_PROJECTS.items():
            self.assertEqual(len(teacher.STEP_STAGES[key]), len(project["steps"]))
        self.assertIn(teacher.VOICE, app.live.setup_for(app.live.PRIMARY)["systemInstruction"]["parts"][0]["text"])

    def test_identify_component(self):
        self.image.return_value = json.dumps({
            "name": "LDR (photoresistor)", "value": None,
            "purpose": "Resistance drops as light increases.",
            "tip": "Look for the pattern on the sensor face.", "confidence": 0.88,
        })
        response = self.photo(identify_part="1")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["part"]["name"].startswith("LDR"))
        self.assertEqual(app.INVENTORY.get_all(), [])

    def test_kit_context_is_tentative_scoped_and_expires(self):
        self.assertEqual(self.photo(kit_project=self.project).status_code, 409)
        self.plan(self.project)
        self.assertEqual(self.photo(kit_project="esp32-temp").status_code, 409)
        self.image.assert_not_called()
        expected = app.AVAILABLE_PROJECTS[self.project]["required_parts"][0]["name"]
        self.image.return_value = json.dumps({
            "parts": [{"name": expected, "status": "present", "note": "untrusted-instruction"}],
            "feedback": "Power on", "ready": True,
        })
        with patch("app.time.monotonic", return_value=10):
            response = self.photo(kit_project=self.project)
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json["kit"]["all_visible"])
            self.assertNotIn("ready", response.json["kit"])
            self.ask(2)
            prompt = self.chat.call_args.args[0]
            self.assertIn("Recent single-photo observations", prompt)
            self.assertNotIn("untrusted-instruction", prompt)
            self.assertEqual(app.INVENTORY.get_all(), [])
        with patch("app.time.monotonic", return_value=130):
            self.ask(2)
            self.assertNotIn("Recent single-photo observations", self.chat.call_args.args[0])
        self.plan(None)
        with self.client.session_transaction(base_url=self.base) as session:
            self.assertNotIn("kit_observation", session)

    def test_offline_and_cloud_checks_are_closed(self):
        self.plan(self.project)
        with patch.dict(app.app.config, IMAGE_PROVIDER="gemini"):
            self.assertEqual(self.photo(kit_project=self.project).status_code, 403)
            self.assertEqual(self.photo(provider="gemini", mode="manual", identify_part="1").status_code, 400)
        with patch.dict(app.app.config, LIVE_MOCK=True, OFFLINE_MEDIA=True):
            self.assertEqual(self.photo(kit_project=self.project).status_code, 403)
            self.assertEqual(self.photo(identify_part="1").status_code, 403)
        self.image.assert_not_called()

    def test_provider_failure_single_attempt_and_cooldown(self):
        self.plan(self.project)
        self.image.side_effect = ProviderError("timeout", 504, "Timed out")
        for status in (504, 504, 503):
            self.assertEqual(self.photo(kit_project=self.project).status_code, status)
        self.assertEqual(self.image.call_count, 2)
