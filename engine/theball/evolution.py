"""The main loop: generate -> compile -> test -> benchmark -> select -> repeat."""

from __future__ import annotations

import os
import threading
from concurrent.futures import ThreadPoolExecutor

from .config import Settings
from .evaluation.benchmark import benchmark, choose_inputs
from .evaluation.correctness import run_tests, same_output
from .evaluation.inputs import HOLDOUT_PLAN, MAIN_PLAN, InputGenerator, create_generator
from .events import Emit, Event
from .languages.cpp import CppAdapter
from .llm.base import LLM, LLMError
from .llm.prompts import SYSTEM, parse_variants, variants_prompt
from .models import Cancelled, EngineError, RunOptions, TestCase, Variant
from .output.report import build_report
from .runner.docker import DockerRunner
from .runner.limits import LocalRunner
from .selection import is_better, rank


def create_runner(settings: Settings, options: RunOptions) -> LocalRunner:
    if settings.sandbox == "docker":
        return DockerRunner(settings.docker_image, options.memory_limit_mb)
    return LocalRunner()


class Evolution:
    def __init__(
        self,
        source: str,
        samples: list[bytes],
        options: RunOptions,
        llm: LLM,
        settings: Settings,
        emit: Emit,
        cancel: threading.Event | None = None,
    ) -> None:
        if not samples:
            raise EngineError("Give at least one sample input")
        self.source = source
        self.samples = samples
        self.options = options
        self.llm = llm
        self.settings = settings
        self.emit_event = emit
        self.cancel = cancel or threading.Event()
        self.language = CppAdapter(options.std)
        self.variants: list[Variant] = []
        self.tests: list[tuple[TestCase, str]] = []
        self.binaries: dict[str, str] = {}
        self.warnings: list[str] = []
        self.seen: set[str] = set()
        self.input_count = 0

    # ---------- helpers ----------

    def emit(self, kind: str, **data) -> None:
        self.emit_event(Event(kind, data))

    def warn(self, message: str) -> None:
        self.warnings.append(message)
        self.emit("warning", message=message)

    def check_cancel(self) -> None:
        if self.cancel.is_set():
            raise Cancelled

    def on_wait(self, reason: str, seconds: float) -> None:
        self.emit("llm_wait", reason=reason, seconds=round(seconds, 1))

    def update(self, variant: Variant, status: str, **changes) -> None:
        variant.status = status
        for key, value in changes.items():
            setattr(variant, key, value)
        self.emit("variant", variant=variant.to_dict())

    def reject(self, variant: Variant, stage: str, error: str, **changes) -> None:
        self.update(variant, "rejected", stage=stage, error=error.strip()[:1500], **changes)

    # ---------- run ----------

    def run(self) -> dict:
        """Returns the report. Always ends with one finished/failed/cancelled event."""
        try:
            self.emit("status", message="Preparing the runner")
            self.runner = create_runner(self.settings, self.options)
            try:
                report = self._run()
            finally:
                self.runner.close()
        except Cancelled:
            self.emit("cancelled")
            raise
        except EngineError as exc:
            self.emit("failed", error=str(exc))
            raise
        except Exception as exc:
            self.emit("failed", error=f"Internal error: {type(exc).__name__}: {exc}")
            raise
        self.emit("finished", report=report)
        return report

    def _run(self) -> dict:
        original = self._prepare_original()
        generator = self._prepare_tests()
        self.bench_inputs = choose_inputs(self.tests)
        self.emit("status", message="Benchmarking the original")
        self._measure([original])
        if original.score is None:
            raise EngineError("The original program failed during the benchmark")
        self.emit("baseline", score=original.to_dict()["score"])
        if original.score.time_ms < 10:
            self.warn(
                "The original finishes in a few milliseconds even on the largest input found. "
                "Timing differences may be noise; add a bigger sample input."
            )

        best = original
        stale = 0
        for number in range(1, self.options.generations + 1):
            self.check_cancel()
            self.emit("generation_started", number=number, total=self.options.generations)
            try:
                created = self._create_generation(number)
            except LLMError as exc:
                if number == 1:
                    raise
                self.warn(f"Stopped early: {exc}")
                break
            self._evaluate(created)
            leader = rank(self.variants)[0]
            if leader is not best:
                best, stale = leader, 0
                self.emit("new_best", id=best.id, score=best.to_dict()["score"])
            else:
                stale += 1
            self.emit("generation_finished", number=number, best_id=best.id)
            if stale >= self.options.patience:
                self.emit("status", message="No improvement, stopping early")
                break
        return self._finalize(original, generator)

    # ---------- preparation ----------

    def _prepare_original(self) -> Variant:
        self.emit("status", message="Compiling the original")
        original = Variant("g0", 0, self.source, idea="Original program")
        self.variants.append(original)
        self.seen.add(self.language.fingerprint(self.source))
        built = self.language.build(self.runner, "g0", self.source)
        if not built.ok:
            raise EngineError(f"Your program does not compile:\n{built.message[:1500]}")
        self.binaries["g0"] = built.binary
        checked = self.language.build_checked(self.runner, "g0-checked", self.source)
        self.checked_original = checked.binary if checked.ok else ""
        if not checked.ok:
            self.warn("The sanitizer build of the original failed, so sanitizer checks are skipped.")
        return original

    def _add_test(self, name: str, data: bytes) -> tuple[tuple[TestCase, str] | None, str]:
        """Record what the original prints. Returns (test, problem)."""
        self.check_cancel()
        self.input_count += 1
        path = self.runner.add_input(f"input{self.input_count}", data)
        limits = (self.options.time_limit_s, self.options.memory_limit_mb)
        first = self.runner.run(self.binaries["g0"], path, *limits)
        if not first.ok:
            return None, f"the original {first.problem()}"
        second = self.runner.run(self.binaries["g0"], path, *limits)
        if not second.ok or not same_output(
            first.stdout, second.stdout, self.options.float_tolerance
        ):
            return None, "the original gives a different output on every run (random or time based)"
        test = TestCase(name, data, first.stdout, min(first.cpu_ms, second.cpu_ms))
        if self.checked_original:
            timeout = 5 + test.baseline_ms / 1000 * 30
            checked = self.runner.run(
                self.checked_original, path, timeout, self.options.memory_limit_mb, True
            )
            test.sanitize = checked.ok
        else:
            test.sanitize = False
        return (test, path), ""

    def _prepare_tests(self) -> InputGenerator | None:
        self.emit("status", message="Recording the original's output on your samples")
        for number, data in enumerate(self.samples, 1):
            test, problem = self._add_test(f"sample {number}", data)
            if test is None:
                raise EngineError(f"Sample input {number}: {problem}")
            if self.checked_original and not test[0].sanitize:
                self.warn(
                    f"Sample {number}: your original program itself has a memory error or undefined "
                    "behaviour here. Its output may not be reliable."
                )
            self.tests.append(test)

        self.emit("status", message="Asking the AI for a test input generator")

        def accepts(data: bytes) -> str:
            test, problem = self._add_test("trial", data)
            if test and self.checked_original and not test[0].sanitize:
                return "this input makes the original read out of bounds or overflow; it is not valid"
            return problem

        generator, problem = create_generator(
            self.runner, self.language, self.llm, self.source, self.samples,
            self.options, accepts, self.cancel, self.on_wait,
        )  # fmt: skip
        if generator is None:
            self.warn(
                f"No extra tests could be made ({problem[:300]}). "
                "Only your samples are used, so correctness is much less certain."
            )
        else:
            self.emit("status", message="Creating test inputs")
            self.tests += self._generate(generator, MAIN_PLAN)
        self.emit(
            "tests_ready",
            total=len(self.tests),
            samples=len(self.samples),
            generated=len(self.tests) - len(self.samples),
        )
        return generator

    def _generate(self, generator: InputGenerator, plan) -> list[tuple[TestCase, str]]:
        """Inputs the original cannot handle in time or cleanly are left out."""
        known = {test.data for test, _ in self.tests}
        tests = []
        for level, seed in plan:
            data, problem = generator.make(level, seed)
            if problem or data in known:
                continue
            known.add(data)
            test, _ = self._add_test(f"generated level {level} seed {seed}", data)
            if test and (test[0].sanitize or not self.checked_original):
                tests.append(test)
        return tests

    # ---------- one generation ----------

    def _create_generation(self, number: int) -> list[Variant]:
        parents = rank(self.variants)[: self.options.survivors]
        prompt = variants_prompt(
            self.language.name,
            self.language.fence,
            self.source,
            self.samples,
            self.options.constraints,
            self.options.population,
            parents,
            [v for v in self.variants if v.status == "rejected"],
        )
        self.emit("status", message=f"Generation {number}: asking the AI for variants")
        system = SYSTEM.format(language=self.language.name)
        for _ in range(2):
            reply = self.llm.ask(system, prompt, self.cancel, self.on_wait)
            parsed = parse_variants(reply.text)[: self.options.population]
            if parsed:
                break
        else:
            raise LLMError("The AI answered without any complete program")

        parent_ids = {p.id for p in parents}
        created = []
        for index, item in enumerate(parsed, 1):
            variant = Variant(
                id=f"g{number}-v{index}",
                generation=number,
                code=item.code,
                idea=item.idea,
                parent_ids=[item.parent if item.parent in parent_ids else parents[0].id],
                provider=reply.provider,
            )
            self.variants.append(variant)
            self.update(variant, "pending")
            fingerprint = self.language.fingerprint(item.code)
            if fingerprint in self.seen:
                self.reject(variant, "duplicate", "Same code as an earlier variant")
            elif reason := self.language.forbidden(item.code, self.source):
                self.reject(variant, "policy", f"Not allowed: {reason}")
            else:
                self.seen.add(fingerprint)
                created.append(variant)
        return created

    def _evaluate(self, variants: list[Variant]) -> None:
        for variant in variants:
            self.update(variant, "compiling")
        need_checked = bool(self.checked_original)

        def build(variant: Variant):
            normal = self.language.build(self.runner, variant.id, variant.code)
            checked = None
            if normal.ok and need_checked:
                checked = self.language.build_checked(
                    self.runner, f"{variant.id}-checked", variant.code
                )
            return normal, checked

        # Compiling in parallel is fine. Tests and benchmarks run one at a time.
        with ThreadPoolExecutor(min(4, os.cpu_count() or 1)) as pool:
            builds = list(pool.map(build, variants))
        self.check_cancel()

        passed = []
        for variant, (normal, checked) in zip(variants, builds):
            if not normal.ok or (checked and not checked.ok):
                message = normal.message if not normal.ok else checked.message
                self.reject(variant, "compile", message)
                continue
            self.binaries[variant.id] = normal.binary
            self.update(variant, "testing", tests_total=len(self.tests))
            count, problem, stage = self._test(
                normal.binary, checked.binary if checked else "", self.tests
            )
            if problem:
                self.reject(variant, stage, problem, tests_passed=count)
                continue
            self.update(variant, "benchmarking", tests_passed=count)
            passed.append(variant)
        self._measure(passed)

    def _test(self, binary: str, checked: str, tests) -> tuple[int, str, str]:
        options = self.options
        common = (options.float_tolerance, options.time_limit_s, options.memory_limit_mb)
        count, problem = run_tests(self.runner, binary, tests, *common, False, self.check_cancel)
        if problem:
            return count, problem, "tests"
        if checked:
            subset = [t for t in tests if t[0].sanitize]
            _, problem = run_tests(self.runner, checked, subset, *common, True, self.check_cancel)
        return count, problem, "sanitizer" if problem else ""

    def _benchmark(self, variants: list[Variant], runs: int):
        return benchmark(
            self.runner,
            {v.id: (self.binaries[v.id], v.code) for v in variants},
            self.bench_inputs,
            runs,
            self.options.time_limit_s,
            self.options.memory_limit_mb,
            self.check_cancel,
        )

    def _measure(self, variants: list[Variant]) -> None:
        if not variants:
            return
        scores = self._benchmark(variants, self.options.bench_runs)
        for variant in variants:
            if variant.id in scores:
                self.update(variant, "passed", score=scores[variant.id])
            else:
                self.reject(variant, "benchmark", "Failed or timed out during the benchmark")

    # ---------- final check ----------

    def _finalize(self, original: Variant, generator: InputGenerator | None) -> dict:
        self.emit("status", message="Final check on unseen inputs")
        holdout = self._generate(generator, HOLDOUT_PLAN) if generator else []
        best = original
        before = after = original.score
        checked_count = 0
        for candidate in [v for v in rank(self.variants) if v is not original]:
            if checked_count == 3:
                break
            checked_count += 1
            checked = f"{self.binaries[candidate.id]}-checked" if self.checked_original else ""
            _, problem, _ = self._test(self.binaries[candidate.id], checked, holdout)
            if problem:
                self.reject(candidate, "final check", problem)
                continue
            # Both programs measured side by side, so the comparison is fair.
            scores = self._benchmark([original, candidate], self.options.bench_runs + 4)
            if original.id not in scores or candidate.id not in scores:
                continue
            new, old = scores[candidate.id], scores[original.id]
            if is_better(new.time_ms, new.memory_kb, old.time_ms, old.memory_kb):
                best, before, after = candidate, old, new
                break
        return build_report(
            original=original,
            best=best,
            before=before,
            after=after,
            variants=self.variants,
            tests=len(self.tests),
            holdout=len(holdout),
            warnings=self.warnings,
            sandbox=self.runner.kind,
        )
