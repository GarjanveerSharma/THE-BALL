"use client";

import { CopyButton } from "@/components/ui/CopyButton";
import { API_URL, IN_BROWSER } from "@/lib/api";
import { mb, ms, times } from "@/lib/format";
import { ballStyle, heatColor, speedHeat } from "@/lib/heat";
import type { Report } from "@/lib/types";

import { CodeDiff } from "./CodeDiff";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportView({ report, runId }: { report: Report; runId: string | null }) {
  const { before, after, improved } = report;
  const heat = improved ? speedHeat(before.time_ms, after.time_ms) : 0;
  const rows = [
    { label: "CPU time", from: before.time_ms, to: after.time_ms, show: ms },
    { label: "Peak memory", from: before.memory_kb, to: after.memory_kb, show: mb },
    { label: "Code size", from: before.code_size, to: after.code_size, show: (v: number) => `${v} characters` },
  ];
  // A win can also be equal speed with less memory.
  const faster = report.speedup > 1.03;

  return (
    <section aria-labelledby="result" className="panel grid grid-cols-[minmax(0,1fr)] gap-7 p-5 sm:p-8">
      <div className="flex flex-wrap items-center gap-6">
        <span aria-hidden className="arrive size-20 shrink-0 rounded-full sm:size-28" style={ballStyle(heat)} />
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="result" className="font-display text-2xl leading-tight sm:text-4xl">
            {!improved ? "Your original stays" : faster ? `${times(report.speedup)} the speed` : "Same speed, less memory"}
          </h2>
          <p className="mt-3 max-w-prose text-mist/90">
            {improved
              ? `${report.best_id} won. ${report.best_idea}`
              : `${report.variants_tried} variants were tried and none was reliably better. The program may already be close to its limit.`}
          </p>
        </div>
      </div>

      {improved && (
        <dl className="grid gap-5 sm:grid-cols-3">
          {rows.map(({ label, from, to, show }) => {
            const top = Math.max(from, to, 1);
            return (
              <div key={label}>
                <dt className="font-semibold">{label}</dt>
                {[
                  ["Before", from, heatColor(0)],
                  ["After", to, heatColor(heat)],
                ].map(([when, value, color]) => (
                  <dd key={when as string} className="mt-2">
                    <span className="flex justify-between gap-2 text-sm">
                      <span className="text-fog">{when}</span>
                      <span className="tabular-nums">{show(value as number)}</span>
                    </span>
                    <span className="mt-1 block h-2.5 rounded-full bg-deep">
                      <span
                        className="block h-full min-w-1 rounded-full"
                        style={{ width: `${((value as number) / top) * 100}%`, background: color as string }}
                      />
                    </span>
                  </dd>
                ))}
              </div>
            );
          })}
        </dl>
      )}

      <p className="max-w-prose text-fog">
        {report.variants_tried} variants tried, {report.variants_rejected} rejected. Checked on {report.tests} tests
        and {report.holdout_tests} unseen ones at the end. Passing tests does not prove correctness, so read the changes.
      </p>

      {improved && (
        <>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-main" onClick={() => download("best.cpp", report.best_code)}>
              Download best.cpp
            </button>
            <CopyButton text={report.best_code} label="Copy best code" />
            {runId && !IN_BROWSER && (
              <a className="btn" href={`${API_URL}/api/runs/${runId}/report.md`} target="_blank" rel="noreferrer">
                Open the text report
              </a>
            )}
          </div>
          <div>
            <h3 className="mb-3 text-lg font-semibold">What changed</h3>
            <CodeDiff diff={report.diff} />
          </div>
        </>
      )}
    </section>
  );
}
