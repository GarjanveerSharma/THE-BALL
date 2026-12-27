"""A scripted LLM, so tests need no API key. Compiling and running are real."""

from pathlib import Path

from theball.llm.base import LLM, Provider

ROOT = Path(__file__).resolve().parents[2]
SLOW = (ROOT / "examples/two_sum_pairs/slow.cpp").read_text()

GENERATOR = """
#include <iostream>
#include <random>
int main() {
    unsigned long long seed; int level;
    std::cin >> seed >> level;
    std::mt19937_64 rng(seed * 31 + level);
    int sizes[] = {1, 8, 100, 1000, 6000, 20000};
    int n = level == 0 ? 1 + seed % 6 : sizes[level];
    int range = level == 0 ? 1 : 50;
    std::cout << n << ' ' << range << '\\n';
    for (int i = 0; i < n; i++) std::cout << (long long)(rng() % range) << ' ';
    std::cout << '\\n';
}
"""

FAST = """
#include <cstdio>
#include <unordered_map>
int main() {
    int n; long long target;
    if (scanf("%d %lld", &n, &target) != 2) return 0;
    std::unordered_map<long long, long long> seen;
    long long count = 0, x;
    for (int i = 0; i < n && scanf("%lld", &x) == 1; i++) {
        auto it = seen.find(target - x);
        if (it != seen.end()) count += it->second;
        ++seen[x];
    }
    printf("%lld\\n", count);
}
"""
HARDCODED = '#include <cstdio>\nint main() { puts("2"); }\n'
BROKEN = "int main() { return undefined_name; }\n"
OUT_OF_BOUNDS = FAST.replace(
    'printf("%lld', 'int* p = new int[4]; volatile int k = 4; volatile int y = p[k]; (void)y;\n    printf("%lld'
)
SHELL = '#include <cstdlib>\nint main() { system("id"); }\n'


def answer(*codes: str) -> str:
    return "\n".join(
        f"### VARIANT\nIDEA: idea {i}\nPARENT: g0\n```cpp\n{code}\n```" for i, code in enumerate(codes)
    )


class ScriptedProvider(Provider):
    name = "scripted"

    def __init__(self, replies: list[str], generator: str = GENERATOR) -> None:
        self.replies = list(replies)
        self.generator = generator
        self.prompts: list[str] = []

    def generate(self, system: str, prompt: str) -> str:
        self.prompts.append(prompt)
        if "GENERATES test inputs" in prompt:
            return f"```cpp\n{self.generator}\n```"
        return self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]


def scripted_llm(*replies: str, **kw) -> LLM:
    return LLM([ScriptedProvider(list(replies), **kw)])
