import threading

import httpx
import pytest
from helpers import (
    BROKEN, FAST, HARDCODED, OUT_OF_BOUNDS, SHELL, SLOW, answer, scripted_llm,
)  # fmt: skip

from theball.config import Settings
from theball.evaluation.correctness import same_output
from theball.evolution import Evolution
from theball.languages.cpp import CppAdapter
from theball.llm.base import LLM, LLMError
from theball.llm.gemini import GeminiProvider
from theball.llm.groq import GroqProvider
from theball.llm.prompts import parse_variants
from theball.models import Cancelled, EngineError, RunOptions, Score, Variant
from theball.runner.limits import LocalRunner
from theball.selection import rank

SAMPLE = b"5 6\n1 5 3 3 2\n"


def evolve(llm, source=SLOW, samples=(SAMPLE,), cancel=None, **options):
    events = []
    options = RunOptions(**{"generations": 1, "bench_runs": 3, **options})
    engine = Evolution(source, list(samples), options, llm, Settings(), events.append, cancel)
    try:
        return engine.run(), events, engine
    except (EngineError, Cancelled) as exc:
        return exc, events, engine


def test_full_run_keeps_only_the_correct_fast_variant():
    codes = [HARDCODED, BROKEN, OUT_OF_BOUNDS, SHELL, FAST]
    report, events, engine = evolve(scripted_llm(answer(*codes)), population=5)
    found = {v.id: (v.status, v.stage) for v in engine.variants}
    assert found == {
        "g0": ("passed", ""),
        "g1-v1": ("rejected", "tests"),
        "g1-v2": ("rejected", "compile"),
        "g1-v3": ("rejected", "sanitizer"),
        "g1-v4": ("rejected", "policy"),
        "g1-v5": ("passed", ""),
    }
    assert report["improved"] and report["best_id"] == "g1-v5"
    assert report["speedup"] > 5
    assert report["holdout_tests"] > 5
    assert events[-1].type == "finished"


def test_next_generation_sees_parents_and_mistakes_and_stops_early():
    llm = scripted_llm(answer(FAST, HARDCODED), answer(FAST))
    report, events, engine = evolve(llm, generations=5, patience=1)
    prompt = llm.providers[0].prompts[-1]
    assert "PARENT g1-v1" in prompt and "wrong output" in prompt
    assert engine.variants[-1].stage == "duplicate"
    assert sum(e.type == "generation_started" for e in events) == 2
    assert report["best_id"] == "g1-v1"


def test_original_is_kept_when_nothing_is_better():
    report, _, _ = evolve(scripted_llm(answer(HARDCODED)))
    assert not report["improved"]
    assert report["best_code"] == SLOW


def test_bad_generator_is_a_warning():
    report, _, _ = evolve(scripted_llm(answer(FAST), generator=BROKEN))
    assert any("No extra tests" in w for w in report["warnings"])


@pytest.mark.parametrize(
    "source, message",
    [
        (BROKEN, "does not compile"),
        ("int main() { for (;;) {} }", "timed out"),
        ("int main() { int* volatile p = nullptr; return *p; }", "crashed"),
        ("#include <cstdio>\n#include <ctime>\n#include <unistd.h>\nint main() { timespec t;"
         "clock_gettime(CLOCK_REALTIME, &t); printf(\"%ld\", t.tv_nsec); }", "different output"),
    ],
)  # fmt: skip
def test_bad_original_gives_a_clear_error(source, message):
    error, events, _ = evolve(scripted_llm(answer(FAST)), source=source, time_limit_s=0.5)
    assert isinstance(error, EngineError) and message in str(error)
    assert events[-1].type == "failed"


def test_cancel():
    cancel = threading.Event()
    cancel.set()
    error, events, _ = evolve(scripted_llm(answer(FAST)), cancel=cancel)
    assert isinstance(error, Cancelled) and events[-1].type == "cancelled"


def test_runner_limits():
    runner = LocalRunner()
    try:
        path = runner.add_input("x", b"")

        def go(body, seconds=1.0):
            source = "#include <bits/stdc++.h>\n#include <unistd.h>\nint main(){" + body + "}"
            built = runner.compile("p", source, ["-O0"])
            assert built.ok, built.message
            return runner.run(built.binary, path, seconds, 100)

        assert go("for(;;);", 0.3).timed_out
        assert go("sleep(5);", 0.3).timed_out
        assert not go("std::vector<char> v(300<<20, 1);").ok
        assert go("for(;;) puts(\"spam\");", 5).problem() == "produced too much output"
        assert go("return 3;").problem() == "exited with code 3"
        big = go("std::vector<char> v(50<<20, 1); return v[7] - 1;")
        assert big.ok and 50_000 < big.memory_kb < 60_000
        assert go("return getenv(\"HOME\") != nullptr;").ok  # clean environment
    finally:
        runner.close()


def test_output_comparison():
    assert same_output(b"1 2\n3\n", b"1 2  \n3\n\n", None)
    assert not same_output(b"1 2\n", b"1\n2\n", None)
    assert not same_output(b"0.5", b"0.5000001", None)
    assert same_output(b"0.5", b"0.5000001", 1e-6)
    assert not same_output(b"1000000001", b"1000000002", 1e-6)
    assert not same_output(b"1.0", b"nan", 1e-6)


def test_policy_ignores_comments_and_the_users_own_calls():
    cpp = CppAdapter()
    assert not cpp.forbidden("// system(1)\nint main(){}", "")
    assert cpp.forbidden('#include "/etc/passwd"\nint main(){}', "")
    assert cpp.forbidden("std::ifstream f;", "")
    assert not cpp.forbidden("std::ifstream f;", "std::ifstream g;")
    assert cpp.fingerprint("int  a; // x") == cpp.fingerprint("int a;")
    assert cpp.fingerprint('"//a"') != cpp.fingerprint('"//b"')


def test_ranking_order():
    def make(name, ms, kb, size):
        return Variant(name, 1, "", status="passed", score=Score(ms, ms, kb, size))

    ranked = rank([
        make("slow", 200, 10, 10), make("big", 100, 900, 10),
        make("long", 101, 100, 99), make("best", 102, 101, 10),
    ])  # fmt: skip
    assert [v.id for v in ranked] == ["best", "long", "big", "slow"]


def test_parser_drops_unfinished_code():
    text = answer(FAST) + "\n### VARIANT\nIDEA: cut\n```cpp\nint main() {"
    parsed = parse_variants(text)
    assert len(parsed) == 1 and parsed[0].idea == "idea 0" and parsed[0].parent == "g0"


def test_rate_limit_retries_then_uses_backup():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        assert "SECRET" not in str(request.url)
        if "google" in request.url.host:
            assert request.headers["x-goog-api-key"] == "SECRET"
            return httpx.Response(429, json={"error": {"message": "quota"}}, headers={"retry-after": "0"})
        return httpx.Response(200, json={"choices": [{"message": {"content": "hello"}}]})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    waits = []
    llm = LLM([GeminiProvider(client, "SECRET", "m"), GroqProvider(client, "SECRET", "g", 100)])
    reply = llm.ask("s", "p", threading.Event(), lambda *a: waits.append(a))
    assert reply.text == "hello" and reply.provider == "groq/g"
    assert len(calls) == 4 and len(waits) == 2


def test_gemini_reply_and_bad_key():
    replies = [
        httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": "thinking", "thought": True}, {"text": "ok"}]}}]}),
        httpx.Response(400, json={"error": {"message": "API key not valid"}}),
    ]  # fmt: skip
    client = httpx.Client(transport=httpx.MockTransport(lambda r: replies.pop(0)))
    llm = LLM([GeminiProvider(client, "k", "m")])
    assert llm.ask("s", "p", threading.Event(), lambda *a: None).text == "ok"
    with pytest.raises(LLMError, match="API key not valid"):
        llm.ask("s", "p", threading.Event(), lambda *a: None)
