"""Google Gemini."""

from __future__ import annotations

import httpx

from .base import LLMError, Provider

URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiProvider(Provider):
    def __init__(self, client: httpx.Client, key: str, model: str) -> None:
        super().__init__(client)
        self.key = key
        self.model = model
        self.name = f"gemini/{model}"

    def generate(self, system: str, prompt: str) -> str:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"maxOutputTokens": 32768},
        }
        # The key goes in a header, so it never shows up in URLs or logs.
        data = self._post(URL.format(model=self.model), {"x-goog-api-key": self.key}, body)
        candidate = (data.get("candidates") or [{}])[0]
        parts = (candidate.get("content") or {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        if not text.strip():
            reason = candidate.get("finishReason") or data.get("promptFeedback") or "unknown"
            raise LLMError(f"{self.name}: empty reply ({reason})", retry=True)
        return text
