"""What the API accepts and returns."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

Status = Literal["queued", "running", "finished", "failed", "cancelled"]
SampleInput = Annotated[str, StringConstraints(max_length=2_000_000)]


class RunCreate(BaseModel):
    name: str = Field("Untitled", min_length=1, max_length=100)
    source: str = Field(min_length=1, max_length=100_000)
    inputs: list[SampleInput] = Field(min_length=1, max_length=10)
    constraints: str = Field("", max_length=2000)
    generations: int = Field(3, ge=1, le=10)
    population: int = Field(4, ge=1, le=8)
    time_limit_s: float = Field(5, ge=0.5, le=20)
    memory_limit_mb: int = Field(512, ge=32, le=2048)
    std: Literal["c++17", "gnu++17", "c++20", "gnu++20"] = "gnu++17"
    float_tolerance: float | None = Field(None, gt=0, le=0.1)


class RunSummary(BaseModel):
    id: str
    name: str
    status: Status
    created_at: float
    finished_at: float | None = None
    error: str | None = None
    speedup: float | None = None


class RunDetail(RunSummary):
    request: RunCreate
    variants: list[dict]
    report: dict | None = None
    last_event_id: int = 0


class Health(BaseModel):
    ok: bool
    compiler: bool
    gemini_key: bool
    groq_key: bool
    sandbox: str
    problems: list[str]
