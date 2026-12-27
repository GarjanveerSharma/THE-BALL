/** Compiles C++ to WebAssembly with clang, inside the visitor's browser. */

// Pinned version. About 27 MB to download the first time, then cached by the browser.
const CLANG = "https://cdn.jsdelivr.net/npm/@yowasp/clang@22.0.0-git20695-13/gen/bundle.js";

const HEADERS =
  "algorithm array bitset cassert cctype cfloat chrono climits cmath complex cstdint cstdio cstdlib " +
  "cstring ctime deque functional iomanip iostream iterator limits list map memory numeric optional " +
  "queue random set sstream stack string string_view tuple unordered_map unordered_set utility vector";
const ALL_HEADERS = HEADERS.split(" ").map((h) => `#include <${h}>\n`).join("");

type Files = { [name: string]: Files | string | Uint8Array };
type RunClang = (
  args: string[] | null,
  files: Files,
  options: {
    stdout?: (bytes: Uint8Array | null) => void;
    stderr?: (bytes: Uint8Array | null) => void;
    fetchProgress?: (p: { totalLength: number; doneLength: number }) => void;
  },
) => Promise<Files>;

let clang: Promise<RunClang> | undefined;

async function load(): Promise<RunClang> {
  const bundle = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ CLANG);
  const runClang: RunClang = bundle.runClang;
  // Without arguments it only downloads the compiler.
  await runClang(null, {}, {
    fetchProgress: (p) => self.postMessage({ progress: p.doneLength / p.totalLength }),
  });
  return runClang;
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; source: string; flags: string[] }>) => {
  const { id, source, flags } = data;
  const decoder = new TextDecoder();
  let messages = "";
  const collect = (bytes: Uint8Array | null) => {
    if (bytes) messages += decoder.decode(bytes, { stream: true });
  };
  let run: RunClang;
  try {
    clang ??= load();
    run = await clang;
  } catch {
    clang = undefined;
    self.postMessage({ id, fatal: "The C++ compiler could not be loaded. Check your internet connection and try again." });
    return;
  }
  try {
    const files = await run(["clang++", ...flags, "-I.", "main.cpp", "-o", "main.wasm"],
      { "main.cpp": source, bits: { "stdc++.h": ALL_HEADERS } },
      { stdout: collect, stderr: collect });
    const module = await WebAssembly.compile(files["main.wasm"] as Uint8Array<ArrayBuffer>);
    self.postMessage({ id, module, messages });
  } catch (error) {
    // clang reports problems in the code as a non-zero exit with messages.
    if (messages) self.postMessage({ id, messages });
    else self.postMessage({ id, fatal: `The C++ compiler stopped: ${(error as Error).message}` });
  }
};
