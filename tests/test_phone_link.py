import os
import re
import secrets
import unittest
from unittest.mock import patch

os.environ.setdefault("BOARDBUDDY_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("BOARDBUDDY_PASSWORD", secrets.token_urlsafe(24))

import app
from phone_link import PhoneLinks

SDP = ("v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"
       "a=candidate:1 1 udp 2122260223 device.local 50001 typ host generation 0\r\n")


class OfflinePhoneTests(unittest.TestCase):
    def setUp(self):
        for context in (
            patch.dict(os.environ),
            patch.dict(app.app.config, TESTING=True, OFFLINE_MEDIA=True, LIVE_MOCK=True,
                       LIVE_EVALUATION=False, LIVE_PREFLIGHT=False, DEBUG=False, IMAGE_PROVIDER="ollama"),
            patch.object(app, "PHONE_LINKS", PhoneLinks()),
        ):
            context.start()
            self.addCleanup(context.stop)
        for name in ("GEMINI_API_KEY", "BOARDBUDDY_LIVE_APPROVED"):
            os.environ.pop(name, None)
        self.studio, self.phone, self.other = (self.client() for _ in range(3))

    def client(self):
        client = app.app.test_client()
        with client.session_transaction(base_url="https://localhost") as session:
            session.update(authenticated=True, csrf_token="test-only")
        return client

    def send(self, client, action, **data):
        return client.post("/api/offline/link", json=dict(action=action, **data),
                           headers={"X-CSRF-Token": "test-only"}, base_url="https://localhost")

    def create(self):
        response = self.send(self.studio, "create", offer=SDP)
        self.assertEqual(response.status_code, 200)
        self.assertRegex(response.json["code"], r"^[a-f0-9]{12}$")
        return response.json["code"]

    def test_pairing_roles_and_once_only_exchange(self):
        code = self.create()
        self.assertEqual(self.send(self.studio, "join", code=code).status_code, 403)
        self.assertEqual(self.send(self.phone, "join", code=code).json, {"offer": SDP})
        for action in ("join", "close", "poll"):
            self.assertEqual(self.send(self.other, action, code=code).status_code, 403)
        self.assertEqual(self.send(self.studio, "answer", code=code, answer=SDP).status_code, 403)
        self.assertTrue(self.send(self.phone, "answer", code=code, answer=SDP).json["active"])
        self.assertEqual(self.send(self.phone, "answer", code=code, answer=SDP).status_code, 403)
        self.assertEqual(self.send(self.studio, "poll", code=code).json["answer"], SDP)
        self.assertEqual(self.send(self.studio, "poll", code=code).json, {"active": True})
        self.assertFalse(self.send(self.phone, "close", code=code).json["active"])
        self.assertEqual(self.send(self.studio, "poll", code=code).status_code, 403)

    def test_expiry_even_with_heartbeats(self):
        clock = unittest.mock.Mock(return_value=0)
        with patch("phone_link.time", monotonic=clock):
            code = self.create()
            for now in range(10, 120, 10):
                clock.return_value = now
                self.assertEqual(self.send(self.studio, "poll", code=code).status_code, 200)
            clock.return_value = 120
            self.assertEqual(self.send(self.studio, "poll", code=code).status_code, 403)

    def test_phone_heartbeat_loss(self):
        with patch("phone_link.time") as timer:
            timer.monotonic.return_value = 0
            code = self.create()
            self.send(self.phone, "join", code=code)
            timer.monotonic.return_value = 10
            self.send(self.studio, "poll", code=code)
            timer.monotonic.return_value = 16
            self.assertEqual(self.send(self.studio, "poll", code=code).status_code, 403)

    def test_logout_forgets_pair(self):
        code = self.create()
        self.send(self.phone, "join", code=code)
        self.phone.post("/logout", data={"csrf_token": "test-only"}, base_url="https://localhost")
        self.assertEqual(self.send(self.studio, "poll", code=code).status_code, 403)

    def test_authentication_csrf_and_size(self):
        self.assertEqual(self.send(app.app.test_client(), "create", offer=SDP).status_code, 401)
        self.assertEqual(self.phone.post("/api/offline/link", json={}, base_url="https://localhost").status_code, 400)
        self.assertEqual(self.send(self.studio, "create", offer="x" * 12300).status_code, 400)

    def test_only_data_channel_host_descriptions(self):
        for offer in (SDP.replace("typ host", "typ relay typ host"), SDP + "m=video 9 RTP/AVP 0\r\n",
                      SDP.replace("typ host", "typ srflx"), SDP.split("a=")[0], SDP + "x" * 8200):
            self.assertEqual(self.send(self.studio, "create", offer=offer).status_code, 403)
        self.assertEqual(self.send(self.studio, "create", offer=SDP, frame="unexpected").status_code, 403)

    def test_isolation_and_disabled_defaults(self):
        for route in ("/api/relay/frame", "/api/analyze", "/api/chat", "/api/live/evaluation"):
            result = self.phone.post(route, json={}, headers={"X-CSRF-Token": "test-only"},
                                     base_url="https://localhost")
            self.assertEqual(result.status_code, 403, route)
        for key, value in (("LIVE_MOCK", False), ("LIVE_EVALUATION", True), ("LIVE_PREFLIGHT", True),
                           ("DEBUG", True), ("IMAGE_PROVIDER", "gemini"), ("OFFLINE_MEDIA", False)):
            with patch.dict(app.app.config, {key: value}):
                self.assertEqual(self.send(self.studio, "create", offer=SDP).status_code, 403)
        for key in ("GEMINI_API_KEY", "BOARDBUDDY_LIVE_APPROVED"):
            with patch.dict(os.environ, {key: ""}):
                self.assertEqual(self.send(self.studio, "create", offer=SDP).status_code, 403)

    def test_rendered_assets_and_permissions(self):
        for path in ("/camera", "/monitor"):
            page = self.phone.get(path, base_url="https://localhost")
            self.assertEqual(page.status_code, 200)
            self.assertIn("connect-src 'self'", page.headers["Content-Security-Policy"])
            self.assertIn("microphone=" + ("()" if path == "/camera" else "(self)"),
                          page.headers["Permissions-Policy"])
            scripts = re.findall(r'src="(/static/[^"]+\.js)"', page.text)
            self.assertIn("/static/phone-link.js", scripts)
            if path == "/monitor":
                self.assertIn("/static/speaker-check.js", scripts)
                self.assertEqual(page.text.count('id="speaker-check"'), 1)
            for script in scripts:
                with self.phone.get(script, base_url="https://localhost") as asset:
                    self.assertEqual(asset.status_code, 200, script)

    def test_extended_room_and_mock_expire_at_ten_minutes(self):
        def mock_post(**data):
            return self.studio.post("/api/live/session", json=data, headers={"X-CSRF-Token": "test-only"},
                                    base_url="https://localhost")

        with patch.dict(app.app.config, OFFLINE_MINUTES=10), patch.object(app, "PHONE_LINKS", PhoneLinks(600)), \
                patch("phone_link.time") as timer, patch("app.time.monotonic") as clock:
            timer.monotonic = clock
            clock.return_value = 0
            code = self.create()
            self.send(self.phone, "join", code=code)
            grant = mock_post(action="start", microphone=True, camera=False).json
            self.assertEqual(grant["seconds"], 600)
            for path in ("/monitor", "/camera"):
                self.assertIn('name="offline-minutes" content="10"',
                              self.studio.get(path, base_url="https://localhost").text)
            for now in [*range(10, 600, 10), 599, 600]:
                clock.return_value = now
                expected = 200 if now < 600 else 403
                self.assertEqual(self.send(self.phone, "poll", code=code).status_code, expected)
                self.assertEqual(self.send(self.studio, "poll", code=code).status_code, expected)
                self.assertEqual(mock_post(action="check", id=grant["id"]).status_code, expected)

    def test_extension_does_not_affect_ordinary_mock(self):
        with patch.dict(app.app.config, OFFLINE_MEDIA=False, OFFLINE_MINUTES=10):
            grant = self.studio.post("/api/live/session", json=dict(action="start", microphone=True, camera=False),
                                     headers={"X-CSRF-Token": "test-only"}, base_url="https://localhost")
            self.assertEqual(grant.json["seconds"], 120)

    def test_qr_claim_bound_to_one_authenticated_phone(self):
        result = self.send(self.studio, "create", offer=SDP).json
        code, invite = result["code"], result["invite"]
        self.assertRegex(invite, r"^[0-9a-f]{32}$")
        self.assertEqual(self.send(app.app.test_client(), "claim", invite=invite).status_code, 401)
        self.assertEqual(self.phone.post("/api/offline/link", json={"action": "claim", "invite": invite},
                                         base_url="https://localhost").status_code, 400)
        self.assertEqual(self.send(self.studio, "claim", invite=invite).status_code, 403)
        claim = self.send(self.phone, "claim", invite=invite).json
        self.assertEqual(set(claim), {"code", "remaining"})
        self.assertEqual(claim["code"], code)
        self.assertTrue(self.send(self.studio, "poll", code=code).json["reserved"])
        for client in (self.phone, self.other):
            self.assertEqual(self.send(client, "claim", invite=invite).status_code, 403)
        self.assertEqual(self.send(self.other, "join", code=code).status_code, 403)
        self.assertEqual(self.send(self.phone, "answer", code=code, answer=SDP).status_code, 403)
        self.assertEqual(self.send(self.phone, "join", code=code).json, {"offer": SDP})
        self.assertEqual(self.send(self.other, "claim", invite=invite).status_code, 403)
        self.assertEqual(self.send(self.phone, "join", code=code).status_code, 403)

    def test_manual_join_and_cancellation_invalidate_qr(self):
        for action in ("manual", "cancel", "reserved"):
            result = self.send(self.studio, "create", offer=SDP).json
            code, invite = result["code"], result["invite"]
            if action == "manual":
                self.send(self.phone, "join", code=code)
                self.assertEqual(self.send(self.other, "claim", invite=invite).status_code, 403)
            if action == "reserved":
                self.send(self.phone, "claim", invite=invite)
            self.assertEqual(self.send(self.phone if action == "reserved" else self.studio,
                                       "close", code=code).status_code, 200)
            self.assertEqual(self.send(self.other, "claim", invite=invite).status_code, 403)
            self.assertEqual(self.send(self.phone, "join", code=code).status_code, 403)

    def test_invite_expires_before_extended_media_limit(self):
        with patch.object(app, "PHONE_LINKS", PhoneLinks(600)), patch("phone_link.time") as timer:
            timer.monotonic.return_value = 0
            result = self.send(self.studio, "create", offer=SDP).json
            for now in range(10, 120, 10):
                timer.monotonic.return_value = now
                self.send(self.studio, "poll", code=result["code"])
            timer.monotonic.return_value = 120
            self.assertEqual(self.send(self.phone, "claim", invite=result["invite"]).status_code, 403)
            self.assertEqual(self.send(self.phone, "join", code=result["code"]).status_code, 403)

    def scan(self, client, invite):
        origin = "https://localhost"
        page = client.get("/camera?invite=" + invite, base_url=origin, follow_redirects=True)
        self.assertEqual(page.request.path, "/camera")
        self.assertEqual(page.status_code, 200)
        self.assertNotIn(invite, page.text)
        self.assertIn('data-pending="1"', page.text)
        self.assertTrue(all(invite not in r.location for r in page.history))
        self.assertEqual(page.headers["Referrer-Policy"], "no-referrer")
        with client.session_transaction(base_url=origin) as session:
            old_sid, csrf = session.sid, session["csrf_token"]
        response = client.post("/api/offline/redeem", base_url=origin, json={},
                               headers={"X-CSRF-Token": csrf})
        if response.status_code == 200:
            with client.session_transaction(base_url=origin) as session:
                self.assertNotEqual(old_sid, session.sid)
                self.assertNotIn("authenticated", session)
                self.assertNotIn("phone_invite", session)
                self.assertNotEqual(csrf, session["csrf_token"])
                self.assertEqual(response.json["csrf"], session["csrf_token"])
        return response

    def test_late_resource_with_retired_cookie_cannot_erase_rotated_phone_session(self):
        origin = "https://localhost"
        room = self.send(self.studio, "create", offer=SDP).json
        phone = app.app.test_client()
        phone.get("/camera?invite=" + room["invite"], base_url=origin, follow_redirects=True)
        name = app.app.config["SESSION_COOKIE_NAME"]
        old = phone.get_cookie(name).value
        with phone.session_transaction(base_url=origin) as session:
            csrf = session["csrf_token"]
        result = phone.post("/api/offline/redeem", base_url=origin, json={},
                            headers={"X-CSRF-Token": csrf})
        self.assertEqual(result.status_code, 200)
        cookie = phone.get_cookie(name)
        self.assertTrue(cookie.value != old and cookie.secure and cookie.http_only)
        self.assertTrue(cookie.origin_only and cookie.path == "/" and cookie.same_site == "Lax")
        presence = phone.get("/api/offline/presence", base_url=origin)
        self.assertEqual(presence.status_code, 200)
        self.assertTrue(presence.json["camera_only"])

        # The browser dispatched this GET before redemption. Flask processes
        # it after rotation, and its response lands in the same cookie jar.
        original = app.app.wsgi_app
        def delayed(environ, respond):
            environ["HTTP_COOKIE"] = name + "=" + old
            return original(environ, respond)
        with patch.object(app.app, "wsgi_app", delayed):
            late = phone.get("/favicon.ico", base_url=origin)
        presence = phone.get("/api/offline/presence", base_url=origin)
        self.assertEqual(presence.status_code, 200)
        self.assertTrue(presence.json["camera_only"])
        self.assertNotIn("Set-Cookie", late.headers)
        self.assertTrue(phone.get_cookie(name).value == cookie.value)
        with patch.object(app.app, "wsgi_app", delayed):
            self.assertEqual(phone.get("/api/offline/presence", base_url=origin).status_code, 401)
        self.assertEqual(phone.post("/api/offline/link", base_url=origin,
                                    headers={"X-CSRF-Token": result.json["csrf"]},
                                    json=dict(action="join", code=room["code"])).status_code, 200)

    def test_passwordless_camera_is_scoped_and_single_use(self):
        room = self.send(self.studio, "create", offer=SDP).json
        client = app.app.test_client()
        origin = "https://localhost"
        self.assertEqual(client.get("/camera?invite=bad", base_url=origin).status_code, 400)
        result = self.scan(client, room["invite"])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.scan(app.app.test_client(), room["invite"]).status_code, 403)
        headers = {"X-CSRF-Token": result.json["csrf"]}

        def post(action, **data):
            return client.post("/api/offline/link", base_url=origin, json=dict(action=action, **data),
                               headers=headers)

        for path in ("/dashboard", "/monitor", "/api/health", "/api/inventory", "/api/projects"):
            self.assertIn(client.get(path, base_url=origin).status_code, (302, 401, 403))
        landing = client.get("/", base_url=origin)
        self.assertEqual(landing.status_code, 200)
        self.assertIn(b'href="/login"', landing.data)
        self.assertNotIn(b'id="image-input"', landing.data)
        for path in ("/api/live/session", "/api/live/evaluation", "/api/relay/frame", "/api/analyze"):
            self.assertEqual(client.post(path, base_url=origin, headers=headers, json={}).status_code, 401)
        self.assertEqual(post("create", offer=SDP).status_code, 403)
        self.assertEqual(post("claim", invite=room["invite"]).status_code, 403)
        other_code = self.send(self.other, "create", offer=SDP).json["code"]
        self.assertEqual(post("join", code=other_code).status_code, 403)
        self.assertEqual(post("join", code=room["code"]).json, {"offer": SDP})
        self.assertEqual(post("answer", code=room["code"], answer=SDP).status_code, 200)
        self.assertTrue(post("poll", code=room["code"]).json["active"])
        self.send(self.studio, "close", code=room["code"])
        self.assertEqual(client.get("/api/offline/presence", base_url=origin).status_code, 403)
        self.assertEqual(post("poll", code=room["code"]).status_code, 403)

    def test_scan_needs_csrf_and_get_does_not_consume_invitation(self):
        room = self.send(self.studio, "create", offer=SDP).json
        client = app.app.test_client()
        client.get("/camera?invite=" + room["invite"], base_url="https://localhost", follow_redirects=True)
        self.assertEqual(client.post("/api/offline/redeem", base_url="https://localhost", json={}).status_code, 400)
        self.assertEqual(self.scan(app.app.test_client(), room["invite"]).status_code, 200)

    def test_late_qr_join_survives_original_invitation_deadline_with_heartbeats(self):
        origin = "https://localhost"
        video = SDP.replace("application 9 UDP/DTLS/SCTP webrtc-datachannel",
                            "video 9 UDP/TLS/RTP/SAVPF 96 97") + "a=recvonly\r\n"
        with patch("phone_link.time") as timer:
            clock = timer.monotonic
            clock.return_value = 0
            room = self.send(self.studio, "create", offer=video).json
            code = room["code"]
            for second in range(2, 111, 2):
                clock.return_value = second
                self.assertTrue(self.send(self.studio, "poll", code=code).json["active"])
            phone = app.app.test_client()
            token = self.scan(phone, room["invite"]).json["csrf"]
            def signal(action, **fields):
                return phone.post("/api/offline/link", base_url=origin, headers={"X-CSRF-Token": token},
                                  json=dict(action=action, code=code, **fields))
            clock.return_value = 112
            self.assertTrue(phone.get("/api/offline/presence", base_url=origin).json["active"])
            self.assertEqual(signal("join").json["offer"], video)
            self.assertTrue(signal("answer", answer=video.replace("recvonly", "sendonly")).json["active"])
            for second in range(114, 232, 2):
                clock.return_value = second
                self.assertTrue(self.send(self.studio, "poll", code=code).json["active"])
                self.assertTrue(signal("poll").json["active"])
            clock.return_value = 232
            self.assertEqual(signal("poll").status_code, 403)

    def test_one_way_video_only_and_matching_answer(self):
        video = SDP.replace("application 9 UDP/DTLS/SCTP webrtc-datachannel",
                            "video 9 UDP/TLS/RTP/SAVPF 96 97") + "a=recvonly\r\n"
        for invalid in (video.replace("recvonly", "sendrecv"), video.replace("video", "audio"),
                        video + "a=sendonly\r\n", video + SDP):
            self.assertEqual(self.send(self.studio, "create", offer=invalid).status_code, 403)
        code = self.send(self.studio, "create", offer=video).json["code"]
        self.assertEqual(self.send(self.phone, "join", code=code).json["offer"], video)
        for invalid in (video, SDP, video.replace("recvonly", "sendrecv")):
            self.assertEqual(self.send(self.phone, "answer", code=code, answer=invalid).status_code, 403)
        answer = video.replace("recvonly", "sendonly")
        self.assertEqual(self.send(self.phone, "answer", code=code, answer=answer).status_code, 200)
        self.assertEqual(self.send(self.studio, "poll", code=code).json["answer"], answer)

    def test_manual_fallback_still_requires_normal_login(self):
        client = app.app.test_client()
        origin = "https://localhost"
        page = client.get("/camera", base_url=origin, follow_redirects=True)
        self.assertEqual(page.request.path, "/login")
        with client.session_transaction(base_url=origin) as session:
            csrf = session["csrf_token"]
        page = client.post("/login", base_url=origin, follow_redirects=True, data={
            "password": app.app.config["BOARDBUDDY_PASSWORD"], "csrf_token": csrf, "next": "/camera"})
        self.assertEqual(page.request.path, "/camera")
        self.assertIn('data-pending="0"', page.text)
        self.assertIn('id="phone-code"', page.text)
