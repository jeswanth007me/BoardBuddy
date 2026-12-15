"""Local inference with a single non-queueing lock for both operations."""

import base64

from . import ProviderError, malformed_response, post_json


class OllamaProvider:
    def __init__(self, model, url, lock):
        self.model = model
        self.url = url
        self.lock = lock

    def analyze_image(self, image_bytes, mime_type, prompt):
        image = base64.b64encode(image_bytes).decode("ascii")
        return self._generate([{"role": "user", "content": prompt, "images": [image]}], vision=True)

    def chat(self, system_prompt, user_message):
        return self._generate([
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ], vision=False)

    def _generate(self, messages, *, vision):
        body = {
            "model": self.model,
            "stream": False,
            "messages": messages,
            "options": {"num_predict": 250 if vision else 180, "temperature": 0.1 if vision else 0.2},
        }
        if vision:
            body["format"] = "json"

        if not self.lock.acquire(blocking=False):
            raise ProviderError("busy", 503, "Local AI is currently busy. Please retry in a few seconds.")
        try:
            result = post_json(
                "Ollama", f"{self.url}/api/chat", body, 35 if vision else 25,
                missing_model=f"Model {self.model} was not found by Ollama. Run: ollama pull {self.model}",
            )
            try:
                content = result["message"]["content"]
            except (KeyError, TypeError):
                raise malformed_response() from None
            if not isinstance(content, str) or not content.strip():
                raise malformed_response()
            return content
        finally:
            self.lock.release()
