"""SQLite storage for runs, variants and events."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path

from theball.events import TERMINAL, Event

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL,
    created_at REAL NOT NULL, finished_at REAL, error TEXT, speedup REAL,
    request TEXT NOT NULL, report TEXT
);
CREATE TABLE IF NOT EXISTS variants (
    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (run_id, id)
);
CREATE TABLE IF NOT EXISTS events (
    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, type TEXT NOT NULL, ts REAL NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (run_id, seq)
);
"""
SUMMARY = "id, name, status, created_at, finished_at, error, speedup"


class Storage:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()  # one connection shared by all threads
        with self.lock, self.db:
            self.db.execute("PRAGMA foreign_keys = ON")
            self.db.execute("PRAGMA journal_mode = WAL")
            self.db.executescript(SCHEMA)
        self._close_interrupted()

    def _close_interrupted(self) -> None:
        """Runs that were active when the server stopped can never finish."""
        with self.lock:
            rows = self.db.execute("SELECT id FROM runs WHERE status IN ('queued','running')")
            for row in rows.fetchall():
                self.add_event(row["id"], Event("failed", {"error": "The server was restarted"}))

    def create_run(self, run_id: str, name: str, request: dict) -> None:
        with self.lock, self.db:
            self.db.execute(
                "INSERT INTO runs (id, name, status, created_at, request) VALUES (?,?,'queued',?,?)",
                (run_id, name, time.time(), json.dumps(request)),
            )

    def set_running(self, run_id: str) -> None:
        with self.lock, self.db:
            self.db.execute("UPDATE runs SET status='running' WHERE id=?", (run_id,))

    def add_event(self, run_id: str, event: Event) -> None:
        """Store the event and everything it changes in one transaction."""
        data = event.data
        with self.lock, self.db:
            self.db.execute(
                "INSERT INTO events SELECT ?, COALESCE(MAX(seq),0)+1, ?, ?, ? FROM events WHERE run_id=?",
                (run_id, event.type, event.ts, json.dumps(data), run_id),
            )
            if event.type == "variant":
                variant = data["variant"]
                self.db.execute(
                    "INSERT INTO variants VALUES (?,?,?) "
                    "ON CONFLICT (run_id, id) DO UPDATE SET data=excluded.data",
                    (run_id, variant["id"], json.dumps(variant)),
                )
            if event.type in TERMINAL:
                report = data.get("report")
                self.db.execute(
                    "UPDATE runs SET status=?, finished_at=?, error=?, report=?, speedup=? WHERE id=?",
                    (
                        event.type,
                        event.ts,
                        data.get("error"),
                        json.dumps(report) if report else None,
                        report["speedup"] if report else None,
                        run_id,
                    ),
                )

    def list_runs(self, limit: int, offset: int) -> list[dict]:
        with self.lock:
            rows = self.db.execute(
                f"SELECT {SUMMARY} FROM runs ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (limit, offset),
            )
            return [dict(r) for r in rows]

    def get_status(self, run_id: str) -> str | None:
        with self.lock:
            row = self.db.execute("SELECT status FROM runs WHERE id=?", (run_id,)).fetchone()
        return row["status"] if row else None

    def get_run(self, run_id: str) -> dict | None:
        with self.lock:
            row = self.db.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
            if row is None:
                return None
            variants = self.db.execute(
                "SELECT data FROM variants WHERE run_id=? ORDER BY rowid", (run_id,)
            ).fetchall()
            last = self.db.execute(
                "SELECT COALESCE(MAX(seq),0) FROM events WHERE run_id=?", (run_id,)
            ).fetchone()[0]
        return {
            **dict(row),
            "request": json.loads(row["request"]),
            "report": json.loads(row["report"]) if row["report"] else None,
            "variants": [json.loads(v["data"]) for v in variants],
            "last_event_id": last,
        }

    def events_after(self, run_id: str, seq: int) -> list[dict]:
        with self.lock:
            rows = self.db.execute(
                "SELECT seq, type, ts, data FROM events WHERE run_id=? AND seq>? ORDER BY seq LIMIT 200",
                (run_id, seq),
            )
            return [dict(r) for r in rows]

    def delete_run(self, run_id: str) -> None:
        with self.lock, self.db:
            self.db.execute("DELETE FROM runs WHERE id=?", (run_id,))

    def close(self) -> None:
        with self.lock:
            self.db.close()
