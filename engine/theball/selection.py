"""Ranking: time first, then memory, then code size."""

from __future__ import annotations

from .models import Variant

TIME_TIE = 0.03  # differences below 3% are treated as measurement noise
MEMORY_TIE = 0.05


def _groups(items: list[Variant], key, tolerance: float) -> list[list[Variant]]:
    """Split sorted items into groups whose values are practically equal."""
    groups: list[list[Variant]] = []
    for item in sorted(items, key=key):
        if groups and key(item) <= key(groups[-1][0]) * (1 + tolerance):
            groups[-1].append(item)
        else:
            groups.append([item])
    return groups


def rank(variants: list[Variant]) -> list[Variant]:
    usable = [v for v in variants if v.status == "passed" and v.score]
    ordered: list[Variant] = []
    for same_time in _groups(usable, lambda v: v.score.time_ms, TIME_TIE):
        for same_memory in _groups(same_time, lambda v: v.score.memory_kb, MEMORY_TIE):
            ordered += sorted(same_memory, key=lambda v: v.score.code_size)
    return ordered


def is_better(new_ms: float, new_kb: int, old_ms: float, old_kb: int) -> bool:
    """A real win: clearly faster, or equally fast with clearly less memory."""
    if new_ms < old_ms * (1 - TIME_TIE):
        return True
    return new_ms <= old_ms * (1 + TIME_TIE) and new_kb < old_kb * 0.9
