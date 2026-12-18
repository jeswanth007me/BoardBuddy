"""Ephemeral signaling for the isolated offline phone relay. No media endpoint."""
import re
import secrets
import threading
import time


def data_description(sdp):
    """Accept only bounded browser data-channel descriptions with host candidates."""
    if not isinstance(sdp, str) or not sdp.isascii() or len(sdp) > 8192:
        return False
    lines = sdp.splitlines()
    media = [line for line in lines if line.startswith("m=")]
    if (not lines or lines[0] != "v=0" or len(media) != 1
            or not re.fullmatch(r"m=application \d{1,5} UDP/DTLS/SCTP webrtc-datachannel", media[0])):
        return False
    candidates = [line for line in lines if line.startswith("a=candidate:")]
    return (bool(candidates) and all(" typ host" in line for line in candidates)
            and all(len(line) <= 512 and line.startswith(("v=", "o=", "s=", "t=", "c=", "m=", "a=", "b="))
                    for line in lines))


class PhoneLinks:
    """One studio and one distinct phone session per short-lived pairing."""
    def __init__(self):
        self.lock = threading.Lock()
        self.rooms = {}

    def forget(self, sid):
        with self.lock:
            for code, room in list(self.rooms.items()):
                if sid in (room["studio"], room["phone"]):
                    del self.rooms[code]

    def exchange(self, sid, data):
        if not isinstance(data, dict):
            return None
        action = data.get("action")
        if action not in ("create", "join", "answer", "poll", "close"):
            return None
        keys = {"action", "offer"} if action == "create" else {"action", "code"}
        if action == "answer":
            keys.add("answer")
        if set(data) != keys:
            return None
        if action in ("create", "answer") and not data_description(data.get("offer", data.get("answer"))):
            return None
        code = data.get("code")
        if action != "create" and (not isinstance(code, str) or not re.fullmatch("[0-9a-f]{12}", code)):
            return None
        with self.lock:
            now = time.monotonic()
            for key, room in list(self.rooms.items()):
                if now >= room["until"] or now - room["studio_seen"] > 15 or (
                        room["phone"] and now - room["phone_seen"] > 15):
                    del self.rooms[key]
            if action in ("create", "join") and any(
                    sid in (room["studio"], room["phone"]) for room in self.rooms.values()):
                return None
            if action == "create":
                if len(self.rooms) >= 8:
                    return None
                code = secrets.token_hex(6)
                self.rooms[code] = dict(studio=sid, phone=None, offer=data["offer"], studio_seen=now,
                                        until=now + 120, answered=False)
                return {"code": code}
            room = self.rooms.get(code)
            if not room:
                return None
            if action == "join" and room["phone"] is None:
                room.update(phone=sid, phone_seen=now, until=now + 120)
                return {"offer": room.pop("offer")}
            if sid not in (room["phone"], room["studio"]):
                return None
            if action == "close":
                del self.rooms[code]
                return {"active": False}
            if action == "answer" and room["phone"] == sid and not room["answered"]:
                room.update(answer=data["answer"], answered=True, phone_seen=now)
                return {"active": True}
            if action == "poll":
                studio = sid == room["studio"]
                room["studio_seen" if studio else "phone_seen"] = now
                if studio and "answer" in room:
                    return {"active": True, "answer": room.pop("answer")}
                return {"active": True}
            return None
