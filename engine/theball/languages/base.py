"""Language adapter: everything the engine needs to know about one language."""

from __future__ import annotations

from abc import ABC, abstractmethod

from ..runner.limits import CompileResult, LocalRunner


class LanguageAdapter(ABC):
    name: str  # shown to the LLM, e.g. "C++"
    fence: str  # markdown code fence, e.g. "cpp"

    @abstractmethod
    def build(self, runner: LocalRunner, name: str, code: str) -> CompileResult:
        """Optimized build, used for tests and benchmarks."""

    @abstractmethod
    def build_checked(self, runner: LocalRunner, name: str, code: str) -> CompileResult:
        """Build with extra runtime error checks."""

    @abstractmethod
    def fingerprint(self, code: str) -> str:
        """Same value for programs that differ only in comments or spacing."""

    @abstractmethod
    def forbidden(self, code: str, original: str) -> str:
        """Reason to refuse AI-written code before running it, or ""."""
