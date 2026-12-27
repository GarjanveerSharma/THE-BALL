/** The prompts for the browser engine. They match engine/theball/llm/prompts.py. */

export interface ParentInfo {
  id: string;
  idea: string;
  code: string;
  time_ms: number;
  memory_kb: number;
}

export interface AiRequest {
  task: "generator" | "variants";
  source: string;
  samples: string[];
  constraints: string;
  problem: string;
  count: number;
  parents: ParentInfo[];
  rejected: { idea: string; error: string }[];
}

export const SYSTEM = `You are an expert competitive programmer and performance engineer.
You write complete, correct, single-file C++ programs that read standard input
and write standard output. Follow the requested answer format exactly.`;

const PLATFORM = `PLATFORM: 32-bit WebAssembly, clang, libc++, C++17.
- No exceptions: never use throw, try or catch.
- "long" and "size_t" have 32 bits. Use "long long" for big values.
- <bits/stdc++.h> is available. GNU extras such as pb_ds, __gcd and pragmas are not.`;

const RULES = `RULES
- Output must be identical to the original program for EVERY valid input, not just the samples.
- Never hardcode sample answers.
- Standard library only. No threads, file access, inline assembly or compiler pragmas.
- No undefined behaviour: no out-of-bounds access, no signed overflow, no uninitialised reads.
- Each program must be complete and compile on its own.
- Keep the code clean and readable, with short comments only where the idea is not obvious.
- Priorities: correctness, then speed, then memory, then readability.`;

const clip = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit)}\n... (cut)`;

const block = (code: string) => "```cpp\n" + code + "\n```";

const samplesText = (samples: string[]) =>
  samples
    .slice(0, 3)
    .map((sample, i) => `SAMPLE INPUT ${i + 1}:\n${clip(sample, 600)}`)
    .join("\n");

export function buildPrompt(request: AiRequest): string {
  return request.task === "generator" ? generatorPrompt(request) : variantsPrompt(request);
}

function generatorPrompt({ source, samples, constraints, problem }: AiRequest): string {
  const text = `Write a C++ program that GENERATES test inputs for the program below.

PROGRAM UNDER TEST
${block(source)}
${samplesText(samples)}
INPUT CONSTRAINTS: ${constraints || "not given; infer safe ones from the code, array sizes and types"}

${PLATFORM}

The generator reads two integers from standard input: seed level
It prints exactly ONE valid input for the program under test, and nothing else.
- Same seed and level must always print the same input (use std::mt19937_64 with the seed).
- level 0: smallest and edge cases. Use seed % 6 to pick a different edge case
  (minimum size, all values equal, extreme values, already sorted, reversed, and so on).
- level 1: tiny random input. Use small value ranges so that duplicates and collisions happen.
- level 2: small random input, around 100 elements.
- level 3: about 1% of the maximum size.
- level 4: about 10% of the maximum size.
- level 5: the maximum size, shaped to make the program do as much work as possible.
- Never break the constraints, and never cause overflow or out-of-bounds access in the program.
- If the input starts with a number of test cases, keep the total size reasonable.

Answer with one \`\`\`cpp code block only.`;
  return problem
    ? `${text}\n\nYour previous generator failed: ${clip(problem, 1200)}\nFix that.`
    : text;
}

function variantsPrompt(request: AiRequest): string {
  const { source, samples, constraints, count, parents, rejected } = request;
  const parts = [
    `Optimize this C++ program. Write ${count} faster variants.`,
    `ORIGINAL PROGRAM\n${block(source)}`,
    samplesText(samples),
    `INPUT CONSTRAINTS: ${constraints || "not given; stay correct for everything the original accepts"}`,
    PLATFORM,
  ];
  for (const parent of parents) {
    const score = `${parent.time_ms.toFixed(1)} ms, ${(parent.memory_kb / 1024).toFixed(1)} MB`;
    parts.push(
      parent.id === "g0"
        ? `PARENT g0 is the original: ${score}`
        : `PARENT ${parent.id} (${parent.idea}): ${score}\n${block(parent.code)}`,
    );
  }
  if (rejected.length) {
    const lines = rejected.map((r) => `- ${r.idea}: ${clip(r.error, 250)}`);
    parts.push(`ALREADY REJECTED, do not repeat these mistakes:\n${lines.join("\n")}`);
  }
  parts.push(
    RULES,
    `Make the ${count} variants really different from each other. Consider a better algorithm or
lower complexity, better data structures, memory layout and cache use, faster input/output, and
combining the strengths of two parents.

ANSWER FORMAT, repeated ${count} times:
### VARIANT
IDEA: one short line saying what changed and why it is faster
PARENT: id of the parent it is based on
\`\`\`cpp
complete program
\`\`\``,
  );
  return parts.join("\n\n");
}
