/** Runs one compiled program. The page ends this worker when time is up. */

import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";

const OUTPUT_LIMIT = 8 * 1024 * 1024;

class OutputLimit extends Error {}

self.onmessage = async ({ data }: MessageEvent<{ id: number; module: WebAssembly.Module; input: string }>) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const stdout = new ConsoleStdout((bytes) => {
    size += bytes.byteLength;
    if (size > OUTPUT_LIMIT) throw new OutputLimit();
    chunks.push(bytes.slice());
  });
  const stderr = new ConsoleStdout(() => {});
  const stdin = new OpenFile(new File(new TextEncoder().encode(data.input)));
  const wasi = new WASI([], [], [stdin, stdout, stderr]);

  let problem = "";
  let time = 0;
  let memory = 0;
  try {
    const instance = (await WebAssembly.instantiate(data.module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    })) as WebAssembly.Instance & {
      exports: { memory: WebAssembly.Memory; _start: () => unknown };
    };
    const start = performance.now();
    try {
      const code = wasi.start(instance);
      if (code) problem = `exited with code ${code}`;
    } catch (error) {
      problem =
        error instanceof OutputLimit ? "produced too much output"
        : error instanceof RangeError ? "used too much stack (deep recursion)"
        : `crashed (${(error as Error).message})`;
    }
    time = performance.now() - start;
    memory = instance.exports.memory.buffer.byteLength;
  } catch (error) {
    problem = `could not start (${(error as Error).message})`;
  }
  const output = await new Blob(chunks as BlobPart[]).text();
  self.postMessage({ id: data.id, problem, time, memory, output });
};
