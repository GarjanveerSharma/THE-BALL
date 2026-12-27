/** Reading the AI's answers and comparing program output. */

import type { Variant } from "../types";

const CODE = /```[^\n`]*\n([\s\S]*?)\n?```/g;

/** The longest complete code block, or "". */
export function parseCode(text: string): string {
  return [...text.matchAll(CODE)].map((m) => m[1].trim()).reduce((a, b) => (b.length > a.length ? b : a), "");
}

export function parseVariants(text: string): { idea: string; parent: string; code: string }[] {
  const found = [];
  let before = 0;
  for (const match of text.matchAll(CODE)) {
    const header = text.slice(before, match.index);
    before = match.index + match[0].length;
    const code = match[1].trim();
    if (!code.includes("main")) continue; // an explanation snippet, not a program
    const idea = [...header.matchAll(/IDEA\W*(.+)/g)].at(-1)?.[1] ?? "";
    const parent = [...header.matchAll(/PARENT\W*([\w-]+)/g)].at(-1)?.[1] ?? "";
    found.push({ idea: idea.replace(/^[ *]+|[ *]+$/g, "").slice(0, 300), parent, code: `${code}\n` });
  }
  return found;
}

const TOKEN =
  /R"([^()\s\\]{0,16})\([\s\S]*?\)\1"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;

export const stripComments = (code: string) =>
  code.replace(TOKEN, (token) => (token.startsWith("/") ? " " : token));

/** Same value for programs that differ only in comments or spacing. */
export const fingerprint = (code: string) => stripComments(code).replace(/\s+/g, "");

/** Reason to refuse AI-written code, or "". */
export function forbidden(code: string, original: string): string {
  const rules: [string, RegExp][] = [
    ["compiler pragmas", /#\s*pragma\s+(GCC|clang|omp)|__attribute__\s*\(\(\s*(optimize|target)/],
    ["threads", /<thread>|<future>|<pthread\.h>/],
    ["inline assembly", /\b(asm|__asm__)\b/],
  ];
  const [clean, own] = [stripComments(code), stripComments(original)];
  return rules.find(([, pattern]) => pattern.test(clean) && !pattern.test(own))?.[0] ?? "";
}

/** Ignores spaces at line ends and blank lines at the end. */
export const normalize = (output: string) =>
  output.trimEnd().split("\n").map((line) => line.trimEnd()).join("\n");

export function sameOutput(expected: string, actual: string, tolerance: number | null): boolean {
  if (normalize(expected) === normalize(actual)) return true;
  if (tolerance === null) return false;
  const left = expected.split(/\s+/).filter(Boolean);
  const right = actual.split(/\s+/).filter(Boolean);
  return left.length === right.length && left.every((a, i) => a === right[i] || close(a, right[i], tolerance));
}

function close(a: string, b: string, tolerance: number): boolean {
  if (!/[.eE]/.test(a + b)) return false; // integers must match exactly
  const [x, y] = [Number(a), Number(b)];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= Math.max(tolerance * Math.max(Math.abs(x), Math.abs(y)), tolerance);
}

const TIME_TIE = 0.03; // differences below 3% are measurement noise
const MEMORY_TIE = 0.05;

function groups(items: Variant[], key: (v: Variant) => number, tolerance: number): Variant[][] {
  const result: Variant[][] = [];
  for (const item of [...items].sort((a, b) => key(a) - key(b))) {
    const last = result.at(-1);
    if (last && key(item) <= key(last[0]) * (1 + tolerance)) last.push(item);
    else result.push([item]);
  }
  return result;
}

/** Best first: time, then memory, then code size. */
export function rank(variants: Variant[]): Variant[] {
  const usable = variants.filter((v) => v.status === "passed" && v.score);
  return groups(usable, (v) => v.score!.time_ms, TIME_TIE).flatMap((sameTime) =>
    groups(sameTime, (v) => v.score!.memory_kb, MEMORY_TIE).flatMap((sameMemory) =>
      sameMemory.sort((a, b) => a.score!.code_size - b.score!.code_size),
    ),
  );
}

type Measured = { time_ms: number; memory_kb: number };

export function isBetter(next: Measured, old: Measured): boolean {
  if (next.time_ms < old.time_ms * (1 - TIME_TIE)) return true;
  return next.time_ms <= old.time_ms * (1 + TIME_TIE) && next.memory_kb < old.memory_kb * 0.9;
}
