"""Common LLM interface, with retries and a backup provider."""

from __future__ import annotations

import re
import threading
from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass

import httpx

from ..config import Settings
from ..models import Cancelled, EngineError


@dataclass
class LLMReply:
    text: str
    provider: str


class LLMError(EngineError):
    def __init__(self, message: str, retry: bool = False, wait_s: float | None = None) -> None:
        super().__init__(message)
        self.retry = retry
        self.wait_s = wait_s


class Provider(ABC):
    name: str

    def __init__(self, client: httpx.Client) -> None:
        self.client = client

    @abstractmethod
    def generate(self, system: str, prompt: str) -> str: ...

    def _post(self, url: str, headers: dict, body: dict) -> dict:
        try:
            response = self.client.post(url, headers=headers, json=body)
        except httpx.HTTPError as exc:
            raise LLMError(f"{self.name}: network problem ({type(exc).__name__})", retry=True) from exc
        if response.status_code != 200:
            raise self._error(response)
        try:
            return response.json()
        except ValueError as exc:
            raise LLMError(f"{self.name}: unreadable reply", retry=True) from exc

    def _error(self, response: httpx.Response) -> LLMError:
        code = response.status_code
        try:
            detail = response.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            detail = response.text
        wait = None
        try:
            wait = float(response.headers.get("retry-after", ""))
        except ValueError:
            # Gemini puts the delay in the body: "retryDelay": "17s"
            if found := re.search(r'"retryDelay":\s*"([\d.]+)s"', response.text):
                wait = float(found[1])
        return LLMError(
            f"{self.name}: HTTP {code}: {str(detail)[:300]}",
            retry=code in (408, 429) or code >= 500,
            wait_s=wait,
        )


class LLM:
    """Tries each provider in order. Rate limits are waited out, then skipped."""

    def __init__(
        self,
        providers: list[Provider],
        attempts: int = 3,
        max_wait_s: float = 65,
        backoff_s: float = 4,
    ) -> None:
        if not providers:
            raise EngineError("No API key found. Set GEMINI_API_KEY or GROQ_API_KEY in .env")
        self.providers = providers
        self.attempts = attempts
        self.max_wait_s = max_wait_s
        self.backoff_s = backoff_s

    def ask(
        self,
        system: str,
        prompt: str,
        cancel: threading.Event,
        on_wait: Callable[[str, float], None],
    ) -> LLMReply:
        problems = []
        for provider in self.providers:
            for attempt in range(self.attempts):
                if cancel.is_set():
                    raise Cancelled
                try:
                    return LLMReply(provider.generate(system, prompt), provider.name)
                except LLMError as exc:
                    last = exc
                wait = last.wait_s if last.wait_s is not None else self.backoff_s * 2**attempt
                # A very long wait means the daily quota is used up.
                if not last.retry or wait > self.max_wait_s or attempt == self.attempts - 1:
                    break
                on_wait(str(last), wait)
                if cancel.wait(wait):
                    raise Cancelled
            problems.append(str(last))
        raise LLMError("AI request failed. " + " | ".join(problems))


def create_llm(settings: Settings) -> LLM:
    from .gemini import GeminiProvider
    from .groq import GroqProvider

    client = httpx.Client(timeout=httpx.Timeout(180, connect=15))
    providers: list[Provider] = []
    if settings.gemini_api_key:
        providers.append(GeminiProvider(client, settings.gemini_api_key, settings.gemini_model))
    if settings.groq_api_key:
        providers.append(
            GroqProvider(client, settings.groq_api_key, settings.groq_model, settings.groq_max_tokens)
        )
    return LLM(providers)
