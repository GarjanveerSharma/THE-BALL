"""Measures speed and memory."""

from __future__ import annotations

from collections.abc import Callable
from statistics import median

from ..models import EngineError, Score, TestCase
from ..runner.limits import LocalRunner


def choose_inputs(tests: list[tuple[TestCase, str]], count: int = 3) -> list[tuple[TestCase, str]]:
    """The inputs that make the original work hardest."""
    return sorted(tests, key=lambda t: t[0].baseline_ms, reverse=True)[:count]


def benchmark(
    runner: LocalRunner,
    programs: dict[str, tuple[str, str]],  # id -> (binary, code)
    inputs: list[tuple[TestCase, str]],
    runs: int,
    time_limit_s: float,
    memory_mb: int,
    check_cancel: Callable[[], None],
) -> dict[str, Score]:
    """Median CPU time per input, summed. Programs take turns, so a slow moment
    on the machine hits all of them equally. A program that fails is left out."""
    totals = {pid: [0.0, 0.0, 0] for pid in programs}
    for test, path in inputs:
        repeat = min(runs, 3) if test.baseline_ms > 1000 else runs
        samples: dict[str, list] = {pid: [] for pid in totals}
        for _ in range(repeat):
            for pid in list(totals):
                check_cancel()
                result = runner.run(programs[pid][0], path, time_limit_s * 1.5, memory_mb)
                if result.ok:
                    samples[pid].append(result)
                else:
                    del totals[pid]
        for pid, total in totals.items():
            total[0] += median(r.cpu_ms for r in samples[pid])
            total[1] += median(r.wall_ms for r in samples[pid])
            total[2] = max(total[2], max(r.memory_kb for r in samples[pid]))
    if not inputs:
        raise EngineError("No benchmark inputs")
    return {
        pid: Score(
            time_ms=round(cpu, 3),
            wall_ms=round(wall, 3),
            memory_kb=memory,
            code_size=len("".join(programs[pid][1].split())),
        )
        for pid, (cpu, wall, memory) in totals.items()
    }
