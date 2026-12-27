"""Terminal commands: `theball run` and `theball doctor`."""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

from rich.console import Console
from rich.markup import escape

from .config import load_settings
from .evolution import Evolution, create_runner
from .languages.cpp import STANDARDS
from .llm.base import create_llm
from .models import Cancelled, EngineError, RunOptions
from .output.live import LiveView
from .output.report import to_markdown

console = Console()


def _run(args: argparse.Namespace) -> int:
    options = RunOptions(
        generations=args.generations,
        population=args.population,
        time_limit_s=args.time_limit,
        memory_limit_mb=args.memory_limit,
        std=args.std,
        float_tolerance=args.float_tolerance,
        constraints=args.constraints,
    )
    settings = load_settings()
    source = Path(args.source).read_text(encoding="utf-8")
    samples = [Path(p).read_bytes() for p in args.input]
    with LiveView(console) as view:
        engine = Evolution(source, samples, options, create_llm(settings), settings, view.handle)
        report = engine.run()
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    (out / "best.cpp").write_text(report["best_code"], encoding="utf-8")
    (out / "report.md").write_text(to_markdown(report), encoding="utf-8")
    if report["improved"]:
        console.print(f"\n[bold green]{report['speedup']}x speed[/] with {report['best_id']}")
    else:
        console.print("\n[yellow]No variant was reliably better. Your original is kept.[/]")
    console.print(f"Saved {out / 'best.cpp'} and {out / 'report.md'}")
    return 0


def _doctor(_: argparse.Namespace) -> int:
    settings = load_settings()
    console.print(f"g++: {shutil.which('g++') or 'missing'}")
    console.print(f"Gemini key: {'found' if settings.gemini_api_key else 'missing'}")
    console.print(f"Groq key: {'found' if settings.groq_api_key else 'missing'}")
    create_runner(settings, RunOptions()).close()
    console.print(f"Sandbox ({settings.sandbox}): ok")
    return 0 if settings.gemini_api_key or settings.groq_api_key else 1


def main() -> int:
    parser = argparse.ArgumentParser(prog="theball", description="Evolve faster C++ code")
    commands = parser.add_subparsers(required=True)
    run = commands.add_parser("run", help="optimize a program")
    run.add_argument("source", help="C++ file")
    run.add_argument("-i", "--input", action="append", required=True, help="sample input file")
    run.add_argument("-o", "--output", default="theball-out")
    run.add_argument("-g", "--generations", type=int, default=3)
    run.add_argument("-p", "--population", type=int, default=4)
    run.add_argument("--constraints", default="", help='e.g. "1 <= n <= 200000"')
    run.add_argument("--std", choices=STANDARDS, default="gnu++17")
    run.add_argument("--time-limit", type=float, default=5.0, help="seconds per test")
    run.add_argument("--memory-limit", type=int, default=512, help="MB")
    run.add_argument("--float-tolerance", type=float, default=None)
    run.set_defaults(func=_run)
    commands.add_parser("doctor", help="check the setup").set_defaults(func=_doctor)
    args = parser.parse_args()
    try:
        return args.func(args)
    except (EngineError, OSError, ValueError) as exc:
        console.print(f"[bold red]Error:[/] {escape(str(exc))}")
        return 1
    except (Cancelled, KeyboardInterrupt):
        console.print("Stopped.")
        return 130


if __name__ == "__main__":
    sys.exit(main())
