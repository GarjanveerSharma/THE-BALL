"""Does a program give the same output as the original?"""

from __future__ import annotations

import math
from collections.abc import Callable

from ..models import TestCase
from ..runner.limits import LocalRunner


def normalize(output: bytes) -> bytes:
    """Ignore spaces at line ends and blank lines at the end of the output."""
    return b"\n".join(line.rstrip() for line in output.rstrip().split(b"\n"))


def same_output(expected: bytes, actual: bytes, tolerance: float | None) -> bool:
    if normalize(expected) == normalize(actual):
        return True
    if tolerance is None:
        return False
    left, right = expected.split(), actual.split()
    return len(left) == len(right) and all(
        a == b or _close(a, b, tolerance) for a, b in zip(left, right)
    )


def _close(a: bytes, b: bytes, tolerance: float) -> bool:
    # Only real decimals get a tolerance. Integers must match exactly.
    if not any(c in a + b for c in b".eE"):
        return False
    try:
        return math.isclose(float(a), float(b), rel_tol=tolerance, abs_tol=tolerance)
    except ValueError:
        return False


def _preview(data: bytes, limit: int = 80) -> str:
    text = data.decode("utf-8", "replace").strip()
    return repr(text if len(text) <= limit else text[:limit] + "...")


def run_tests(
    runner: LocalRunner,
    binary: str,
    tests: list[tuple[TestCase, str]],
    tolerance: float | None,
    time_limit_s: float,
    memory_mb: int,
    sanitize: bool,
    check_cancel: Callable[[], None],
) -> tuple[int, str]:
    """Returns (tests passed, first problem or "")."""
    for passed, (test, path) in enumerate(tests):
        check_cancel()
        if sanitize:
            limit = 5 + test.baseline_ms / 1000 * 30
        else:
            # No need to wait for a variant that is far slower than the original.
            limit = min(time_limit_s, 0.5 + test.baseline_ms / 1000 * 4)
        result = runner.run(binary, path, limit, memory_mb, sanitize)
        if not result.ok:
            problem = _sanitizer_message(result.stderr) if sanitize else ""
            return passed, f"{test.name}: {problem or result.problem()}"
        if not same_output(test.expected, result.stdout, tolerance):
            detail = f"{test.name}: wrong output"
            if len(test.data) <= 200:
                detail += (
                    f" for input {_preview(test.data, 200)}, expected {_preview(test.expected)},"
                    f" got {_preview(result.stdout)}"
                )
            return passed, detail
    return len(tests), ""


def _sanitizer_message(stderr: str) -> str:
    for line in stderr.splitlines():
        if "ERROR: AddressSanitizer" in line or "runtime error:" in line:
            return line.split("ERROR: ")[-1].split(" on address")[0].strip()[:250]
    return ""
