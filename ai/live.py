"""Restricted Gemini Live authorization. No inference or media passes through Flask."""

import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone

import requests


PRIMARY = "gemini-4-live"
FALLBACK = "gemini-3.1-flash-live-preview"
SECONDS = 120
# Conservative candidate regions derived from Google's available-regions list.
# Excludes EEA, Switzerland and the UK. Operator review is still required.
REGIONS = frozenset("""
AL DZ AS AD AO AI AQ AG AR AM AW AU AZ BS BH BD BB BZ BJ BM BT BO BA BW BR IO VG BN BF BI
CV KH CM CA BQ KY CF TD CL CX CC CO KM CK CR CI CW CD DJ DM DO EC EG SV GQ ER SZ ET FK FO
FJ GA GM GE GH GI GL GD GU GT GG GN GW GY HT HM HN IN ID IQ IM IL JM JP JE JO KZ KE KI XK
KW KG LA LB LS LR LY MG MW MY MV ML MH MR MU MX FM MD MC MN ME MS MA MZ NA NR NP NC NZ NI
NE NG NU NF MK MP OM PK PW PS PA PG PY PE PH PN PR QA CG RW BL SH KN LC PM VC WS SM ST SA
SN RS SC SL SG SB SO ZA GS KR SS LK SD SR SY TW TJ TZ TH TL TG TK TO TT TN TM TC TV TR UG
UA AE US UM UY VI UZ VU VA VE VN WF EH YE ZM ZW
""".split())


def models():
    return {"primary": os.getenv("BOARDBUDDY_LIVE_PRIMARY", PRIMARY),
            "fallback": os.getenv("BOARDBUDDY_LIVE_FALLBACK", FALLBACK)}


def configured(config):
    """An operator must review the actual project and audience outside the application."""
    origin = os.getenv("BOARDBUDDY_LIVE_ORIGIN", "")
    region = os.getenv("BOARDBUDDY_LIVE_REGION", "")
    password = os.getenv("BOARDBUDDY_EVALUATOR_PASSWORD", "")
    selected = models()
    if not re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]{1,5})?", origin):
        return False
    return (
        config.get("LIVE_EVALUATION") is True and not config.get("LIVE_MOCK")
        and not config.get("DEBUG")
        and os.getenv("BOARDBUDDY_LIVE_APPROVED") == "1"
        and os.getenv("BOARDBUDDY_LIVE_REVIEWED") == "private-adult-professional-free-tier"
        and region in REGIONS
        and len(password) >= 24 and password != config.get("BOARDBUDDY_PASSWORD")
        and password.isascii() and password.isprintable() and password == password.strip()
        and bool(os.getenv("GEMINI_API_KEY", "").strip())
        and selected["primary"] in {PRIMARY, "gemini-3.8-live"}
        and selected["fallback"] in {FALLBACK, "gemini-3.8-live"}
        and selected["primary"] != selected["fallback"]
    )


def setup_for(model):
    return {
        "model": "models/" + model,
        "generationConfig": {"responseModalities": ["AUDIO"]},
        "systemInstruction": {"parts": [{"text": (
            "You are BoardBuddy, a concise electronics teacher in an audio-only evaluation. "
            "Explain concepts only. Do not give assembly or wiring instructions. "
            "Defer to the explicitly accepted Studio plan. You cannot see the bench. "
            "Never claim completion, verified hardware, connections or electrical safety."
        )}]},
        "realtimeInputConfig": {"automaticActivityDetection": {"disabled": False},
                                "activityHandling": "START_OF_ACTIVITY_INTERRUPTS"},
        "contextWindowCompression": {"slidingWindow": {}},
        "sessionResumption": {},
    }


class GrantError(Exception):
    pass


def issue(setup):
    """Called only after admission. No retries, redirects, ambient proxies or raw errors."""
    now = datetime.now(timezone.utc)
    body = {"uses": 1, "expireTime": (now + timedelta(seconds=SECONDS)).isoformat(),
            "newSessionExpireTime": (now + timedelta(seconds=30)).isoformat(),
            "bidiGenerateContentSetup": setup}
    key = os.environ["GEMINI_API_KEY"].strip()
    try:
        with requests.Session() as client:
            client.trust_env = False
            response = client.post("https://generativelanguage.googleapis.com/v1beta/auth_tokens",
                                   headers={"x-goog-api-key": key}, json=body,
                                   timeout=(2, 2), allow_redirects=False)
            if response.status_code == 429:
                raise GrantError(429)
            if response.status_code != 200:
                raise GrantError(502)
            result = response.json()
    except (requests.RequestException, ValueError):
        raise GrantError(502) from None
    token = result.get("name") if isinstance(result, dict) else None
    if not isinstance(token, str) or not re.fullmatch(r"auth_tokens/[^\s]{1,8192}", token) or key in token:
        raise GrantError(502)
    return token


class Evaluation:
    """Single evaluator, single process, one outstanding grant. Never retain credentials."""
    def __init__(self):
        self.lock = threading.Lock()
        self.active = None
        self.until = 0

    def reserve(self, sid, attempt):
        with self.lock:
            now = time.monotonic()
            if now < self.until:
                return False
            self.active = (sid, attempt)
            self.until = now + SECONDS
            return True

    def valid(self, sid, attempt):
        with self.lock:
            return self.active == (sid, attempt) and time.monotonic() < self.until

    def stop(self, sid, attempt=None):
        with self.lock:
            if self.active and self.active[0] == sid and (attempt is None or self.active[1] == attempt):
                self.active = None
                # Stop cannot invalidate a provider token. Keep the slot until expiry.
