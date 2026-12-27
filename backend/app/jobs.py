"""Runs the engine in the background, one job at a time.

Two jobs at once would disturb each other's benchmarks, so extra runs wait.
"""

from __future__ import annotations

import logging
import queue
import threading
import uuid
from collections.abc import Callable

from theball.config import Settings
from theball.events import Event
from theball.evolution import Evolution
from theball.llm.base import LLM, create_llm
from theball.models import Cancelled, EngineError, RunOptions

from .schemas import RunCreate
from .storage import Storage

log = logging.getLogger("theball.jobs")
MAX_QUEUED = 20


class QueueFull(Exception):
    pass


class JobManager:
    def __init__(
        self,
        storage: Storage,
        settings: Settings,
        llm_factory: Callable[[Settings], LLM] = create_llm,
    ) -> None:
        self.storage = storage
        self.settings = settings
        self.llm_factory = llm_factory
        self.queue: queue.Queue[tuple[str, RunCreate] | None] = queue.Queue()
        self.cancels: dict[str, threading.Event] = {}
        self.lock = threading.Lock()
        self.thread = threading.Thread(target=self._work, name="theball-worker", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        with self.lock:
            for cancel in self.cancels.values():
                cancel.set()
        self.queue.put(None)
        self.thread.join(timeout=30)

    def submit(self, request: RunCreate) -> str:
        with self.lock:
            if len(self.cancels) >= MAX_QUEUED:
                raise QueueFull
            run_id = uuid.uuid4().hex
            self.storage.create_run(run_id, request.name, request.model_dump())
            self.cancels[run_id] = threading.Event()
            self.queue.put((run_id, request))
        return run_id

    def cancel(self, run_id: str) -> bool:
        """False if the run is not active any more."""
        with self.lock:
            cancel = self.cancels.get(run_id)
            if cancel:
                cancel.set()
            return cancel is not None

    def _work(self) -> None:
        while (job := self.queue.get()) is not None:
            run_id, request = job
            try:
                self._run(run_id, request, self.cancels[run_id])
            except Exception:
                log.exception("Run %s crashed", run_id)
            finally:
                with self.lock:
                    self.cancels.pop(run_id, None)

    def _run(self, run_id: str, request: RunCreate, cancel: threading.Event) -> None:
        def emit(event: Event) -> None:
            self.storage.add_event(run_id, event)

        if cancel.is_set():
            emit(Event("cancelled", {}))
            return
        self.storage.set_running(run_id)
        options = RunOptions(**request.model_dump(exclude={"name", "source", "inputs"}))
        samples = [text.replace("\r\n", "\n").encode() for text in request.inputs]
        try:
            llm = self.llm_factory(self.settings)
        except EngineError as exc:
            emit(Event("failed", {"error": str(exc)}))
            return
        try:
            Evolution(request.source, samples, options, llm, self.settings, emit, cancel).run()
        except (Cancelled, EngineError):
            pass  # the engine already emitted the final event
