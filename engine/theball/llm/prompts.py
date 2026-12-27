"""What we ask the LLM, and how we read its answer."""

from __future__ import annotations

import re
from dataclasses import dataclass

from ..models import Variant

SYSTEM = """You are an expert competitive programmer and performance engineer.
You write complete, correct, single-file {language} programs that read standard input
and write standard output. Follow the requested answer format exactly."""

_RULES = """RULES
- Output must be identical to the original program for EVERY valid input, not just the samples.
- Never hardcode sample answers.
- Standard library only. No threads, file access, system calls, inline assembly or compiler pragmas.
- No undefined behaviour: no out-of-bounds access, no signed overflow, no uninitialised reads.
- Each program must be complete and compile on its own.
- Keep the code clean and readable, with short comments only where the idea is not obvious.
- Priorities: correctness, then speed, then memory, then readability."""


@dataclass
class ParsedVariant:
    idea: str
    parent: str
    code: str


def _clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "\n... (cut)"


def _samples(samples: list[bytes]) -> str:
    shown = [_clip(s.decode("utf-8", "replace"), 600) for s in samples[:3]]
    return "\n".join(f"SAMPLE INPUT {i}:\n{text}" for i, text in enumerate(shown, 1))


def generator_prompt(language: str, fence: str, code: str, samples: list[bytes],
                     constraints: str, problem: str = "") -> str:  # fmt: skip
    text = f"""Write a {language} program that GENERATES test inputs for the program below.

PROGRAM UNDER TEST
```{fence}
{code}
```
{_samples(samples)}
INPUT CONSTRAINTS: {constraints or "not given; infer safe ones from the code, array sizes and types"}

The generator reads two integers from standard input: seed level
It prints exactly ONE valid input for the program under test, and nothing else.
- Same seed and level must always print the same input (use std::mt19937_64 with the seed).
- level 0: smallest and edge cases. Use seed % 6 to pick a different edge case
  (minimum size, all values equal, extreme values, already sorted, reversed, and so on).
- level 1: tiny random input. Use small value ranges so that duplicates and collisions happen.
- level 2: small random input, around 100 elements.
- level 3: about 1% of the maximum size.
- level 4: about 10% of the maximum size.
- level 5: the maximum size, shaped to make the program do as much work as possible.
- Never break the constraints, and never cause overflow or out-of-bounds access in the program.
- If the input starts with a number of test cases, keep the total size reasonable.

Answer with one ```{fence} code block only."""
    if problem:
        text += f"\n\nYour previous generator failed: {_clip(problem, 1200)}\nFix that."
    return text


def variants_prompt(language: str, fence: str, original: str, samples: list[bytes],
                    constraints: str, count: int, parents: list[Variant],
                    rejected: list[Variant]) -> str:  # fmt: skip
    blocks = [
        f"Optimize this {language} program. Write {count} faster variants.",
        f"ORIGINAL PROGRAM\n```{fence}\n{original}\n```",
        _samples(samples),
        f"INPUT CONSTRAINTS: {constraints or 'not given; stay correct for everything the original accepts'}",
    ]
    for parent in parents:
        if parent.generation == 0:
            blocks.append(f"PARENT {parent.id} is the original: {_score_line(parent)}")
        else:
            blocks.append(
                f"PARENT {parent.id} ({parent.idea}): {_score_line(parent)}\n"
                f"```{fence}\n{parent.code}\n```"
            )
    if rejected:
        lines = [f"- {v.idea or v.id}: {_clip(v.error, 250)}" for v in rejected[-6:]]
        blocks.append("ALREADY REJECTED, do not repeat these mistakes:\n" + "\n".join(lines))
    blocks.append(_RULES)
    blocks.append(
        f"""Make the {count} variants really different from each other. Consider a better algorithm or
lower complexity, better data structures, memory layout and cache use, faster input/output, and
combining the strengths of two parents.

ANSWER FORMAT, repeated {count} times:
### VARIANT
IDEA: one short line saying what changed and why it is faster
PARENT: id of the parent it is based on
```{fence}
complete program
```"""
    )
    return "\n\n".join(blocks)


def _score_line(variant: Variant) -> str:
    score = variant.score
    return f"{score.time_ms:.1f} ms, {score.memory_kb / 1024:.1f} MB" if score else "not measured"


_CODE = re.compile(r"```[^\n`]*\n(.*?)\n?```", re.S)


def parse_code(text: str) -> str:
    """The longest complete code block, or "" if there is none."""
    return max((m[1].strip() for m in _CODE.finditer(text)), key=len, default="")


def parse_variants(text: str) -> list[ParsedVariant]:
    found = []
    before = 0
    for match in _CODE.finditer(text):
        header = text[before : match.start()]
        before = match.end()
        code = match[1].strip()
        if "main" not in code:  # an explanation snippet, not a program
            continue
        ideas = re.findall(r"IDEA\W*(.+)", header)
        parents = re.findall(r"PARENT\W*([\w-]+)", header)
        found.append(
            ParsedVariant(
                idea=ideas[-1].strip(" *")[:300] if ideas else "",
                parent=parents[-1] if parents else "",
                code=code + "\n",
            )
        )
    return found
