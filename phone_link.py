"""Ephemeral signaling for the isolated offline phone relay. No media endpoint."""
import re
import secrets
import threading
import time


def data_description(sdp, answer=False):
    """Accept only one-way video or JPEG data-channel descriptions with host candidates."""
    if not isinstance(sdp, str) or not sdp.isascii() or len(sdp) > 11000:
        return False
    lines = sdp.splitlines()
    media = [line for line in lines if line.startswith("m=")]
    if not lines or lines[0] != "v=0" or len(media) != 1:
        return False
    if media[0].startswith("m=video "):
        if not re.fullmatch(r"m=video \d{1,5} UDP/TLS/RTP/SAVPF(?: \d{1,3})+", media[0]):
            return False
        directions = [line for line in lines if line in ("a=sendonly", "a=recvonly", "a=sendrecv", "a=inactive")]
        if directions != ["a=sendonly" if answer else "a=recvonly"]:
            return False
    elif not re.fullmatch(r"m=application \d{1,5} UDP/DTLS/SCTP webrtc-datachannel", media[0]):
        return False
    candidates = [line for line in lines if line.startswith("a=candidate:")]
    return (bool(candidates) and all(line.split()[6:8] == ["typ", "host"] for line in candidates)
            and all(len(line) <= 512 and line.startswith(("v=", "o=", "s=", "t=", "c=", "m=", "a=", "b="))
                    for line in lines))


class PhoneLinks:
    """One studio and one distinct phone session per short-lived pairing."""
    def __init__(self, seconds=120):
        self.seconds = seconds
        self.lock = threading.Lock()
        self.rooms = {}

    def forget(self, sid):
        with self.lock:
            for code, room in list(self.rooms.items()):
                if sid in (room["studio"], room["phone"], room.get("reserved")):
                    del self.rooms[code]

    @staticmethod
    def _expired(room, now):
        return (now >= room["until"] or now - room["studio_seen"] > 15 or
                (room["phone"] and now - room["phone_seen"] > 15))

    def streaming(self, sid):
        with self.lock:
            return any(room["studio"] == sid and room["answered"] and room["video"]
                       and not self._expired(room, time.monotonic()) for room in self.rooms.values())

    def active(self, code, sid):
        with self.lock:
            room = self.rooms.get(code)
            return bool(room and sid in (room.get("reserved"), room["phone"])
                        and not self._expired(room, time.monotonic()))

    def transfer_reservation(self, code, old, new):
        with self.lock:
            room = self.rooms.get(code)
            if not room or room.get("reserved") != old or self._expired(room, time.monotonic()):
                return False
            room["reserved"] = new
            return True

    def exchange(self, sid, data):
        if not isinstance(data, dict):
            return None
        action = data.get("action")
        if action not in ("create", "claim", "join", "answer", "poll", "close"):
            return None
        keys = {"action", "offer"} if action == "create" else {"action", "code"}
        if action == "claim":
            keys = {"action", "invite"}
            invite = data.get("invite")
            if not isinstance(invite, str) or not re.fullmatch("[0-9a-f]{32}", invite):
                return None
        if action == "answer":
            keys.add("answer")
        if set(data) != keys:
            return None
        if action in ("create", "answer") and not data_description(
                data.get("offer", data.get("answer")), answer=action == "answer"):
            return None
        code = data.get("code")
        if action not in ("create", "claim") and (not isinstance(code, str) or not re.fullmatch("[0-9a-f]{12}", code)):
            return None
        with self.lock:
            now = time.monotonic()
            for key, room in list(self.rooms.items()):
                if self._expired(room, now):
                    del self.rooms[key]
            if action in ("create", "claim", "join"):
                for key, room in self.rooms.items():
                    if sid in (room["studio"], room["phone"]):
                        return None
                    if sid == room.get("reserved") and (action != "join" or code != key):
                        return None
            if action == "claim":
                for key, room in self.rooms.items():
                    if secrets.compare_digest(room.get("invite", ""), invite):
                        del room["invite"]
                        room["reserved"] = sid
                        return {"code": key, "remaining": max(0, int((room["until"] - now) * 1000))}
                return None
            if action == "create":
                if len(self.rooms) >= 8:
                    return None
                code = secrets.token_hex(6)
                invite = secrets.token_hex(16)
                self.rooms[code] = dict(invite=invite, studio=sid, phone=None, offer=data["offer"], studio_seen=now,
                                        video="m=video " in data["offer"], until=now + 120, answered=False)
                return {"code": code, "invite": invite}
            room = self.rooms.get(code)
            if not room:
                return None
            if action == "join" and room["phone"] is None:
                if room.get("reserved", sid) != sid:
                    return None
                room.pop("reserved", None)
                room.pop("invite", None)
                room.update(phone=sid, phone_seen=now, until=now + self.seconds)
                return {"offer": room.pop("offer")}
            if sid not in (room["phone"], room["studio"], room.get("reserved")):
                return None
            if sid == room.get("reserved") and action != "close":
                return None
            if action == "close":
                del self.rooms[code]
                return {"active": False}
            if action == "answer" and room["phone"] == sid and not room["answered"]:
                if room["video"] != ("m=video " in data["answer"]):
                    return None
                room.update(answer=data["answer"], answered=True, phone_seen=now)
                return {"active": True}
            if action == "poll":
                studio = sid == room["studio"]
                room["studio_seen" if studio else "phone_seen"] = now
                if studio and "reserved" in room:
                    return {"active": True, "reserved": True}
                if studio and "answer" in room:
                    return {"active": True, "answer": room.pop("answer")}
                return {"active": True}
            return None
