"""Live updates. The CLI draws them, the backend stores and streams them."""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field

# Event types:
#   status, warning, baseline, tests_ready, generation_started, variant,
#   new_best, generation_finished, llm_wait, finished, failed, cancelled
TERMINAL = {"finished", "failed", "cancelled"}


@dataclass
class Event:
    type: str
    data: dict
    ts: float = field(default_factory=time.time)


Emit = Callable[[Event], None]
