"""Docker sandbox: no network, no capabilities, read-only disk, unprivileged user.

One container lives for the whole run. Programs are compiled as root into a
folder that the tested program (user "nobody") can execute but not modify.
"""

from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from ..models import EngineError
from .limits import CompileResult, LocalRunner, run_command


class DockerRunner(LocalRunner):
    kind = "docker"

    def __init__(self, image: str, memory_mb: int) -> None:
        if not shutil.which("docker"):
            raise EngineError("docker not found. Install Docker or set THEBALL_SANDBOX=local")
        self._tmp = tempfile.TemporaryDirectory(prefix="theball-")
        self.root = Path(self._tmp.name)
        self.root.chmod(0o755)  # "nobody" in the container must read the inputs
        self.container = ""
        try:
            self._start(image, memory_mb)
            self._install_launcher()
        except BaseException:
            self.close()
            raise

    def _start(self, image: str, memory_mb: int) -> None:
        cmd = [
            "docker", "run", "-d", "--rm", "--init", "--pull", "never",
            "--network", "none",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            "--read-only",
            "--pids-limit", "128",
            "--memory", f"{memory_mb * 3 + 1024}m",
            "--tmpfs", "/build:exec,mode=755,size=512m",
            "--tmpfs", "/tmp:size=256m",
            "-v", f"{self.root}:/inputs:ro",
            image, "sleep", "86400",
        ]  # fmt: skip
        code, out, err = run_command(cmd, b"", 60)
        if code != 0:
            raise EngineError(
                f"Could not start the Docker sandbox: {err.decode('utf-8', 'replace').strip()[:300]}\n"
                f"Build the image first: docker build -t {image} -f docker/sandbox.Dockerfile docker"
            )
        self.container = out.decode().strip()

    def compile(self, name: str, source: str, flags: list[str]) -> CompileResult:
        binary = f"/build/{name}"
        cmd = ["docker", "exec", "-i", self.container, "g++", *flags]
        return self._compile([*cmd, "-x", "c++", "-", "-o", binary], source, binary)

    def add_input(self, name: str, data: bytes) -> str:
        path = Path(super().add_input(name, data))
        path.chmod(0o644)
        return f"/inputs/{path.name}"

    def _command(self, args: list[str]) -> list[str]:
        return ["docker", "exec", "-u", "65534:65534", self.container, self.launcher, *args]

    def close(self) -> None:
        if self.container:
            run_command(["docker", "rm", "-f", self.container], b"", 30)
            self.container = ""
        self._tmp.cleanup()
