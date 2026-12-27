"""Plain data objects shared by the whole engine."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field


class EngineError(Exception):
    """A problem the user can understand and fix."""


class Cancelled(Exception):
    """The user stopped the run."""


@dataclass
class RunOptions:
    generations: int = 3
    population: int = 4  # variants requested per generation
    survivors: int = 2  # best ones that become parents
    patience: int = 2  # stop after this many generations without a new best
    bench_runs: int = 7
    time_limit_s: float = 5.0
    memory_limit_mb: int = 512
    std: str = "gnu++17"
    float_tolerance: float | None = None
    constraints: str = ""  # free text, e.g. "1 <= n <= 200000"


@dataclass
class TestCase:
    __test__ = False  # tells pytest this is not a test class

    name: str
    data: bytes
    expected: bytes = b""
    baseline_ms: float = 0.0
    sanitize: bool = True


@dataclass
class Score:
    time_ms: float  # median CPU time, summed over the benchmark inputs
    wall_ms: float
    memory_kb: int
    code_size: int


@dataclass
class Variant:
    id: str
    generation: int
    code: str
    idea: str = ""
    parent_ids: list[str] = field(default_factory=list)
    provider: str = ""
    # pending -> compiling -> testing -> benchmarking -> passed, or rejected
    status: str = "pending"
    stage: str = ""  # where it was rejected
    error: str = ""
    tests_passed: int = 0
    tests_total: int = 0
    score: Score | None = None

    def to_dict(self) -> dict:
        return asdict(self)
