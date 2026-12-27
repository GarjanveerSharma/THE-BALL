"""Groq (OpenAI-compatible API), used as the backup."""

from __future__ import annotations

import httpx

from .base import LLMError, Provider

URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqProvider(Provider):
    def __init__(self, client: httpx.Client, key: str, model: str, max_tokens: int) -> None:
        super().__init__(client)
        self.key = key
        self.model = model
        self.max_tokens = max_tokens
        self.name = f"groq/{model}"

    def generate(self, system: str, prompt: str) -> str:
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
            "max_completion_tokens": self.max_tokens,
        }
        if "gpt-oss" in self.model:
            body["reasoning_effort"] = "low"  # saves free-tier tokens
        data = self._post(URL, {"Authorization": f"Bearer {self.key}"}, body)
        choice = (data.get("choices") or [{}])[0]
        text = (choice.get("message") or {}).get("content") or ""
        if not text.strip():
            raise LLMError(f"{self.name}: empty reply ({choice.get('finish_reason')})", retry=True)
        return text
