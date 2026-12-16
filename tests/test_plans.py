"""Student selection, acceptance and teacher context. No provider traffic."""

import os
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app


BASE = "https://localhost"
ACCEPT = {"project_id": "led-blinker", "accepted": True}


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(app.app.session_interface, "sessions", {}))
        self.enterContext(patch.object(app, "INVENTORY", app.InventoryStore()))
        self.chat = self.enterContext(patch.object(app.LOCAL_AI, "chat", return_value="Let's explore."))
        transport = self.enterContext(patch("requests.sessions.Session.send"))
        self.addCleanup(transport.assert_not_called)
        self.client = self.student()

    def student(self):
        client = app.app.test_client()
        with client.session_transaction(base_url=BASE) as session:
            session.update(authenticated=True, csrf_token="test")
        return client

    def post(self, data, path="/api/plan"):
        return self.client.post(path, base_url=BASE, json=data, headers={"X-CSRF-Token": "test"})

    def plan(self):
        return self.client.get("/api/plan", base_url=BASE).json

    def test_authentication_and_csrf(self):
        anonymous = app.app.test_client()
        self.assertEqual(anonymous.get("/api/plan", base_url=BASE).status_code, 401)
        self.assertEqual(anonymous.post("/api/plan", base_url=BASE, json=ACCEPT).status_code, 401)
        self.assertEqual(self.client.post("/api/plan", base_url=BASE, json=ACCEPT).status_code, 400)
        self.assertIsNone(self.plan()["active_project_id"])

    def test_summary_until_acceptance(self):
        plan = self.plan()
        self.assertIsNone(plan["active_project_id"])
        self.assertEqual(len(plan["projects"]), 3)
        for p in plan["projects"]:
            self.assertEqual(set(p), {"id", "title", "difficulty", "summary", "required_parts"})

    def test_explicit_boolean_required(self):
        for data in ({"project_id": "led-blinker"}, {"accepted": True}, ["invalid"],
                     {**ACCEPT, "accepted": 1}, {**ACCEPT, "accepted": "true"}, {**ACCEPT, "accepted": False}):
            self.assertEqual(self.post(data).status_code, 400)
        self.assertIsNone(self.plan()["active_project_id"])

    def test_only_accepted_plan_has_details_and_only_in_this_session(self):
        self.assertEqual(self.post(ACCEPT).status_code, 200)
        plan = self.plan()
        self.assertEqual(plan["active_project_id"], "led-blinker")
        for p in plan["projects"]:
            for key in ("steps", "circuit_guide", "safety_checks"):
                self.assertEqual(key in p, p["id"] == "led-blinker")
        other = self.student().get("/api/plan", base_url=BASE).json
        self.assertIsNone(other["active_project_id"])
        self.assertFalse(any("steps" in p for p in other["projects"]))

    def test_withheld_and_unknown_projects(self):
        for path in ("/api/projects", "/api/plan"):
            self.assertNotIn(b"transistor-driver", self.client.get(path, base_url=BASE).data)
        for project_id in ("transistor-driver", "invalid", ["led-blinker"]):
            self.assertEqual(self.post({**ACCEPT, "project_id": project_id}).status_code, 404)
            self.assertEqual(self.post({"project_id": project_id, "message": "Next?"}, "/api/chat").status_code, 404)
        self.chat.assert_not_called()

    def test_no_project_chat(self):
        for fields in ({}, {"project_id": None, "current_step": 4}):
            reply = self.post({"message": "What can I learn?", **fields}, "/api/chat").json
            self.assertIsNone(reply["project_id"])
            self.assertIsNone(reply["current_step"])
            prompt = self.chat.call_args.args[0]
            self.assertIn("No accepted experiment", prompt)
            self.assertIn("Do not recommend experiments", prompt)
            self.assertNotIn("Current Step", prompt)
            self.assertNotIn("Gemma", prompt)
            for project in app.PROJECTS_CATALOG:
                self.assertNotIn(project["title"], prompt)

    def test_chat_cannot_accept_or_switch_plan(self):
        self.post(ACCEPT)
        self.post({"project_id": "ldr-sensor", "message": "Help", "accepted": True}, "/api/chat")
        prompt = self.chat.call_args.args[0]
        self.assertIn("Discussion topic only", prompt)
        self.assertNotIn("Reference connections", prompt)
        self.assertNotIn("Current Step", prompt)
        self.assertEqual(self.plan()["active_project_id"], "led-blinker")

    def test_leave_plan_preserves_confirmed_parts_and_removes_context(self):
        self.post({"name": "LED", "confirmed": True}, "/api/inventory")
        inventory = app.INVENTORY.get_all()
        self.assertTrue(inventory[0]["confirmed"])
        self.post(ACCEPT)
        message = {"message": "Help", "project_id": "led-blinker"}
        self.post(message, "/api/chat")
        prompt = self.chat.call_args.args[0]
        self.assertIn("Current Step (1 of", prompt)
        self.assertIn("Reference connections", prompt)
        self.assertNotIn("Verified Pin Connections", prompt)
        self.assertIsNone(self.post({"project_id": None}).json["active_project_id"])
        self.post(message, "/api/chat")
        self.assertNotIn("Current Step", self.chat.call_args.args[0])
        self.assertEqual(app.INVENTORY.get_all(), inventory)

    def test_initial_pages_hide_guides_and_netlists(self):
        home = self.client.get("/", base_url=BASE).get_data(as_text=True)
        monitor = self.client.get("/monitor", base_url=BASE).get_data(as_text=True)
        self.assertRegex(home, r'id="active-project-section"[^>]* hidden')
        self.assertIn('<details class="circuit-table-wrap" id="reference-netlist">', home)
        self.assertIn('id="accepted-plan" hidden', monitor)
        self.assertIn('id="experiment-prompts" hidden', monitor)
        self.assertIn('<details id="monitor-netlist">', monitor)
        self.assertIn("I’m BoardBuddy", monitor)
        for html in (home, monitor):
            self.assertNotIn("ESP32", html)
            self.assertNotIn("DHT22", html)

    def test_intention_requires_login_and_csrf(self):
        anonymous = app.app.test_client()
        path = "/api/intention"
        for page in ("/welcome", "/dashboard"):
            self.assertEqual(anonymous.get(page, base_url=BASE).status_code, 302)
        self.assertEqual(anonymous.get(path, base_url=BASE).status_code, 401)
        data = {"mode": "discover"}
        self.assertEqual(anonymous.post(path, base_url=BASE, json=data).status_code, 401)
        self.assertEqual(self.client.post(path, base_url=BASE, json=data).status_code, 400)
        self.assertEqual(self.client.get(path, base_url=BASE).json, {})

    def test_invalid_mode_or_draft_does_not_change_selection(self):
        path = "/api/intention"
        self.post({"mode": "discover"}, path)
        for data in ([], {}, {"mode": []}, {"mode": "auto"}, {"mode": "idea", "idea": " "},
                     {"mode": "idea", "idea": "x" * 501}, {"mode": "idea", "idea": "x", "equipment": []},
                     {"mode": "cookbook", "title": "Lab", "instructions": "x" * 8001},
                     {"mode": "cookbook", "instructions": "lab"}, {"mode": "discover", **ACCEPT}):
            self.assertEqual(self.post(data, path).status_code, 400)
        self.assertEqual(self.client.get(path, base_url=BASE).json, {"mode": "discover"})

    def test_welcome_navigation_and_isolated_drafts(self):
        def page(path):
            return self.client.get(path, base_url=BASE).get_data(as_text=True)

        self.assertIn('id="welcome-choices"', page("/"))
        self.assertNotIn('id="welcome-choices"', page("/dashboard"))
        path = "/api/intention"
        idea = {"mode": "idea", "idea": "A light that blinks", "equipment": "LED", "requirements": "Portable"}
        self.assertEqual(self.post(idea, path).json, idea)
        self.assertEqual(self.plan()["intention"]["matches"], ["led-blinker"])
        self.assertNotIn('id="welcome-choices"', page("/"))
        self.assertFalse(app.INVENTORY.get_all())
        book = {"mode": "cookbook", "title": "My lab", "instructions": "First line\n  Second line"}
        self.post(book, path)
        for url in ("/dashboard", "/monitor"):
            self.assertIn("My lab", page(url))
            self.assertNotIn("Second line", page(url))
        self.post({"mode": "discover"}, path)
        self.assertEqual(self.client.get(path, base_url=BASE).json, {**idea, **book, "mode": "discover"})
        self.assertIn("Second line", page("/welcome"))
        self.assertIsNone(self.plan()["active_project_id"])
        other = self.student()
        self.assertEqual(other.get(path, base_url=BASE).json, {})
        self.assertNotIn(b"My lab", other.get("/welcome", base_url=BASE).data)

    def test_untrusted_drafts_are_plain_text_only(self):
        payload = '"></textarea><script>alert(1)</script>'
        for data in ({"mode": "idea", "idea": payload},
                     {"mode": "cookbook", "title": payload, "instructions": payload}):
            self.assertEqual(self.post(data, "/api/intention").status_code, 200)
            self.assertEqual(self.plan()["intention"]["matches"], [])
            for url in ("/welcome", "/dashboard", "/monitor"):
                html = self.client.get(url, base_url=BASE).get_data(as_text=True)
                self.assertNotIn(payload, html)
                self.assertIn("&lt;script&gt;", html)
        self.post({"message": "Hello"}, "/api/chat")
        self.assertNotIn(payload, self.chat.call_args.args[0])

    def test_mode_changes_preserve_inventory_and_accepted_plan(self):
        self.post({"name": "LED", "confirmed": True}, "/api/inventory")
        before = app.INVENTORY.get_all()
        self.post(ACCEPT)
        for draft in ({"mode": "discover"}, {"mode": "idea", "idea": "Monitor temperature"},
                      {"mode": "cookbook", "title": "Sensor", "instructions": "Measure"}):
            self.assertEqual(self.post(draft, "/api/intention").status_code, 200)
            self.assertEqual(self.plan()["active_project_id"], "led-blinker")
            self.assertEqual(app.INVENTORY.get_all(), before)
        self.assertEqual(self.post({**ACCEPT, "project_id": "ldr-sensor"}).status_code, 409)
        self.assertEqual(self.post({"project_id": None, "leaving": "ldr-sensor"}).status_code, 409)
        self.assertEqual(self.plan()["active_project_id"], "led-blinker")

    def test_stale_intention_save_cannot_undo_a_new_plan(self):
        interface = app.app.session_interface
        cookie = self.client.get_cookie("session")
        with app.app.test_request_context("/api/intention", base_url=BASE,
                                          headers={"Cookie": f"session={cookie.value}"}):
            stale = interface.open_session(app.app, app.request)
            stale["intention"] = {"mode": "discover"}
            self.assertEqual(self.post(ACCEPT).status_code, 200)
            response = app.app.response_class()
            interface.save_session(app.app, stale, response)
            self.assertEqual(response.status_code, 409)
        self.assertEqual(self.plan()["active_project_id"], "led-blinker")

    def test_studio_requires_login_and_starts_with_collapsed_tools(self):
        self.assertEqual(app.app.test_client().get("/monitor", base_url=BASE).status_code, 302)
        studio = self.client.get("/monitor", base_url=BASE).get_data(as_text=True)
        self.assertIn("BoardBuddy Studio", studio)
        self.assertIn('id="studio-tools" hidden', studio)
        self.assertIn('id="monitor-badge" role="status"', studio)
        self.assertNotIn('id="monitor-detail" role="status"', studio)
        for panel in ("studio-components", "studio-progress", "tab-panel-circuit",
                      "monitor-netlist", "tab-panel-trouble", "studio-resources"):
            self.assertIn(f'<details id="{panel}">', studio)
        for link in ("/camera", "/dashboard", "/welcome"):
            self.assertIn(f'href="{link}"', studio)
