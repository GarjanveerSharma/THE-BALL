export type RunStatus = "queued" | "running" | "finished" | "failed" | "cancelled";

export interface Score {
  time_ms: number;
  wall_ms: number;
  memory_kb: number;
  code_size: number;
}

export interface Variant {
  id: string;
  generation: number;
  code: string;
  idea: string;
  parent_ids: string[];
  provider: string;
  status: "pending" | "compiling" | "testing" | "benchmarking" | "passed" | "rejected";
  stage: string;
  error: string;
  tests_passed: number;
  tests_total: number;
  score: Score | null;
}

export interface Report {
  improved: boolean;
  best_id: string;
  best_idea: string;
  best_code: string;
  original_code: string;
  before: Score;
  after: Score;
  speedup: number;
  memory_change_percent: number;
  tests: number;
  holdout_tests: number;
  variants_tried: number;
  variants_rejected: number;
  generations: number;
  diff: string;
  warnings: string[];
  sandbox: string;
}

export interface RunRequest {
  name: string;
  source: string;
  inputs: string[];
  constraints: string;
  generations: number;
  population: number;
  time_limit_s: number;
  memory_limit_mb: number;
  std: "c++17" | "gnu++17" | "c++20" | "gnu++20";
  float_tolerance: number | null;
}

export interface RunSummary {
  id: string;
  name: string;
  status: RunStatus;
  created_at: number;
  finished_at: number | null;
  error: string | null;
  speedup: number | null;
}

export interface RunDetail extends RunSummary {
  request: RunRequest;
}

export interface Health {
  ok: boolean;
  sandbox: string;
  problems: string[];
}

/** One engine event. The fields in `data` depend on `type`. */
export interface EngineEvent {
  type: string;
  data: any;
}
