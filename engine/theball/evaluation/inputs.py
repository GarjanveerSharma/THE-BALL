"""Builds extra test inputs with an AI-written generator program."""

from __future__ import annotations

import threading
from collections.abc import Callable

from ..languages.base import LanguageAdapter
from ..llm.base import LLM, LLMError
from ..llm.prompts import SYSTEM, generator_prompt, parse_code
from ..models import RunOptions
from ..runner.limits import LocalRunner

# (level, seed). Level 0 is edge cases, level 5 is the maximum size.
MAIN_PLAN = [(0, s) for s in range(6)] + [(1, s) for s in range(8)] + [
    (2, 1), (2, 2), (2, 3), (3, 1), (3, 2), (4, 1), (4, 2), (5, 1), (5, 2),
]  # fmt: skip
# Never shown to any variant until the final check.
HOLDOUT_PLAN = [(1, s) for s in range(100, 110)] + [(2, 101), (2, 102), (3, 101), (4, 101)]


class InputGenerator:
    def __init__(self, runner: LocalRunner, binary: str, options: RunOptions) -> None:
        self.runner = runner
        self.binary = binary
        self.options = options

    def make(self, level: int, seed: int) -> tuple[bytes, str]:
        """Returns (input, problem)."""
        path = self.runner.add_input("generator-args", f"{seed} {level}\n".encode())
        result = self.runner.run(self.binary, path, 10, self.options.memory_limit_mb)
        if not result.ok:
            return b"", result.problem()
        return result.stdout, "" if result.stdout.strip() else "printed nothing"


def create_generator(
    runner: LocalRunner,
    language: LanguageAdapter,
    llm: LLM,
    code: str,
    samples: list[bytes],
    options: RunOptions,
    accepts: Callable[[bytes], str],
    cancel: threading.Event,
    on_wait: Callable[[str, float], None],
) -> tuple[InputGenerator | None, str]:
    """`accepts` returns "" if the original program handles an input cleanly."""
    problem = ""
    system = SYSTEM.format(language=language.name)
    for attempt in range(2):
        prompt = generator_prompt(
            language.name, language.fence, code, samples, options.constraints, problem
        )
        try:
            source = parse_code(llm.ask(system, prompt, cancel, on_wait).text)
        except LLMError as exc:
            return None, str(exc)
        if not source:
            problem = "the answer had no complete code block"
            continue
        if problem := language.forbidden(source, ""):
            continue
        built = language.build(runner, f"generator{attempt}", source)
        if not built.ok:
            problem = "compile error: " + built.message
            continue
        generator = InputGenerator(runner, built.binary, options)
        for level, seed in [(0, 0), (1, 1), (2, 1)]:
            data, problem = generator.make(level, seed)
            problem = problem or accepts(data)
            if problem:
                problem = f"level {level}, seed {seed}: {problem}"
                break
        else:
            return generator, ""
    return None, problem
