import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { Landing, type DemoSummary } from "@/components/landing/Landing";
import type { Report } from "@/lib/types";

/** The demo section only appears when a real run has been recorded. */
function readDemo(): DemoSummary | null {
  const file = join(process.cwd(), "public", "demo", "run.json");
  if (!existsSync(file)) return null;
  const { run, events } = JSON.parse(readFileSync(file, "utf8"));
  const report: Report | undefined = events.at(-1)?.data.report;
  if (!report?.improved) return null;
  return {
    name: run.name,
    speedup: report.speedup,
    before: report.before.time_ms,
    after: report.after.time_ms,
    tried: report.variants_tried,
    rejected: report.variants_rejected,
  };
}

export default function Home() {
  return <Landing demo={readDemo()} />;
}
