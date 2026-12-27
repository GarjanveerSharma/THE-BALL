import json
import time

import pytest
from fastapi.testclient import TestClient
from helpers import FAST, HARDCODED, SLOW, answer, scripted_llm

from app.main import create_app
from app.storage import Storage
from theball.config import Settings

BODY = {"name": "pairs", "source": SLOW, "inputs": ["5 6\r\n1 5 3 3 2\r\n"], "generations": 1}


@pytest.fixture
def client(tmp_path):
    app = create_app(
        Settings(), tmp_path / "test.db", lambda _: scripted_llm(answer(FAST, HARDCODED))
    )
    with TestClient(app) as c:
        yield c


def read_events(client, run_id, headers=None):
    events = []
    with client.stream("GET", f"/api/runs/{run_id}/events", headers=headers) as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        for block in response.read().decode().strip().split("\n\n"):
            fields = dict(line.split(": ", 1) for line in block.splitlines())
            events.append((int(fields["id"]), fields["event"], json.loads(fields["data"])))
    return events


def wait_until(check, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        if value := check():
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


def test_whole_flow(client):
    created = client.post("/api/runs", json=BODY)
    assert created.status_code == 202
    run_id = created.json()["id"]

    events = read_events(client, run_id)
    assert [e[0] for e in events] == list(range(1, len(events) + 1))
    assert events[-1][1] == "finished"

    run = client.get(f"/api/runs/{run_id}").json()
    assert run["status"] == "finished" and run["report"]["improved"]
    assert [v["id"] for v in run["variants"]] == ["g0", "g1-v1", "g1-v2"]
    assert client.get("/api/runs").json()[0]["speedup"] > 1
    assert client.get(f"/api/runs/{run_id}/best.cpp").text.strip() == FAST.strip()
    assert "| CPU time |" in client.get(f"/api/runs/{run_id}/report.md").text

    # A reconnecting browser gets only what it missed.
    resumed = read_events(client, run_id, {"Last-Event-ID": str(len(events) - 2)})
    assert [e[0] for e in resumed] == [len(events) - 1, len(events)]

    assert client.post(f"/api/runs/{run_id}/cancel").status_code == 409
    assert client.delete(f"/api/runs/{run_id}").status_code == 204
    assert client.get(f"/api/runs/{run_id}").status_code == 404


def test_cancel_running_and_queued(client):
    first, second = (client.post("/api/runs", json=BODY).json()["id"] for _ in range(2))
    status = lambda i: client.get(f"/api/runs/{i}").json()["status"]  # noqa: E731
    wait_until(lambda: status(first) == "running")
    assert status(second) == "queued"
    assert client.delete(f"/api/runs/{first}").status_code == 409
    for run_id in (second, first):
        assert client.post(f"/api/runs/{run_id}/cancel").status_code == 202
    wait_until(lambda: status(first) == status(second) == "cancelled")


def test_validation_and_errors(client):
    assert client.post("/api/runs", json={**BODY, "inputs": []}).status_code == 422
    assert client.post("/api/runs", json={**BODY, "std": "-fplugin=x"}).status_code == 422
    assert client.get("/api/runs/nope").status_code == 404
    assert client.get("/api/runs/nope/events").status_code == 404
    assert client.get("/api/health", headers={"Host": "evil.example"}).status_code == 400
    run_id = client.post("/api/runs", json={**BODY, "source": "int main() {"}).json()["id"]
    assert "does not compile" in read_events(client, run_id)[-1][2]["error"]


def test_missing_key_is_reported(tmp_path):
    with TestClient(create_app(Settings(), tmp_path / "a.db")) as client:
        assert not client.get("/api/health").json()["ok"]
        run_id = client.post("/api/runs", json=BODY).json()["id"]
        assert "No API key" in read_events(client, run_id)[-1][2]["error"]


def test_restart_closes_interrupted_runs(tmp_path):
    storage = Storage(tmp_path / "r.db")
    storage.create_run("abc", "x", {})
    storage.close()
    storage = Storage(tmp_path / "r.db")
    assert storage.get_run("abc")["error"] == "The server was restarted"
    storage.close()
