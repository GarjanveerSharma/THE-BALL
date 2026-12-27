"""Live family tree in the terminal."""

from __future__ import annotations

from rich.console import Console, Group
from rich.live import Live
from rich.markup import escape
from rich.text import Text
from rich.tree import Tree

from ..events import Event

_COLORS = {"passed": "green", "rejected": "red", "testing": "yellow", "benchmarking": "cyan"}


class LiveView:
    def __init__(self, console: Console) -> None:
        self.console = console
        self.live = Live(console=console, refresh_per_second=8)
        self.variants: dict[str, dict] = {}
        self.best = "g0"
        self.message = ""

    def __enter__(self) -> LiveView:
        self.live.__enter__()
        return self

    def __exit__(self, *exc) -> None:
        self.live.__exit__(*exc)

    def handle(self, event: Event) -> None:
        data = event.data
        if event.type == "variant":
            self.variants[data["variant"]["id"]] = data["variant"]
        elif event.type == "status":
            self.message = data["message"]
        elif event.type == "new_best":
            self.best = data["id"]
        elif event.type == "llm_wait":
            self.message = f"Waiting {data['seconds']:.0f}s: {data['reason']}"
        elif event.type == "warning":
            self.console.print(f"[yellow]Warning:[/] {escape(data['message'])}")
        self.live.update(self._draw())

    def _label(self, v: dict) -> str:
        color = _COLORS.get(v["status"], "white")
        text = f"[{color}]{v['id']}[/] {escape(v['idea'][:70])}"
        if v["score"]:
            text += f"  [bold]{v['score']['time_ms']:.1f} ms[/] {v['score']['memory_kb'] / 1024:.1f} MB"
        if v["status"] == "rejected":
            first_line = v["error"].splitlines()[0] if v["error"] else ""
            text += f"  [red]{v['stage']}: {escape(first_line[:80])}[/]"
        return text + ("  [bold yellow]BEST[/]" if v["id"] == self.best else "")

    def _draw(self) -> Group:
        root = Tree("The Ball")
        nodes = {}
        for v in self.variants.values():
            parent = v["parent_ids"][0] if v["parent_ids"] else ""
            nodes[v["id"]] = nodes.get(parent, root).add(self._label(v))
        return Group(root, Text(self.message, style="dim"))
