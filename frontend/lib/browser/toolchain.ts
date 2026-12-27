/** Compiles and runs programs in workers, so the page stays smooth. */

const STACK = 8 * 1024 * 1024;
const BASE_FLAGS = [
  "-w",
  "-fno-exceptions",
  `-Wl,-z,stack-size=${STACK}`,
  "-Wl,--stack-first", // a stack overflow stops the program instead of corrupting memory
];
// Stops the program on overflow, bad shifts, null pointers and wrong container indexes.
const CHECK_FLAGS = [
  "-O1",
  "-fsanitize=undefined",
  "-fsanitize-trap=undefined",
  "-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_EXTENSIVE",
];

export interface Built {
  module?: WebAssembly.Module;
  messages: string;
}

export interface Result {
  problem: string; // "" when the program finished normally
  time: number; // milliseconds
  memoryKb: number; // heap and globals, without the reserved stack
  output: string;
}

export class EngineError extends Error {}

export class Toolchain {
  private compiler?: Worker;
  private runner?: Worker;
  private nextId = 1;
  private stopped = false;
  private rejecters = new Set<(error: Error) => void>();

  constructor(
    private std: string,
    private memoryMb: number,
    private onProgress: (fraction: number) => void,
  ) {}

  compile(source: string, checked: boolean): Promise<Built> {
    this.compiler ??= new Worker(new URL("./compiler.worker.ts", import.meta.url), { type: "module" });
    const flags = [
      `-std=${this.std}`,
      ...BASE_FLAGS,
      `-Wl,--max-memory=${this.memoryMb * 1024 * 1024}`,
      ...(checked ? CHECK_FLAGS : ["-O2"]),
    ];
    return this.request<Built>(this.compiler, { source, flags }, 180_000, () => {
      this.compiler?.terminate();
      this.compiler = undefined;
      throw new EngineError("The C++ compiler took too long. A computer with more memory may be needed.");
    });
  }

  run(module: WebAssembly.Module, input: string, timeoutMs: number): Promise<Result> {
    this.runner ??= new Worker(new URL("./runner.worker.ts", import.meta.url), { type: "module" });
    return this.request<{ problem: string; time: number; memory: number; output: string }>(
      this.runner,
      { module, input },
      timeoutMs + 50,
      () => {
        this.runner?.terminate(); // the only way to stop an endless loop
        this.runner = undefined;
        return { problem: `timed out after ${(timeoutMs / 1000).toFixed(1)}s`, time: timeoutMs, memory: 0, output: "" };
      },
    ).then(({ memory, ...rest }) => ({ ...rest, memoryKb: Math.max(64, Math.round((memory - STACK) / 1024)) }));
  }

  private request<T>(worker: Worker, message: object, timeoutMs: number, onTimeout: () => T): Promise<T> {
    if (this.stopped) return Promise.reject(new Error("stopped"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        this.rejecters.delete(reject);
      };
      const expire = () => {
        finish();
        try {
          resolve(onTimeout());
        } catch (error) {
          reject(error);
        }
      };
      let timer = setTimeout(expire, timeoutMs);
      const onMessage = ({ data }: MessageEvent) => {
        if (data.progress !== undefined) {
          clearTimeout(timer); // a slow download is not a stuck compiler
          timer = setTimeout(expire, timeoutMs);
          return this.onProgress(data.progress);
        }
        if (data.id !== id) return;
        finish();
        if (data.fatal) reject(new EngineError(data.fatal));
        else resolve(data);
      };
      const onError = (event: ErrorEvent) => {
        finish();
        reject(new EngineError(`The browser could not run this: ${event.message || "unknown problem"}`));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      this.rejecters.add(reject);
      worker.postMessage({ id, ...message });
    });
  }

  stop(): void {
    this.stopped = true;
    this.compiler?.terminate();
    this.runner?.terminate();
    for (const reject of this.rejecters) reject(new Error("stopped"));
    this.rejecters.clear();
  }
}
