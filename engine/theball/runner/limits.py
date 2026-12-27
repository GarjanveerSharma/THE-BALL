"""Runs programs with time, memory and output limits.

A tiny native launcher does the measuring. Measuring from Python directly would
report Python's own memory as the child's peak memory.

This is NOT a security sandbox. Use docker.py for stronger isolation.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

from ..models import EngineError

LAUNCHER_SOURCE = r"""
#include <cerrno>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fcntl.h>
#include <string>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

static double now_ms() {
    timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}
static void limit(int what, rlim_t value) {
    rlimit r{value, value};
    setrlimit(what, &r);
}
static void copy_out(int fd, off_t size) {
    static char buf[1 << 16];
    lseek(fd, 0, SEEK_SET);
    while (size > 0) {
        ssize_t n = read(fd, buf, sizeof buf);
        if (n <= 0) break;
        if (n > size) n = size;
        fwrite(buf, 1, n, stdout);
        size -= n;
    }
}
// launcher timeout_ms memory_mb output_bytes sanitize(0/1) stdin_file program
int main(int argc, char** argv) {
    if (argc != 7) return 90;
    const long timeout_ms = atol(argv[1]);
    const long memory_mb = atol(argv[2]);
    const long output_bytes = atol(argv[3]);
    const bool sanitize = atoi(argv[4]);
    const int in = open(argv[5], O_RDONLY | O_CLOEXEC);
    const int out = memfd_create("out", MFD_CLOEXEC);
    const int err = memfd_create("err", MFD_CLOEXEC);
    if (in < 0 || out < 0 || err < 0) { perror("launcher"); return 91; }

    sigset_t block, old;
    sigemptyset(&block);
    sigaddset(&block, SIGCHLD);
    sigprocmask(SIG_BLOCK, &block, &old);

    const double start = now_ms();
    const pid_t pid = fork();
    if (pid < 0) { perror("fork"); return 92; }
    if (pid == 0) {
        setpgid(0, 0);
        prctl(PR_SET_PDEATHSIG, SIGKILL);
        prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
        dup2(in, 0); dup2(out, 1); dup2(err, 2);
        limit(RLIMIT_CORE, 0);
        limit(RLIMIT_NOFILE, 64);
        limit(RLIMIT_FSIZE, output_bytes);
        limit(RLIMIT_CPU, timeout_ms / 1000 + 2);
        // AddressSanitizer reserves terabytes of address space, so it has its
        // own memory limit instead of RLIMIT_AS.
        if (!sanitize) limit(RLIMIT_AS, (rlim_t)memory_mb << 20);
        sigprocmask(SIG_SETMASK, &old, nullptr);
        std::string asan = "ASAN_OPTIONS=detect_leaks=0:hard_rss_limit_mb=" +
                           std::to_string(memory_mb * 3);
        char path[] = "PATH=/usr/bin:/bin";
        char* env[] = {path, &asan[0], nullptr};  // API keys are not passed on
        char* args[] = {argv[6], nullptr};
        execve(argv[6], args, env);
        _exit(127);
    }
    setpgid(pid, pid);

    int status = 0;
    bool timed_out = false;
    rusage usage{};
    for (;;) {
        const pid_t done = wait4(pid, &status, timed_out ? 0 : WNOHANG, &usage);
        if (done == pid) break;
        if (done < 0 && errno != EINTR) return 93;
        const double left = timeout_ms - (now_ms() - start);
        if (left <= 0) {
            timed_out = true;
            kill(-pid, SIGKILL);
            kill(pid, SIGKILL);
            continue;
        }
        timespec ts{(time_t)(left / 1000), (long)((left - (long)(left / 1000) * 1000.0) * 1e6)};
        sigtimedwait(&block, nullptr, &ts);
    }
    const double wall = now_ms() - start;
    kill(-pid, SIGKILL);  // leftover grandchildren

    const double cpu = usage.ru_utime.tv_sec * 1e3 + usage.ru_utime.tv_usec / 1e3 +
                       usage.ru_stime.tv_sec * 1e3 + usage.ru_stime.tv_usec / 1e3;
    const off_t out_size = lseek(out, 0, SEEK_END);
    off_t err_size = lseek(err, 0, SEEK_END);
    if (err_size > 8192) err_size = 8192;
    printf("{\"exit\":%d,\"signal\":%d,\"timed_out\":%s,\"wall_ms\":%.3f,\"cpu_ms\":%.3f,"
           "\"memory_kb\":%ld,\"out\":%ld,\"err\":%ld}\n",
           WIFEXITED(status) ? WEXITSTATUS(status) : -1,
           WIFSIGNALED(status) ? WTERMSIG(status) : 0, timed_out ? "true" : "false", wall, cpu,
           usage.ru_maxrss, (long)out_size, (long)err_size);
    copy_out(out, out_size);
    copy_out(err, err_size);
    return 0;
}
"""

OUTPUT_LIMIT = 8 * 1024 * 1024
COMPILE_TIMEOUT_S = 90


@dataclass
class CompileResult:
    ok: bool
    binary: str = ""
    message: str = ""


@dataclass
class ExecResult:
    exit_code: int
    signal: int
    timed_out: bool
    wall_ms: float
    cpu_ms: float
    memory_kb: int
    stdout: bytes
    stderr: str

    @property
    def ok(self) -> bool:
        return self.exit_code == 0 and not self.timed_out

    def problem(self) -> str:
        """One line saying what went wrong ("" when nothing did)."""
        if self.ok:
            return ""
        if self.timed_out:
            return f"timed out after {self.wall_ms / 1000:.1f}s"
        if self.signal == signal.SIGXFSZ:
            return "produced too much output"
        if self.signal:
            try:
                name = signal.Signals(self.signal).name
            except ValueError:
                name = f"signal {self.signal}"
            detail = self.stderr.strip().splitlines()
            return f"crashed ({name})" + (f": {detail[-1][:200]}" if detail else "")
        return f"exited with code {self.exit_code}"


def parse_launcher_output(raw: bytes) -> ExecResult:
    header, _, body = raw.partition(b"\n")
    try:
        info = json.loads(header)
    except ValueError as exc:
        raise EngineError("The program launcher failed to start") from exc
    split = info["out"]
    return ExecResult(
        exit_code=info["exit"],
        signal=info["signal"],
        timed_out=info["timed_out"],
        wall_ms=info["wall_ms"],
        cpu_ms=info["cpu_ms"],
        memory_kb=info["memory_kb"],
        stdout=body[:split],
        stderr=body[split:].decode("utf-8", "replace"),
    )


def run_command(cmd: list[str], stdin: bytes, timeout: float) -> tuple[int, bytes, bytes]:
    """Run a trusted tool (g++, docker) and kill its whole group on timeout."""
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    )
    try:
        out, err = proc.communicate(stdin, timeout=timeout)
        return proc.returncode, out, err
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.communicate()
        return -1, b"", b"timed out"


class LocalRunner:
    """Compiles and runs directly on this machine."""

    kind = "local"

    def __init__(self) -> None:
        if not sys.platform.startswith("linux"):
            raise EngineError("The Ball needs Linux. On Windows, run it inside WSL.")
        if not shutil.which("g++"):
            raise EngineError("g++ not found. Install it with: sudo apt install g++")
        self._tmp = tempfile.TemporaryDirectory(prefix="theball-")
        self.root = Path(self._tmp.name)
        try:
            self._install_launcher()
        except BaseException:
            self.close()
            raise

    def _install_launcher(self) -> None:
        built = self.compile("launcher", LAUNCHER_SOURCE, ["-O2", "-std=gnu++17"])
        if not built.ok:
            raise EngineError(f"Could not build the launcher:\n{built.message}")
        self.launcher = built.binary

    def compile(self, name: str, source: str, flags: list[str]) -> CompileResult:
        binary = str(self.root / name)
        cmd = ["g++", *flags, "-x", "c++", "-", "-o", binary]
        return self._compile(cmd, source, binary)

    @staticmethod
    def _compile(cmd: list[str], source: str, binary: str) -> CompileResult:
        code, _, err = run_command(cmd, source.encode(), COMPILE_TIMEOUT_S)
        message = err.decode("utf-8", "replace")
        return CompileResult(code == 0, binary, message)

    def add_input(self, name: str, data: bytes) -> str:
        path = self.root / f"{name}.in"
        path.write_bytes(data)
        return str(path)

    def _command(self, args: list[str]) -> list[str]:
        return [self.launcher, *args]

    def run(
        self,
        binary: str,
        input_path: str,
        timeout_s: float,
        memory_mb: int,
        sanitize: bool = False,
    ) -> ExecResult:
        args = [
            str(max(1, int(timeout_s * 1000))),
            str(memory_mb),
            str(OUTPUT_LIMIT),
            "1" if sanitize else "0",
            input_path,
            binary,
        ]
        code, out, err = run_command(self._command(args), b"", timeout_s + 20)
        if code != 0:
            raise EngineError(f"Launcher error: {err.decode('utf-8', 'replace')[:300]}")
        return parse_launcher_output(out)

    def close(self) -> None:
        self._tmp.cleanup()
