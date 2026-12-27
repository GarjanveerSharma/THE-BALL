"""The before/after report."""

from __future__ import annotations

import difflib
from dataclasses import asdict

from ..models import Score, Variant


def build_report(
    original: Variant,
    best: Variant,
    before: Score,
    after: Score,
    variants: list[Variant],
    tests: int,
    holdout: int,
    warnings: list[str],
    sandbox: str,
) -> dict:
    diff = difflib.unified_diff(
        original.code.splitlines(),
        best.code.splitlines(),
        "original.cpp",
        "best.cpp",
        lineterm="",
    )
    tried = [v for v in variants if v.generation > 0]
    return {
        "improved": best is not original,
        "best_id": best.id,
        "best_idea": best.idea,
        "best_code": best.code,
        "original_code": original.code,
        "before": asdict(before),
        "after": asdict(after),
        "speedup": round(before.time_ms / max(after.time_ms, 0.001), 2),
        "memory_change_percent": round((after.memory_kb / max(before.memory_kb, 1) - 1) * 100, 1),
        "tests": tests,
        "holdout_tests": holdout,
        "variants_tried": len(tried),
        "variants_rejected": sum(v.status == "rejected" for v in tried),
        "generations": max(v.generation for v in variants),
        "diff": "\n".join(diff),
        "warnings": warnings,
        "sandbox": sandbox,
    }


def to_markdown(report: dict) -> str:
    before, after = report["before"], report["after"]
    if report["improved"]:
        verdict = f"**{report['speedup']}x speed** with `{report['best_id']}`: {report['best_idea']}"
    else:
        verdict = "No variant was reliably better. The original is kept."
    lines = [
        "# The Ball report",
        "",
        verdict,
        "",
        "| | Before | After |",
        "|---|---|---|",
        f"| CPU time | {before['time_ms']:.1f} ms | {after['time_ms']:.1f} ms |",
        f"| Wall time | {before['wall_ms']:.1f} ms | {after['wall_ms']:.1f} ms |",
        f"| Peak memory | {before['memory_kb'] / 1024:.1f} MB | {after['memory_kb'] / 1024:.1f} MB |",
        f"| Code size | {before['code_size']} chars | {after['code_size']} chars |",
        "",
        f"- Variants: {report['variants_tried']} tried, {report['variants_rejected']} rejected, "
        f"{report['generations']} generations",
        f"- Tests: {report['tests']} during evolution, {report['holdout_tests']} unseen in the final check",
        "- Passing tests does not prove correctness. Review the code before using it.",
    ]
    lines += [f"- Warning: {w}" for w in report["warnings"]]
    if report["improved"]:
        lines += ["", "## Best code", "", "```cpp", report["best_code"].rstrip(), "```"]
        lines += ["", "## Diff", "", "```diff", report["diff"], "```"]
    return "\n".join(lines) + "\n"
