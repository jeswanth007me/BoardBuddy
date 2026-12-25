"""Offline authorization and isolation tests. All outbound calls are replaced."""

import json
import os
import re
import secrets
import unittest
from datetime import datetime
from unittest.mock import Mock, patch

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
            "BOARDBUDDY_LIVE_NO_RESUME": "0", "BOARDBUDDY_LIVE_CHOICE": "primary", "BOARDBUDDY_LIVE_APPROVED": "1", "BOARDBUDDY_LIVE_REGION": "US",
            "BOARDBUDDY_LIVE_REVIEWED": "private-adult-professional-free-tier",
            "BOARDBUDDY_LIVE_ORIGIN": BASE, "BOARDBUDDY_LIVE_PRIMARY": live.PRIMARY,
            "BOARDBUDDY_LIVE_FALLBACK": live.FALLBACK,
        }))
        self.events = []
        self.enterContext(patch.dict(app.app.config, LIVE_EVALUATION=True, LIVE_MOCK=False, DEBUG=False,
                                     LIVE_PREFLIGHT=False, LAB_DIAGNOSTICS=self.events.append))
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

    def multimodal(self):
        app.app.config["LIVE_MULTIMODAL"] = True
        os.environ.update(BOARDBUDDY_LIVE_NO_RESUME="1", BOARDBUDDY_LIVE_VIDEO_APPROVED="one-private-av-session")
        self.enterContext(patch.object(app, "PHONE_LINKS", app.PhoneLinks()))
        return dict(START, camera=True, accepted=True, disclosure=True, parts=["led"],
                    studio={"project": "led-blinker", "step": 1, "mode": "discover", "goal": ""})

    def discover(self):
        data = self.multimodal()
        data.update(accepted=False, parts=[],
                    studio={"project": None, "step": None, "mode": "discover", "goal": ""})
        return data

    def test_private_studio_mounts_one_camera_and_teacher_without_student_apis(self):
        self.multimodal()
        page = self.client.get("/monitor", base_url=BASE).text
        for hook in ("paired-video", "audio-mic-btn", "audio-speaker-btn", "chat-feed",
                     "eval-project", "eval-goal", "eval-mode", "live-status"):
            self.assertEqual(page.count(f'id="{hook}"'), 1)
        for mode in app.INTENTION_FIELDS:
            self.assertIn(f'value="{mode}"', page)
        self.assertIn("BoardBuddy Studio", page)
        self.assertEqual(page.count('id="camera-fullscreen"'), 1)
        self.assertEqual(page.count('id="copy-conversation"'), 1)
        self.assertIn('id="live-status" role="status" data-state="disconnected"', page)
        self.assertRegex(page, r'(?s)<details class="advanced-section">[^<]*<summary>Advanced diagnostics</summary>\s*<small id="eval-metrics">')
        self.assertNotIn("monitor.js", page)
        self.assertNotIn("image-consent.js", page)
        self.assertNotIn("/dashboard", page)
        self.assertNotIn('id="chat-form"', page)

    def test_neutral_studio_and_compact_revocable_consent(self):
        for video in (False, True):
            if video:
                self.multimodal()
            page = self.client.get("/monitor", base_url=BASE).text
            self.assertEqual(page.count("<dialog "), 1)
            dialog = page.split("<dialog ", 1)[1].split("</dialog>", 1)[0]
            self.assertEqual(dialog.count('type="checkbox"'), 1)
            self.assertNotIn(" checked", dialog)
            self.assertNotIn("<select", dialog)
            self.assertNotIn("ESP32", dialog)
            self.assertNotIn("diagnostics", dialog)
            self.assertIn("18 or older", dialog)
            self.assertIn("People may review", dialog)
            self.assertIn('id="eval-mic" aria-pressed="false"', dialog)
            self.assertIn('id="eval-start"', dialog)
            self.assertNotIn('<details class="advanced-section" open', page)
            self.assertEqual(page.count('id="eval-stop"'), 1)
            if video:
                self.assertIn('id="eval-camera" aria-pressed="false"', dialog)
                self.assertIn("once per second", dialog)
                self.assertIn('<details id="lesson-choice">', page)
                self.assertIn('<option value="">Choose an experiment</option>', page)
                self.assertNotRegex(page, r"<option[^>]* selected")
                self.assertNotRegex(page, r"<div data-lesson=[^>]+(?<!hidden)>")
                self.assertNotIn("lab-part", dialog)
                self.assertNotIn("eval-accepted", dialog)
                self.assertNotIn("teacher-attach", page)
        self.post.assert_not_called()

    def test_private_studio_rejects_invalid_context(self):
        data = self.multimodal()
        project = app.AVAILABLE_PROJECTS["ldr-sensor"]
        studio = dict(mode="idea", goal="Study a nightlight", project=project["id"], step=2)
        data.update(studio=studio, parts=[item["id"] for item in project["required_parts"]])
        for changes in (dict(step=True), dict(step=99), dict(mode="other"), dict(project=[]),
                        dict(goal="x"*201), dict(instruction="untrusted")):
            self.assertEqual(self.request(dict(data, studio=dict(studio, **changes))).status_code, 400)
        self.assertEqual(self.request(dict(data, parts=data["parts"][:-1])).status_code, 400)
        self.post.assert_not_called()

    def test_private_studio_binds_catalog_step_parts_and_goal_before_issuance(self):
        data = self.multimodal()
        project = app.AVAILABLE_PROJECTS["ldr-sensor"]
        studio = dict(mode="idea", goal="Study a nightlight", project=project["id"], step=2)
        data.update(studio=studio, parts=[item["id"] for item in project["required_parts"]])
        with patch.object(app.PHONE_LINKS, "streaming", return_value=True):
            response = self.request(data)
        self.assertEqual(response.status_code, 200, response.json.get("error"))
        prompt = response.json["setup"]["systemInstruction"]["parts"][0]["text"]
        for expected in (project["title"], '"step": 2', "Study a nightlight", '"mode": "idea"', "Never authorize power"):
            self.assertIn(expected, prompt)
        self.assertNotIn("nightlight", str(self.events))

    def test_video_preflight_credential_free_and_no_devices(self):
        data = self.multimodal()
        self.preflight()
        os.environ.pop("BOARDBUDDY_LIVE_VIDEO_APPROVED")
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn('data-multimodal="true"', page.text)
        self.assertNotIn("phone-link.js", page.text)
        self.assertNotIn("live-transport.js", page.text)
        self.assertIn("camera=(), microphone=()", page.headers["Permissions-Policy"])
        self.assertEqual(self.client.get("/camera?invite=" + "1"*32, base_url=BASE).status_code, 403)
        self.assertTrue(self.request(data).json["preflight"])
        self.assertFalse(app.EVALUATION.used)
        self.post.assert_not_called()

    def test_discover_preflight_accepts_empty_context_without_provider_or_media(self):
        data = self.discover()
        self.preflight()
        os.environ.pop("BOARDBUDDY_LIVE_VIDEO_APPROVED")
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn('data-multimodal="true"', page.text)
        self.assertTrue(self.request(data).json["preflight"])
        self.assertFalse(app.EVALUATION.used)
        self.post.assert_not_called()

    def test_discover_live_grant_has_no_project_or_inventory_and_keeps_safety_prompt(self):
        data = self.discover()
        with patch.object(app.PHONE_LINKS, "streaming", return_value=True):
            response = self.request(data)
        self.assertEqual(response.status_code, 200, response.json.get("error"))
        prompt = response.json["setup"]["systemInstruction"]["parts"][0]["text"]
        self.assertIn('"project": null', prompt)
        self.assertIn('"confirmed": []', prompt)
        self.assertIn('"mode": "discover"', prompt)
        self.assertIn("Never give assembly instructions without an accepted project and confirmed equipment.", prompt)
        self.assertNotIn('"step":', prompt)
        self.post.assert_called_once()

    def test_unbound_context_is_limited_to_discover_and_empty_selection(self):
        data = self.discover()
        invalid = (
            dict(data, studio=dict(data["studio"], mode="idea")),
            dict(data, studio=dict(data["studio"], step=1)),
            dict(data, accepted=True),
            dict(data, parts=["led"]),
            {key: value for key, value in data.items() if key != "studio"},
        )
        for request_data in invalid:
            with self.subTest(data=request_data):
                self.assertEqual(self.request(request_data).status_code, 400)
        self.post.assert_not_called()

    def test_video_requires_distinct_authorization_consent_and_pairing(self):
        data = self.multimodal()
        for key, value in (("VIDEO_APPROVED", ""), ("NO_RESUME", "0"),
                           ("CHOICE", "fallback"), ("PRIMARY", "gemini-3.8-live")):
            with patch.dict(os.environ, {"BOARDBUDDY_LIVE_" + key: value}):
                self.assertEqual(self.request(data).status_code, 403)
        self.assertEqual(self.request(data, self.student(False)).status_code, 403)
        for fields in (dict(camera=False), dict(camera=1), dict(microphone=False),
                       dict(eligible=False), dict(disclosure=False), dict(accepted=False),
                       dict(parts=[]), dict(parts=["other"]), dict(parts=["led","led"]),
                       dict(step=2), dict(parts=[{}])):
            self.assertEqual(self.request(dict(data, **fields)).status_code, 400)
        self.assertEqual(self.request(data).status_code, 403)
        self.post.assert_not_called()

    def test_household_preflight_has_no_inventory_and_rejects_mixed_context(self):
        led = self.multimodal()
        self.preflight()
        os.environ.pop("BOARDBUDDY_LIVE_VIDEO_APPROVED")
        data = dict(START, camera=True, disclosure=True, household=True)
        self.assertEqual(self.request(data).status_code, 400)
        app.app.config["LIVE_HOUSEHOLD"] = True
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn('data-household="true"', page.text)
        self.assertNotIn("lab-part", page.text)
        self.assertNotIn("eval-accepted", page.text)
        for invalid in (led, dict(data, parts=[]), dict(data, household=False),
                        dict(data, disclosure=False), dict(data, microphone=False),
                        dict(data, camera=False), dict(data, eligible=False)):
            self.assertEqual(self.request(invalid).status_code, 400)
        self.assertTrue(self.request(data).json["preflight"])
        self.post.assert_not_called()

    def test_household_mock_grant_uses_visual_questions_only(self):
        self.multimodal()
        app.app.config["LIVE_HOUSEHOLD"] = True
        with patch.object(app.PHONE_LINKS, "streaming", return_value=True), patch.object(
                app.relay_teacher, "studio_context", side_effect=AssertionError):
            result = self.request(dict(START, camera=True, disclosure=True, household=True)).json
        prompt = result["setup"]["systemInstruction"]["parts"][0]["text"]
        self.assertIn("ordinary household objects", prompt)
        self.assertIn("what changed", prompt)
        self.assertNotIn("LED", prompt)
        self.assertEqual(result["seconds"], 120)

    def test_private_qr_to_one_constrained_av_grant(self):
        data = self.multimodal()
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn("camera=(), microphone=(self)", page.headers["Permissions-Policy"])
        self.assertIn("phone-link.js", page.text)
        for path in ("/dashboard", "/api/relay/frame", "/api/live/session", "/api/inventory"):
            self.assertEqual(self.client.get(path, base_url=BASE).status_code, 403)
        def link(client, token, **body):
            return client.post("/api/offline/link", base_url=BASE, json=body,
                               headers={"X-CSRF-Token": token})
        offer = ("v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n"
                 "a=candidate:1 1 udp 123 device.local 50001 typ host\r\n")
        room = link(self.client, "csrf", action="create", offer=offer).json
        phone = app.app.test_client()
        page = phone.get("/camera?invite=" + room["invite"], base_url=BASE, follow_redirects=True)
        self.assertIn("camera=(self), microphone=()", page.headers["Permissions-Policy"])
        csrf = re.search('name="csrf-token" content="([^"]+)"', page.text)[1]
        token = phone.post("/api/offline/redeem", base_url=BASE, json={},
                           headers={"X-CSRF-Token": csrf}).json["csrf"]
        self.assertTrue(phone.get("/api/offline/presence", base_url=BASE).json["active"])
        self.assertTrue(link(self.client, "csrf", action="poll", code=room["code"]).json["reserved"])
        self.assertEqual(link(phone, token, action="join", code=room["code"]).json["offer"], offer)
        self.assertTrue(link(phone, token, action="poll", code=room["code"]).json["active"])
        self.assertEqual(link(phone, token, action="answer", code=room["code"],
                              answer=offer.replace("recvonly", "sendonly")).status_code, 200)
        self.assertNotEqual(phone.get("/monitor", base_url=BASE).status_code, 200)
        result = self.request(data).json
        self.assertTrue(result["video"])
        self.assertEqual(result["seconds"], 120)
        setup = self.post.call_args.kwargs["json"]["bidiGenerateContentSetup"]
        self.assertEqual(setup, result["setup"])
        self.assertNotIn("sessionResumption", setup)
        self.assertEqual(setup["model"], "models/gemini-4-live")
        prompt = setup["systemInstruction"]["parts"][0]["text"]
        self.assertIn("Light Emitting Diode", prompt)
        self.assertIn('"step": 1', prompt)
        self.assertIn("Never infer completion", prompt)
        self.assertEqual(self.request(data).status_code, 429)
        self.post.assert_called_once()
        link(phone, token, action="close", code=room["code"])
        self.assertFalse(self.request(CHECK).json["active"])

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
        self.assertIn(b"studio-controls.js", page.data)
        self.assertIn('<dialog id="session-setup"', page.text)
        self.assertNotIn('id="eval-camera"', page.text)
        self.assertLess(page.text.index('</dialog>'), page.text.index('id="eval-stop"'))
        self.assertEqual(page.text.count('id="audio-speaker-btn"'), 1)
        self.assertNotIn(b"teacher-attach", page.data)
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
        self.assertEqual(setup["realtimeInputConfig"]["activityHandling"], "START_OF_ACTIVITY_INTERRUPTS")
        self.assertFalse(setup["realtimeInputConfig"]["automaticActivityDetection"]["disabled"])
        self.assertIn("Never claim completion", setup["systemInstruction"]["parts"][0]["text"])
        self.assertNotIn("auth_tokens/", repr(app.app.session_interface.sessions))

    def test_native_transcription_is_scoped_to_private_gemini_four(self):
        for video in (False, True):
            with self.subTest(video=video), patch.object(app, "EVALUATION", live.Evaluation()):
                data = self.multimodal() if video else START
                page = self.client.get("/monitor", base_url=BASE)
                self.assertEqual(page.text.count('id="chat-feed"'), 1)
                self.assertIn("Copy conversation", page.text)
                self.assertLess(page.text.index("teacher-chat.js"), page.text.index("live-conversation.js"))
                self.assertLess(page.text.index("live-conversation.js"), page.text.index("live-evaluation.js"))
                with patch.object(app.PHONE_LINKS, "streaming", return_value=True):
                    grant = self.request(data).json
                setup = self.post.call_args.kwargs["json"]["bidiGenerateContentSetup"]
                self.assertEqual(grant["setup"], setup)
                self.assertEqual(setup["generationConfig"], {"responseModalities": ["AUDIO"]})
                for field in ("inputAudioTranscription", "outputAudioTranscription"):
                    self.assertEqual(setup[field], {})
                    self.assertNotIn(field, live.setup_for(live.FALLBACK))
                self.assertEqual(self.request(dict(CHECK, action="stop"), headers={
                    **HEADERS, "X-Lab-Metrics": json.dumps({"transcript": "untrusted-caption"})
                }).status_code, 200)
                self.assertNotIn("untrusted-caption", str(self.events))
        self.preflight()
        os.environ.pop("BOARDBUDDY_LIVE_VIDEO_APPROVED")
        self.assertNotIn("copy-conversation", self.client.get("/monitor", base_url=BASE).text)

    def test_manual_fallback_only_and_session_isolation(self):
        self.enterContext(patch.dict(os.environ, BOARDBUDDY_LIVE_CHOICE="fallback"))
        self.assertEqual(self.request(dict(START, choice="fallback")).json["model"], live.FALLBACK)
        other = self.student(True)
        self.assertFalse(self.request(CHECK, other).json["active"])
        self.request(dict(CHECK, action="stop"), other)
        self.assertTrue(self.request(CHECK).json["active"])
        self.request(dict(CHECK, action="stop"))
        self.assertFalse(self.request(CHECK).json["active"])
        self.assertEqual(self.request(dict(START, choice="fallback")).status_code, 429)
        self.post.assert_called_once()

    def test_no_resume_grant(self):
        with patch.dict(os.environ, BOARDBUDDY_LIVE_NO_RESUME="1"):
            self.assertNotIn("sessionResumption", self.request().json["setup"])
            self.assertNotIn("sessionResumption", self.post.call_args.kwargs["json"]["bidiGenerateContentSetup"])

    def test_only_reviewed_choice_can_start(self):
        for choice, other in (("primary", "fallback"), ("fallback", "primary")):
            with patch.dict(os.environ, BOARDBUDDY_LIVE_CHOICE=choice):
                page = self.client.get("/monitor", base_url=BASE)
                self.assertIn(live.models()[choice], page.text)
                self.assertNotIn(live.models()[other], page.text)
                self.assertEqual(self.request(dict(START, choice=other)).status_code, 403)
        self.post.assert_not_called()

    def test_expiration_and_logout(self):
        with patch.object(live.time, "monotonic", return_value=100):
            self.assertEqual(self.request().status_code, 200)
        with patch.object(live.time, "monotonic", return_value=221):
            self.assertFalse(self.request(CHECK).json["active"])
            self.assertEqual(self.request().status_code, 429)
            self.post.assert_called_once()
            # A separately authorized process is required for the logout case.
            self.enterContext(patch.object(app, "EVALUATION", live.Evaluation()))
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

    def preflight(self):
        app.app.config["LIVE_PREFLIGHT"] = True
        for name in ("BOARDBUDDY_LIVE_APPROVED", "GEMINI_API_KEY"):
            os.environ.pop(name, None)

    def test_public_login_rotates_csrf_and_exercises_codespaces_rewrite(self):
        self.preflight()
        external = "https://sample-5081.app.github.dev"
        os.environ.update(BOARDBUDDY_LIVE_ORIGIN=external, BOARDBUDDY_LIVE_CODESPACES="1",
                          CODESPACE_NAME="sample")
        base = "https://localhost:5081"
        c = app.app.test_client()
        login = c.get("/login", base_url=base)
        csrf = re.search('name="csrf_token" value="([^"]+)"', login.text)[1]
        result = c.post("/login", base_url=base, data=dict(password=self.password, csrf_token=csrf))
        self.assertEqual(result.status_code, 302)
        for flag in ("Secure", "HttpOnly", "SameSite=Lax"):
            self.assertIn(flag, result.headers["Set-Cookie"])
        page = c.get("/monitor", base_url=base)
        self.assertIn("Run offline check", page.text)
        self.assertNotIn("live-transport", page.text)
        self.assertNotIn("live-audio", page.text)
        self.assertIn("microphone=()", page.headers["Permissions-Policy"])
        self.assertNotIn("wss:", page.headers["Content-Security-Policy"])
        token = re.search('name="csrf-token" content="([^"]+)"', page.text)[1]
        self.assertNotEqual(csrf, token)
        headers = {"Origin": "http://localhost:5081", "X-CSRF-Token": token,
                   "X-Forwarded-Proto": "https", "X-Forwarded-Host": external[8:],
                   "Sec-Fetch-Site": "same-origin", "Referer": external + "/monitor"}

        def send(peer="127.0.0.1", **changes):
            return c.post(PATH, base_url=base, headers={**headers, **changes}, json=START,
                          environ_overrides={"REMOTE_ADDR": peer})

        self.assertEqual(send(**{"X-CSRF-Token": csrf}).json["error"], "csrf")
        for field, value in (("Origin", "https://other.test"), ("Origin", "null"), ("Origin", ""),
                             ("Referer", "https://other.test/monitor"), ("X-Forwarded-Proto", "http"),
                             ("X-Forwarded-Host", external[8:] + ", other"), ("Sec-Fetch-Site", "cross-site"),
                             ("peer", "192.0.2.1")):
            with self.subTest(field=field):
                self.assertEqual(send(**{field: value}).json["error"], "origin")
        with patch.dict(os.environ, BOARDBUDDY_LIVE_CODESPACES="0"):
            self.assertEqual(send().json["error"], "origin")
        self.assertEqual(send().json, {"model": live.PRIMARY, "preflight": True})
        self.assertFalse(app.EVALUATION.used)
        self.assertFalse(app.EVALUATION.finished())
        self.post.assert_not_called()
        for secret in (token, csrf, self.password, START["attempt"], external):
            self.assertNotIn(secret, str(self.events))

    def test_failures_disarm_before_reservation_and_log_only_categories(self):
        cases = [
            ("authentication", 401, lambda: self.request(client=app.app.test_client())),
            ("csrf", 400, lambda: self.request(headers={"X-CSRF-Token": self.key})),
            ("origin", 403, lambda: self.request(headers={**HEADERS, "Origin": self.key})),
            ("consent", 400, lambda: self.request(dict(START, camera=True))),
            ("consent", 400, lambda: self.request(dict(START, action=self.key))),
            ("configuration", 403, lambda: self.request()),
        ]
        for category, status, send in cases:
            with self.subTest(category=category), patch.object(app, "EVALUATION", live.Evaluation()):
                if category == "configuration":
                    os.environ["BOARDBUDDY_LIVE_APPROVED"] = "0"
                result = send()
                self.assertEqual((result.status_code, result.json["error"]), (status, category))
                event = json.loads(self.events[-1])
                self.assertEqual((event["status"], event["category"]), (status, category))
                self.assertFalse(event["reserved"] or event["provider_attempted"])
                self.assertTrue(app.EVALUATION.finished())
                self.assertFalse(app.EVALUATION.reserve("other", "other"))
        self.assertNotIn(self.key, repr(self.events))
        self.post.assert_not_called()

    def test_server_cleanup_on_rejection_provider_failure_and_success(self):
        for mode in ("csrf", "provider", "stop", "timeout"):
            with self.subTest(mode=mode), patch.dict(os.environ), patch.object(app, "EVALUATION", live.Evaluation()):
                self.client = self.student(True)
                server = Mock()
                self.post.reset_mock()
                self.post.return_value.status_code = 403 if mode == "provider" else 200

                def handle():
                    self.assertLessEqual(server.handle_request.call_count, 2)
                    if server.handle_request.call_count == 2:
                        if mode == "timeout":
                            app.EVALUATION.until = 0
                        else:
                            self.request(dict(CHECK, action="stop"))
                        return
                    self.request(headers={} if mode == "csrf" else HEADERS)
                    if mode == "provider":
                        event = json.loads(self.events[-1])
                        self.assertEqual((event["status"], event["category"], event["provider_status"]),
                                         (502, "provider_auth", 403))

                server.handle_request.side_effect = handle
                app.serve_evaluation(server)
                self.assertEqual(server.handle_request.call_count, 2 if mode in ("stop", "timeout") else 1)
                self.assertEqual(self.post.call_count, int(mode != "csrf"))
                server.server_close.assert_called_once()
                self.assertIsNone(app.EVALUATION.active)
                self.assertTrue(app.EVALUATION.finished())
                self.assertFalse(app.app.session_interface.sessions)
                self.assertNotIn("BOARDBUDDY_LIVE_APPROVED", os.environ)
                self.assertNotIn("GEMINI_API_KEY", os.environ)

    def test_untrusted_json_is_checked_after_authentication(self):
        self.preflight()
        data = "[" * 1500 + "]" * 1500
        for client, headers, status in ((app.app.test_client(), HEADERS, 401),
                                        (self.client, {}, 400), (self.client, HEADERS, 400)):
            result = client.post(PATH, base_url=BASE, headers=headers, data=data, content_type="application/json")
            self.assertEqual(result.status_code, status)
        self.assertEqual(self.request(dict(START, extra="x" * 4096)).status_code, 413)
        self.assertEqual([json.loads(event)["category"] for event in self.events],
                         ["authentication", "csrf", "consent", "payload_size"])
        self.post.assert_not_called()

    def test_browser_route_diagnostics_do_not_authorize_other_hosts(self):
        self.preflight()
        external = "https://sample-5081.app.github.dev"
        os.environ.update(BOARDBUDDY_LIVE_ORIGIN=external, BOARDBUDDY_LIVE_CODESPACES="1",
                          CODESPACE_NAME="sample")
        page = self.client.get("/monitor", base_url=BASE)
        self.assertIn('href="' + external + '/monitor"', page.text)
        headers = {**HEADERS, "Origin": "http://127.0.0.1:5081",
                   "Referer": "http://127.0.0.1:5081/monitor", "Sec-Fetch-Site": "same-origin",
                   "X-BoardBuddy-Page": "external"}
        self.assertEqual(self.request(headers=headers).status_code, 403)
        event = json.loads(self.events[-1])
        self.assertEqual(event["origin"], "ipv4_loopback")
        for flag in ("referrer_matches_origin", "same_origin", "local_peer", "browser_external"):
            self.assertTrue(event[flag])
        for flag in ("forwarded_host_present", "forwarded_proto_present", "local_host",
                     "rewritten_origin", "referrer", "forwarded_host", "forwarded_https"):
            self.assertFalse(event[flag])
        headers.update({"X-Forwarded-Host": self.key, "X-Forwarded-Proto": "http",
                        "X-BoardBuddy-Page": self.key, "Referer": external + "/monitor?" + self.key})
        self.assertEqual(self.request(headers=headers).status_code, 403)
        event = json.loads(self.events[-1])
        self.assertTrue(event["forwarded_http"] and event["forwarded_host_present"])
        self.assertTrue(event["referrer_external"])
        self.assertFalse(event["browser_page_known"])
        for secret in (self.key, external, headers["Origin"], "cookie", START["attempt"]):
            self.assertNotIn(secret, str(self.events))
        self.post.assert_not_called()

    def test_authenticated_stop_retains_only_bounded_metrics(self):
        self.assertEqual(self.request().status_code, 200)
        metrics = dict(setup=320, estimatedReply=580, tracksEnded=True, end="stop",
                       scheduled=42, dropped=-1, estimatedBarge=self.key, extra=self.key)
        self.request(dict(CHECK, action="stop"), headers={**HEADERS, "X-Lab-Metrics": json.dumps(metrics)})
        self.assertEqual(json.loads(self.events[-1])["metrics"],
                         dict(setup=320, estimatedReply=580, tracksEnded=True, end="stop", scheduled=42))
        self.assertNotIn(self.key, str(self.events))

    def test_stop_accepts_only_bounded_playback_diagnostics(self):
        self.assertEqual(self.request().status_code, 200)
        counts = dict(overflow=1, sourceLimit=2, scheduleError=3, invalid=1, stale=5, peakQueueMs=1400,
                      interrupts=1, interruptChunks=4, stopChunks=2, recoveryChunks=1, micSkipped=2)
        data = dict(counts, raw=self.key, micStarted=1, scheduled=False, dropped=-1, setup=120001)
        self.request(dict(CHECK, action="stop"), headers={**HEADERS, "X-Lab-Metrics": json.dumps(data)})
        self.assertEqual(json.loads(self.events[-1])["metrics"], counts)
        self.assertNotIn(self.key, str(self.events))
