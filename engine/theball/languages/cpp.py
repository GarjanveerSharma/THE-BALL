"""C++ through g++."""

from __future__ import annotations

import hashlib
import re

from ..runner.limits import CompileResult, LocalRunner
from .base import LanguageAdapter

STANDARDS = ("c++17", "gnu++17", "c++20", "gnu++20")

# A cheap safety net, not a sandbox: it stops the obvious cases only.
_FORBIDDEN = {
    "process or shell calls": r"\b(system|popen|fork|vfork|exec[lv]p?e?|posix_spawnp?|kill)\s*\(",
    "network access": r"<sys/socket\.h>|<netdb\.h>|<arpa/|\bsocket\s*\(",
    "file access": r"\b(fopen|freopen|remove|rename|unlink|rmdir|opendir|creat|open|openat)\s*\("
    r"|\b(i|o)?fstream\b|<filesystem>",
    "raw system calls": r"\bsyscall\s*\(|<sys/syscall\.h>|<sys/ptrace\.h>",
    "inline assembly": r"\b(asm|__asm__|__asm)\b",
    "threads": r"<thread>|<pthread\.h>|<future>|\bstd::(thread|async)\b",
    "compiler pragmas": r"#\s*pragma\s+(GCC|omp)|__attribute__\s*\(\(\s*(optimize|target)",
}
_LOCAL_INCLUDE = r'#\s*include\s*("|<\s*[/.])'

_TOKEN = re.compile(
    r'R"(?P<d>[^()\s\\]{0,16})\(.*?\)(?P=d)"'  # raw string
    r'|"(?:\\.|[^"\\\n])*"'
    r"|'(?:\\.|[^'\\\n])+'"
    r"|//[^\n]*|/\*.*?\*/",
    re.S,
)


def strip_comments(code: str) -> str:
    return _TOKEN.sub(lambda m: " " if m[0].startswith("/") else m[0], code)


class CppAdapter(LanguageAdapter):
    name = "C++"
    fence = "cpp"

    def __init__(self, std: str = "gnu++17") -> None:
        if std not in STANDARDS:
            raise ValueError(f"Unsupported C++ standard: {std}")
        self.std = f"-std={std}"

    def build(self, runner: LocalRunner, name: str, code: str) -> CompileResult:
        return runner.compile(name, code, [self.std, "-O2", "-w"])

    def build_checked(self, runner: LocalRunner, name: str, code: str) -> CompileResult:
        flags = ["-O1", "-g", "-w", "-fsanitize=address,undefined", "-fno-sanitize-recover=all"]
        return runner.compile(name, code, [self.std, *flags])

    def fingerprint(self, code: str) -> str:
        return hashlib.sha256("".join(strip_comments(code).split()).encode()).hexdigest()

    def forbidden(self, code: str, original: str) -> str:
        code, original = strip_comments(code), strip_comments(original)
        if re.search(_LOCAL_INCLUDE, code) and not re.search(_LOCAL_INCLUDE, original):
            return "includes a local file"
        for reason, pattern in _FORBIDDEN.items():
            # Whatever the user's own program already does stays allowed.
            if re.search(pattern, code) and not re.search(pattern, original):
                return f"uses {reason}"
        return ""
