"use client";

import { mb, ms } from "@/lib/format";
import { ballStyle, speedHeat } from "@/lib/heat";
import type { Score, Variant } from "@/lib/types";

const COLUMN = 208;
const ROW = 72;
const TOP = 44;
const BALL = 34;
const LABEL = 168;

interface Props {
  variants: Variant[];
  baseline: Score | null;
  bestId: string;
  selectedId: string;
  onSelect: (id: string) => void;
}

const STAGES: Record<string, string> = {
  compile: "Did not compile",
  tests: "Wrong output",
  sanitizer: "Memory error",
  policy: "Not allowed",
  duplicate: "Duplicate",
  benchmark: "Failed in the race",
  "final check": "Failed final check",
};
const WORKING: Record<string, string> = {
  pending: "Waiting",
  compiling: "Compiling",
  testing: "Testing",
  benchmarking: "Racing",
};

export function statusText(v: Variant): string {
  if (v.status === "rejected" && v.stage === "tests" && !v.error.includes("wrong output")) {
    return v.error.includes("timed out") ? "Too slow" : "Crashed";
  }
  if (v.status === "rejected") return STAGES[v.stage] ?? "Rejected";
  if (v.status === "passed" && v.score) return ms(v.score.time_ms);
  return WORKING[v.status] ?? v.status;
}

export function FamilyTree({ variants, baseline, bestId, selectedId, onSelect }: Props) {
  const columns = new Map<number, Variant[]>();
  for (const v of variants) columns.set(v.generation, [...(columns.get(v.generation) ?? []), v]);
  const rows = Math.max(1, ...[...columns.values()].map((c) => c.length));
  const height = TOP + rows * ROW;
  const width = (Math.max(1, columns.size) - 1) * COLUMN + LABEL;

  const place = new Map<string, { x: number; y: number }>();
  for (const [generation, list] of columns) {
    const start = TOP + ((rows - list.length) * ROW) / 2;
    list.forEach((v, i) => {
      place.set(v.id, { x: generation * COLUMN + BALL / 2 + 6, y: start + i * ROW + ROW / 2 });
    });
  }

  // The chain of parents that leads to the current best.
  const lineage = new Set<string>();
  const byId = new Map(variants.map((v) => [v.id, v]));
  for (let v = byId.get(bestId); v && !lineage.has(v.id); v = byId.get(v.parent_ids[0])) {
    lineage.add(v.id);
  }

  return (
    <div className="overflow-x-auto pb-2">
      <div className="relative" style={{ width, height }}>
        {[...columns.keys()].map((g) => (
          <p key={g} className="absolute top-0 text-sm text-fog" style={{ left: g * COLUMN + 6 }}>
            {g === 0 ? "Original" : `Generation ${g}`}
          </p>
        ))}
        <svg aria-hidden width={width} height={height} className="absolute inset-0">
          {variants.map((v) => {
            const to = place.get(v.id)!;
            const from = place.get(v.parent_ids[0]);
            if (!from) return null;
            const strong = lineage.has(v.id);
            // Lines leave after the label, so they never cross the text.
            const start = from.x + LABEL - BALL / 2 - 6;
            const middle = (start + to.x) / 2;
            return (
              <path
                key={v.id}
                d={`M${start},${from.y} C${middle + 12},${from.y} ${middle - 12},${to.y} ${to.x},${to.y}`}
                fill="none"
                stroke={strong ? "#ff7a33" : "#d6ecf2"}
                strokeOpacity={strong ? 0.9 : 0.2}
                strokeWidth={strong ? 2.5 : 1}
              />
            );
          })}
        </svg>
        {variants.map((v) => {
          const { x, y } = place.get(v.id)!;
          const heat = v.score && baseline ? speedHeat(baseline.time_ms, v.score.time_ms) : 0;
          const rejected = v.status === "rejected";
          const working = v.id !== "g0" && v.status in WORKING;
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={v.id === selectedId}
              aria-label={`${v.id === "g0" ? "Original" : v.id}, ${statusText(v)}${v.id === bestId ? ", best so far" : ""}`}
              onClick={() => onSelect(v.id)}
              style={{ left: x - BALL / 2 - 6, top: y - 28, width: LABEL }}
              className={`absolute flex h-14 items-center gap-2.5 rounded-xl px-1.5 text-left transition-[scale] duration-300 ease-spring active:scale-95 ${v.id === selectedId ? "bg-[#24444f]" : "hover:bg-[#1d3a45]"}`}
            >
              <span
                className={`arrive grid shrink-0 place-items-center rounded-full ${working ? "working" : ""} ${rejected ? "border-2 border-dashed border-fog/60 bg-ink text-fog" : ""}`}
                style={{ width: BALL, height: BALL, ...(rejected ? {} : ballStyle(heat)) }}
              >
                {rejected && <span aria-hidden>×</span>}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate font-semibold">
                  {v.id === "g0" ? "Original" : v.id}
                  {v.id === bestId && v.id !== "g0" && <span className="font-normal text-sand"> best</span>}
                </span>
                <span className={`block truncate text-sm ${rejected ? "text-fog" : "text-mist"}`}>
                  {statusText(v)}
                  {v.score && !rejected && <span className="text-fog">, {mb(v.score.memory_kb)}</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
