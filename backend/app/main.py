"""The Ball API. Start it from the project root:

uvicorn app.main:app --app-dir backend --port 8000 --timeout-graceful-shutdown 3
"""

from __future__ import annotations

import os
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from theball import __version__
from theball.config import Settings, load_settings
from theball.llm.base import create_llm

from .jobs import JobManager
from .routes import runs, stream
from .schemas import Health
from .storage import Storage

ROOT = Path(__file__).resolve().parents[2]


def create_app(
    settings: Settings | None = None, db_path: Path | None = None, llm_factory=create_llm
) -> FastAPI:
    settings = settings or load_settings()
    db_path = db_path or Path(os.getenv("THEBALL_DB") or ROOT / "data" / "theball.db")
    origins = os.getenv("THEBALL_ORIGINS") or "http://localhost:3000,http://127.0.0.1:3000"

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.stopping = False
        app.state.storage = Storage(db_path)
        app.state.jobs = JobManager(app.state.storage, settings, llm_factory)
        app.state.jobs.start()
        yield
        app.state.stopping = True
        app.state.jobs.stop()
        app.state.storage.close()

    app = FastAPI(title="The Ball", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in origins.split(",")],
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "Last-Event-ID"],
    )
    # This API runs programs, so it only answers requests addressed to this computer.
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )
    app.include_router(runs.router)
    app.include_router(stream.router)

    @app.get("/api/health", response_model=Health)
    def health(request: Request):
        tool = "docker" if settings.sandbox == "docker" else "g++"
        found = shutil.which(tool) is not None
        problems = [] if found else [f"{tool} is not installed"]
        if not (settings.gemini_api_key or settings.groq_api_key):
            problems.append("No API key. Set GEMINI_API_KEY or GROQ_API_KEY in .env")
        return Health(
            ok=not problems,
            compiler=found,
            gemini_key=bool(settings.gemini_api_key),
            groq_key=bool(settings.groq_api_key),
            sandbox=settings.sandbox,
            problems=problems,
        )

    return app


app = create_app()
