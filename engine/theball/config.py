"""Settings, read from environment variables and the nearest .env file."""

from __future__ import annotations

import os
from dataclasses import dataclass, field

from dotenv import find_dotenv, load_dotenv


@dataclass(frozen=True)
class Settings:
    # repr=False keeps the keys out of logs and tracebacks.
    gemini_api_key: str = field(default="", repr=False)
    gemini_model: str = "gemini-3.5-flash"
    groq_api_key: str = field(default="", repr=False)
    groq_model: str = "openai/gpt-oss-120b"
    groq_max_tokens: int = 6000
    sandbox: str = "local"  # "local" or "docker"
    docker_image: str = "theball-sandbox"


def load_settings() -> Settings:
    load_dotenv(find_dotenv(usecwd=True))

    def env(name: str, default: str) -> str:
        return os.getenv(name, "").strip() or default

    sandbox = env("THEBALL_SANDBOX", "local").lower()
    if sandbox not in ("local", "docker"):
        raise ValueError("THEBALL_SANDBOX must be 'local' or 'docker'")
    return Settings(
        gemini_api_key=env("GEMINI_API_KEY", ""),
        gemini_model=env("GEMINI_MODEL", Settings.gemini_model),
        groq_api_key=env("GROQ_API_KEY", ""),
        groq_model=env("GROQ_MODEL", Settings.groq_model),
        groq_max_tokens=int(env("GROQ_MAX_TOKENS", str(Settings.groq_max_tokens))),
        sandbox=sandbox,
        docker_image=env("THEBALL_DOCKER_IMAGE", Settings.docker_image),
    )
