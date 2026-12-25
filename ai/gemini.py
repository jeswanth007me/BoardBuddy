"""Gemini REST adapter. Teacher image requests require explicit server and image approval."""

import base64
import json
import os
import re

from . import ProviderError, malformed_response, post_json


DEFAULT_MODEL = "gemini-3.5-flash-lite"
COMPONENT_SCHEMA = {
    "type": "object",
    "required": ["components"],
    "properties": {
        "components": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "evidence": {"type": "string"},
                    "uncertainty": {"type": "string"},
                },
                "required": ["name", "evidence", "uncertainty"],
            },
        }
    },
}


class GeminiProvider:
    def __init__(self):
        self.model = os.environ.get("BOARDBUDDY_GEMINI_MODEL", DEFAULT_MODEL).strip()
        self._key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not self._key or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", self.model):
            raise ProviderError("configuration", 503, "Gemini configuration is missing or invalid.")

    def chat(self, system_prompt, user_message):
        return self._generate({
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_message}]}],
            "generationConfig": {"temperature": 0.2},
        }, timeout=25)

    def analyze_image(self, image_bytes, mime_type, prompt):
        image = {"mimeType": mime_type, "data": base64.b64encode(image_bytes).decode("ascii")}
        text = self._generate({
            "contents": [{"role": "user", "parts": [{"text": prompt}, {"inlineData": image}]}],
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
                "responseJsonSchema": COMPONENT_SCHEMA,
            },
        }, timeout=35)
        try:
            payload = json.loads(text)
        except ValueError:
            raise malformed_response() from None
        # Field validation and confirmation remain the application's responsibility.
        if not isinstance(payload, dict) or not isinstance(payload.get("components"), list):
            raise malformed_response()
        return text

    def _generate(self, body, timeout):
        result = post_json(
            "Gemini",
            f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
            body, timeout, headers={"x-goog-api-key": self._key},
        )
        try:
            candidate = result["candidates"][0]
            if candidate["finishReason"] != "STOP":
                raise ProviderError("incomplete", 502, "Gemini did not return a complete answer.")
            parts = candidate["content"]["parts"]
            if not isinstance(parts, list):
                raise malformed_response()
            text = "".join(part["text"] for part in parts if not part.get("thought"))
        except (KeyError, IndexError, AttributeError, TypeError):
            raise malformed_response() from None
        if not text.strip():
            raise malformed_response()
        return text
