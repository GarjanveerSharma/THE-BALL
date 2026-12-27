/** The evolution loop of engine/theball/evolution.py, for the browser. */

import { createTwoFilesPatch } from "diff";

import type { AiRequest } from "../ai/prompts";
import type { EngineEvent, Report, RunRequest, Score, Variant } from "../types";
import { fingerprint, forbidden, isBetter, parseCode, parseVariants, rank, sameOutput, stripComments } from "./text";
import { type Built, EngineError, type Result, Toolchain } from "./toolchain";

interface TestCase {
  name: string;
  input: string;
  expected: string;
  baseline: number; // milliseconds the original needs
  checked: boolean; // the original passes the extra checks on this input
}

type Plan = [level: number, seed: number][];
const seeds = (level: number, from: number, to: number): Plan =>
  Array.from({ length: to - from }, (_, i) => [level, from + i]);
const MAIN_PLAN: Plan = [
  ...seeds(0, 0, 6), ...seeds(1, 0, 8), ...seeds(2, 1, 4), ...seeds(3, 1, 3), ...seeds(4, 1, 3), ...seeds(5, 1, 3),
];
/** Never used before the final check. */
const FINAL_PLAN: Plan = [...seeds(1, 100, 110), ...seeds(2, 101, 103), ...seeds(3, 101, 102), ...seeds(4, 101, 102)];

const SURVIVORS = 2;
const PATIENCE = 2;
const RUNS = 7;
const AI_WAITS_S = [8, 20, 40];

class Stopped extends Error {}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const round = (value: number) => Math.round(value * 1000) / 1000;
const preview = (text: string, limit = 80) => {
  const clean = text.trim();
  return JSON.stringify(clean.length <= limit ? clean : `${clean.slice(0, limit)}...`);
};

export class Evolution {
  private tools: Toolchain;
  private abort = new AbortController();
  private timeLimit: number;
  private variants: Variant[] = [];
  private modules = new Map<string, { normal: WebAssembly.Module; checked?: WebAssembly.Module }>();
  private tests: TestCase[] = [];
  private heaviest: TestCase[] = [];
  private seen = new Set<string>();
  private warnings: string[] = [];
  private extraChecks = true;

  /** `progress` messages are shown, but not stored with the run. */
  constructor(
    private request: RunRequest,
    private emit: (event: EngineEvent) => void,
    private progress: (message: string) => void,
  ) {
    this.timeLimit = request.time_limit_s * 1000;
    this.tools = new Toolchain(request.std, request.memory_limit_mb, (fraction) =>
      this.progress(`Loading the C++ compiler, ${Math.min(100, Math.round(fraction * 100))}% (first time only)`),
    );
  }

  cancel(): void {
    this.abort.abort();
    this.tools.stop();
  }

  /** Always ends with one finished, failed or cancelled event. */
  async run(): Promise<void> {
    try {
      const report = await this.evolve();
      this.emit({ type: "finished", data: { report } });
    } catch (error) {
      if (this.abort.signal.aborted) {
        this.emit({ type: "cancelled", data: {} });
      } else {
        const known = error instanceof EngineError;
        this.emit({ type: "failed", data: { error: known ? error.message : `Unexpected problem: ${error}` } });
      }
    } finally {
      this.tools.stop();
    }
  }

  private status(message: string): void {
    if (this.abort.signal.aborted) throw new Stopped();
    this.emit({ type: "status", data: { message } });
  }

  private warn(message: string): void {
    this.warnings.push(message);
    this.emit({ type: "warning", data: { message } });
  }

  private update(variant: Variant, changes: Partial<Variant>): void {
    Object.assign(variant, changes);
    this.emit({ type: "variant", data: { variant: { ...variant } } });
  }

  private reject(variant: Variant, stage: string, error: string, changes: Partial<Variant> = {}): void {
    this.update(variant, { status: "rejected", stage, error: error.trim().slice(0, 1500), ...changes });
  }

  // ---------- the loop ----------

  private async evolve(): Promise<Report> {
    const original = await this.prepareOriginal();
    const generator = await this.prepareTests();
    this.heaviest = [...this.tests].sort((a, b) => b.baseline - a.baseline).slice(0, 3);
    this.status("Benchmarking the original");
    await this.measure([original]);
    if (!original.score) throw new EngineError("The original program failed during the benchmark");
    this.emit({ type: "baseline", data: { score: original.score } });
    if (original.score.time_ms < 10) {
      this.warn(
        "The original finishes in a few milliseconds even on the largest input found. " +
          "Timing differences may be noise; add input limits or a bigger sample.",
      );
    }

    let best = original;
    let stale = 0;
    for (let number = 1; number <= this.request.generations; number++) {
      this.emit({ type: "generation_started", data: { number, total: this.request.generations } });
      let created: Variant[];
      try {
        created = await this.createGeneration(number);
      } catch (error) {
        if (number === 1 || !(error instanceof EngineError)) throw error;
        this.warn(`Stopped early: ${error.message}`);
        break;
      }
      await this.evaluate(created);
      const leader = rank(this.variants)[0];
      if (leader !== best) {
        best = leader;
        stale = 0;
        this.emit({ type: "new_best", data: { id: best.id, score: best.score } });
      } else {
        stale++;
      }
      this.emit({ type: "generation_finished", data: { number, best_id: best.id } });
      if (stale >= PATIENCE) break;
    }
    return this.finalize(original, generator);
  }

  // ---------- preparation ----------

  private async prepareOriginal(): Promise<Variant> {
    this.status("Compiling your program");
    const { source } = this.request;
    const built = await this.tools.compile(source, false);
    if (!built.module) {
      const hint = /exceptions disabled/.test(built.messages)
        ? "This site cannot run programs that use throw, try or catch. The version for your own computer can.\n\n"
        : "";
      throw new EngineError(`${hint}Your program does not compile here:\n${built.messages.slice(0, 1500)}`);
    }
    const checked = await this.tools.compile(source, true);
    this.extraChecks = !!checked.module;
    if (/\blong\b(?!\s+(long|double|int\s+long))/.test(stripComments(source).replace(/\blong\s+long\b/g, ""))) {
      this.warn('In the browser "long" has only 32 bits. If your program needs more, use "long long".');
    }
    const original: Variant = {
      ...blank("g0", 0, source),
      idea: "Original program",
    };
    this.modules.set("g0", { normal: built.module, checked: checked.module });
    this.variants.push(original);
    this.seen.add(fingerprint(source));
    return original;
  }

  /** Records what the original prints for an input. */
  private async makeTest(name: string, input: string): Promise<{ test?: TestCase; problem: string }> {
    const { normal, checked } = this.modules.get("g0")!;
    const first = await this.tools.run(normal, input, this.timeLimit);
    if (first.problem) return { problem: `the original ${first.problem}` };
    const second = await this.tools.run(normal, input, this.timeLimit);
    if (second.problem || !sameOutput(first.output, second.output, this.request.float_tolerance)) {
      return { problem: "the original gives a different output on every run (random or time based)" };
    }
    const baseline = Math.min(first.time, second.time);
    let clean = false;
    if (checked) clean = !(await this.tools.run(checked, input, checkLimit(baseline))).problem;
    return { test: { name, input, expected: first.output, baseline, checked: clean }, problem: "" };
  }

  private async prepareTests(): Promise<WebAssembly.Module | null> {
    this.status("Recording the original's output on your samples");
    for (const [index, input] of this.request.inputs.entries()) {
      const { test, problem } = await this.makeTest(`sample ${index + 1}`, input);
      if (!test) throw new EngineError(`Sample input ${index + 1}: ${problem}`);
      if (this.extraChecks && !test.checked) {
        this.warn(
          `Sample ${index + 1}: your original program itself has a memory error or undefined behaviour here. ` +
            "Its output may not be reliable.",
        );
      }
      this.tests.push(test);
    }

    this.status("Asking the AI for a test input generator");
    const { generator, problem } = await this.createGenerator();
    if (generator) {
      this.status("Creating test inputs");
      this.tests.push(...(await this.generate(generator, MAIN_PLAN)));
    } else {
      this.warn(
        `No extra tests could be made (${problem.slice(0, 300)}). ` +
          "Only your samples are used, so correctness is much less certain.",
      );
    }
    const samples = this.request.inputs.length;
    this.emit({
      type: "tests_ready",
      data: { total: this.tests.length, samples, generated: this.tests.length - samples },
    });
    return generator;
  }

  private async createGenerator(): Promise<{ generator: WebAssembly.Module | null; problem: string }> {
    let problem = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      let source: string;
      try {
        source = parseCode((await this.ask({ task: "generator", problem })).text);
      } catch (error) {
        if (!(error instanceof EngineError)) throw error;
        return { generator: null, problem: error.message };
      }
      if (!source) {
        problem = "the answer had no complete code block";
        continue;
      }
      const built = await this.tools.compile(source, false);
      if (!built.module) {
        problem = `compile error: ${built.messages}`;
        continue;
      }
      problem = await this.tryGenerator(built.module);
      if (!problem) return { generator: built.module, problem };
    }
    return { generator: null, problem };
  }

  private async tryGenerator(generator: WebAssembly.Module): Promise<string> {
    for (const [level, seed] of [[0, 0], [1, 1], [2, 1]]) {
      const made = await this.tools.run(generator, `${seed} ${level}\n`, 10_000);
      let problem = made.problem || (made.output.trim() ? "" : "printed nothing");
      if (!problem) {
        const { test, problem: refused } = await this.makeTest("trial", made.output);
        problem = refused;
        if (test && this.extraChecks && !test.checked) {
          problem = "this input makes the original read out of bounds or overflow; it is not valid";
        }
      }
      if (problem) return `level ${level}, seed ${seed}: ${problem}`;
    }
    return "";
  }

  /** Inputs that the original cannot handle in time or cleanly are left out. */
  private async generate(generator: WebAssembly.Module, plan: Plan): Promise<TestCase[]> {
    const known = new Set(this.tests.map((t) => t.input));
    const tests: TestCase[] = [];
    for (const [level, seed] of plan) {
      const made = await this.tools.run(generator, `${seed} ${level}\n`, 10_000);
      if (made.problem || !made.output.trim() || known.has(made.output)) continue;
      known.add(made.output);
      const { test } = await this.makeTest(`generated level ${level} seed ${seed}`, made.output);
      if (test && (test.checked || !this.extraChecks)) tests.push(test);
    }
    return tests;
  }

  // ---------- one generation ----------

  private async createGeneration(number: number): Promise<Variant[]> {
    this.status(`Generation ${number}: asking the AI for variants`);
    const parents = rank(this.variants).slice(0, SURVIVORS);
    const question = {
      task: "variants" as const,
      count: this.request.population,
      parents: parents.map((p) => ({
        id: p.id,
        idea: p.idea,
        code: p.id === "g0" ? "" : p.code,
        time_ms: p.score!.time_ms,
        memory_kb: p.score!.memory_kb,
      })),
      rejected: this.variants
        .filter((v) => v.status === "rejected")
        .slice(-6)
        .map((v) => ({ idea: v.idea || v.id, error: v.error.slice(0, 300) })),
    };
    let reply = await this.ask(question);
    let parsed = parseVariants(reply.text);
    if (!parsed.length) {
      reply = await this.ask(question);
      parsed = parseVariants(reply.text);
    }
    if (!parsed.length) throw new EngineError("The AI answered without any complete program");

    const created: Variant[] = [];
    for (const [index, item] of parsed.slice(0, this.request.population).entries()) {
      const variant: Variant = {
        ...blank(`g${number}-v${index + 1}`, number, item.code),
        idea: item.idea,
        parent_ids: [parents.some((p) => p.id === item.parent) ? item.parent : parents[0].id],
        provider: reply.provider,
      };
      this.variants.push(variant);
      this.update(variant, {});
      const mark = fingerprint(item.code);
      const reason = forbidden(item.code, this.request.source);
      if (this.seen.has(mark)) this.reject(variant, "duplicate", "Same code as an earlier variant");
      else if (reason) this.reject(variant, "policy", `Not allowed: uses ${reason}`);
      else {
        this.seen.add(mark);
        created.push(variant);
      }
    }
    return created;
  }

  private async evaluate(variants: Variant[]): Promise<void> {
    const passed: Variant[] = [];
    for (const variant of variants) {
      this.status(`Testing ${variant.id}`);
      this.update(variant, { status: "compiling" });
      const normal = await this.tools.compile(variant.code, false);
      let checked: Built | undefined;
      if (normal.module && this.extraChecks) checked = await this.tools.compile(variant.code, true);
      if (!normal.module || (checked && !checked.module)) {
        this.reject(variant, "compile", normal.module ? checked!.messages : normal.messages);
        continue;
      }
      this.modules.set(variant.id, { normal: normal.module, checked: checked?.module });
      this.update(variant, { status: "testing", tests_total: this.tests.length });
      const { count, problem, stage } = await this.test(variant.id, this.tests);
      if (problem) {
        this.reject(variant, stage, problem, { tests_passed: count });
      } else {
        this.update(variant, { status: "benchmarking", tests_passed: count });
        passed.push(variant);
      }
    }
    if (passed.length) this.status("Racing the correct variants");
    await this.measure(passed);
  }

  private async test(id: string, tests: TestCase[]): Promise<{ count: number; problem: string; stage: string }> {
    const { normal, checked } = this.modules.get(id)!;
    const check = (test: TestCase, result: Result): string => {
      if (result.problem) return `${test.name}: ${result.problem}`;
      if (sameOutput(test.expected, result.output, this.request.float_tolerance)) return "";
      const detail =
        test.input.length <= 200
          ? ` for input ${preview(test.input, 200)}, expected ${preview(test.expected)}, got ${preview(result.output)}`
          : "";
      return `${test.name}: wrong output${detail}`;
    };
    for (const [count, test] of tests.entries()) {
      // No need to wait for a variant that is far slower than the original.
      const limit = Math.min(this.timeLimit, 500 + test.baseline * 4);
      const problem = check(test, await this.tools.run(normal, test.input, limit));
      if (problem) return { count, problem, stage: "tests" };
    }
    if (checked) {
      for (const test of tests.filter((t) => t.checked)) {
        const problem = check(test, await this.tools.run(checked, test.input, checkLimit(test.baseline)));
        if (problem) return { count: tests.length, problem, stage: "sanitizer" };
      }
    }
    return { count: tests.length, problem: "", stage: "" };
  }

  /** Median time per input, summed. Programs take turns, so a slow moment hits all of them. */
  private async benchmark(variants: Variant[], runs: number): Promise<Map<string, Score>> {
    const active = new Map(variants.map((v) => [v.id, { time: 0, memory: 0, size: v.code.replace(/\s+/g, "").length }]));
    for (const test of this.heaviest) {
      const samples = new Map<string, number[]>();
      // The first round only warms up the browser's own optimizer.
      for (let round = 0; round <= (test.baseline > 1000 ? 3 : runs); round++) {
        for (const [id, total] of [...active]) {
          const result = await this.tools.run(this.modules.get(id)!.normal, test.input, this.timeLimit * 1.5);
          if (result.problem) {
            active.delete(id);
            continue;
          }
          if (round > 0) samples.set(id, [...(samples.get(id) ?? []), result.time]);
          total.memory = Math.max(total.memory, result.memoryKb);
        }
      }
      for (const [id, total] of active) total.time += median(samples.get(id)!);
    }
    return new Map(
      [...active].map(([id, t]) => [
        id,
        { time_ms: round(t.time), wall_ms: round(t.time), memory_kb: t.memory, code_size: t.size },
      ]),
    );
  }

  private async measure(variants: Variant[]): Promise<void> {
    if (!variants.length) return;
    const scores = await this.benchmark(variants, RUNS);
    for (const variant of variants) {
      const score = scores.get(variant.id);
      if (score) this.update(variant, { status: "passed", score });
      else this.reject(variant, "benchmark", "Failed or timed out during the benchmark");
    }
  }

  // ---------- final check ----------

  private async finalize(original: Variant, generator: WebAssembly.Module | null): Promise<Report> {
    this.status("Final check on unseen inputs");
    const unseen = generator ? await this.generate(generator, FINAL_PLAN) : [];
    let best = original;
    let before = original.score!;
    let after = original.score!;
    for (const candidate of rank(this.variants).filter((v) => v !== original).slice(0, 3)) {
      const { problem } = await this.test(candidate.id, unseen);
      if (problem) {
        this.reject(candidate, "final check", problem);
        continue;
      }
      // Both programs are measured side by side, so the comparison is fair.
      const scores = await this.benchmark([original, candidate], RUNS + 4);
      const [old, next] = [scores.get("g0"), scores.get(candidate.id)];
      if (old && next && isBetter(next, old)) {
        [best, before, after] = [candidate, old, next];
        break;
      }
    }
    const tried = this.variants.filter((v) => v.generation > 0);
    const patch = createTwoFilesPatch("original.cpp", "best.cpp", original.code, best.code);
    return {
      improved: best !== original,
      best_id: best.id,
      best_idea: best.idea,
      best_code: best.code,
      original_code: original.code,
      before,
      after,
      speedup: Math.round((before.time_ms / Math.max(after.time_ms, 0.001)) * 100) / 100,
      memory_change_percent: Math.round((after.memory_kb / before.memory_kb - 1) * 1000) / 10,
      tests: this.tests.length,
      holdout_tests: unseen.length,
      variants_tried: tried.length,
      variants_rejected: tried.filter((v) => v.status === "rejected").length,
      generations: Math.max(...this.variants.map((v) => v.generation)),
      diff: patch.slice(patch.indexOf("--- ")),
      warnings: this.warnings,
      sandbox: "browser",
    };
  }

  // ---------- AI ----------

  private async ask(question: Partial<AiRequest>): Promise<{ text: string; provider: string }> {
    const body = JSON.stringify({
      source: this.request.source,
      samples: this.request.inputs.slice(0, 3).map((s) => s.slice(0, 700)),
      constraints: this.request.constraints,
      ...question,
    });
    for (let attempt = 0; ; attempt++) {
      let message = "The free AI could not be reached. Check your internet connection.";
      let retry = true;
      try {
        const response = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: this.abort.signal,
        });
        const data = await response.json().catch(() => null);
        if (response.ok && data) return data;
        message = data?.error ?? `The free AI did not answer (error ${response.status}).`;
        retry = data?.retry ?? response.status >= 500;
      } catch (error) {
        if (this.abort.signal.aborted) throw error;
      }
      if (!retry || attempt >= AI_WAITS_S.length) throw new EngineError(message);
      this.emit({ type: "llm_wait", data: { seconds: AI_WAITS_S[attempt], reason: message } });
      await this.sleep(AI_WAITS_S[attempt] * 1000);
    }
  }

  private sleep(milliseconds: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, milliseconds);
      this.abort.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new Stopped());
      }, { once: true });
    });
  }
}

const checkLimit = (baseline: number) => Math.min(20_000, 3000 + baseline * 30);

function blank(id: string, generation: number, code: string): Variant {
  return {
    id, generation, code, idea: "", parent_ids: [], provider: "", status: "pending",
    stage: "", error: "", tests_passed: 0, tests_total: 0, score: null,
  };
}
