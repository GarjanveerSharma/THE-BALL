import { ms } from "@/lib/format";
import { heatColor, speedHeat } from "@/lib/heat";
import type { Score, Variant } from "@/lib/types";

/** Fastest first. Bar length is the real CPU time, starting at zero. */
export function ScoreChart({ variants, baseline }: { variants: Variant[]; baseline: Score }) {
  const timed = variants
    .filter((v) => v.status === "passed" && v.score)
    .sort((a, b) => a.score!.time_ms - b.score!.time_ms);
  const shown = timed.slice(0, 6);
  const original = timed.find((v) => v.id === "g0");
  if (original && !shown.includes(original)) shown.push(original);
  const longest = Math.max(baseline.time_ms, ...shown.map((v) => v.score!.time_ms));
  return (
    <ol className="grid gap-3">
      {shown.map((v) => (
        <li key={v.id}>
          <div className="flex justify-between gap-3">
            <span>{v.id === "g0" ? "Original" : v.id}</span>
            <span className="tabular-nums">{ms(v.score!.time_ms)}</span>
          </div>
          <div className="mt-1 h-2.5 rounded-full bg-deep">
            <div
              className="h-full min-w-1 rounded-full transition-[width] duration-700"
              style={{
                width: `${(v.score!.time_ms / longest) * 100}%`,
                background: heatColor(speedHeat(baseline.time_ms, v.score!.time_ms)),
              }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
