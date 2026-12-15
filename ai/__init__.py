"""Common inference contract and transport errors."""

from typing import Protocol

import requests


class AIProvider(Protocol):
    model: str

    def analyze_image(self, image_bytes: bytes, mime_type: str, prompt: str) -> str:
        """Return JSON text for the application's component validator."""
        ...

    def chat(self, system_prompt: str, user_message: str) -> str: ...


class ProviderError(Exception):
    """A safe public message, independent of raw transport errors and bodies."""

    def __init__(self, code: str, status: int, message: str):
        super().__init__(message)
        self.code = code
        self.status = status


def malformed_response():
    return ProviderError("malformed_response", 502, "The model returned an unreadable response.")


def post_json(provider, url, body, timeout, *, headers=None, missing_model=None):
    try:
        response = requests.post(
            url, json=body, headers=headers, timeout=(3, timeout), allow_redirects=False
        )
    except requests.Timeout:
        raise ProviderError("timeout", 504, f"{provider} took too long to respond.") from None
    except requests.ConnectionError:
        message = ("Ollama is not running locally. Start Ollama and try again."
                   if provider == "Ollama" else f"Could not connect to {provider}.")
        raise ProviderError("connection", 503, message) from None
    except requests.RequestException:
        raise ProviderError("transport", 502, f"Could not complete the {provider} request.") from None

    status = response.status_code
    if status == 429:
        raise ProviderError("rate_limited", 429, f"{provider} rate limit reached.")
    if status == 503:
        raise ProviderError("unavailable", 503, f"{provider} is temporarily unavailable.")
    if status == 404 and missing_model:
        raise ProviderError("missing_model", 502, missing_model)
    if status != 200:
        raise ProviderError("http_error", 502, f"{provider} returned HTTP {status}.")
    try:
        return response.json()
    except ValueError:
        raise malformed_response() from None
