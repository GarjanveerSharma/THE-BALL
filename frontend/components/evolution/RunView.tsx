"use client";

import Link from "next/link";
import { useState } from "react";

import { ReportView } from "@/components/report/ReportView";
import { EngineOffline } from "@/components/ui/EngineOffline";
import { IN_BROWSER, api } from "@/lib/api";
import { useRun } from "@/lib/useRun";

import { FamilyTree } from "./FamilyTree";
import { ScoreChart } from "./ScoreChart";
import { VariantPanel } from "./VariantPanel";

const TITLES = {
  queued: "Waiting in line",
  running: "Evolving",
  finished: "Finished",
  failed: "Stopped by a problem",
  cancelled: "Cancelled",
};

export function RunView({ id }: { id: string }) {
  const { state, run, connection } = useRun(id);
  const [picked, setPicked] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [problem, setProblem] = useState("");
  const demo = id === "demo";

  async function cancel() {
    setCancelling(true);
    setProblem("");
    try {
      await api.cancel(id);
    } catch (error) {
      setProblem((error as Error).message);
      setCancelling(false);
    }
  }

  if (connection === "missing") {
    return (
      <Shell>
        <h1 className="font-display text-3xl">{demo ? "No recorded run yet" : "This run does not exist"}</h1>
        <p className="text-fog">
          {demo
            ? "Finish a run, then record it with: npm run record-demo"
            : "It may have been deleted. Your other runs are in the list."}
        </p>
        <div className="flex gap-3">
          <Link href="/runs" className="btn btn-main">See all runs</Link>
        </div>
      </Shell>
    );
  }
  if (connection === "offline" && !run) {
    return (
      <Shell>
        <EngineOffline onRetry={() => location.reload()} />
      </Shell>
    );
  }
  if (!run) {
    return (
      <Shell>
        <p className="text-fog">Loading the run</p>
      </Shell>
    );
  }

  const active = state.status === "queued" || state.status === "running";
  const selected =
    state.variants.find((v) => v.id === picked) ??
    state.variants.find((v) => v.id === state.bestId) ??
    state.variants[0];
  const progress =
    state.generation > 0 ? `Generation ${state.generation} of up to ${state.generations}` : "Getting ready";

  return (
    <Shell>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words font-display text-2xl sm:text-3xl">{run.name}</h1>
          <p className="mt-2 text-fog">
            {demo ? "Recording of a real run, played faster. " : ""}
            {TITLES[state.status]}
            {active && state.status === "running" && `. ${progress}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {active && !demo && (
            <button type="button" className="btn" aria-disabled={cancelling} onClick={() => !cancelling && cancel()}>
              {cancelling ? "Cancelling" : "Cancel run"}
            </button>
          )}
          {!active && (
            <Link href={demo ? "/playground" : `/playground?from=${id}`} className="btn">
              {demo ? "Evolve my code" : "Edit and run again"}
            </Link>
          )}
        </div>
      </header>

      {active && !demo && IN_BROWSER && (
        <p className="text-fog">Keep this tab open. The run happens in your browser and can take a few minutes.</p>
      )}
      {active && (
        <p role="status" className="panel flex items-center gap-3 p-4">
          <span aria-hidden className="working size-3 shrink-0 rounded-full bg-hot" />
          {connection === "reconnecting" || connection === "offline"
            ? "Lost the connection to the engine. Trying again"
            : state.message}
        </p>
      )}
      {problem && <p role="alert" className="text-bad">{problem}</p>}
      {state.status === "failed" && (
        <div role="alert" className="panel border-bad/60 p-5">
          <h2 className="font-semibold">What went wrong</h2>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words font-mono text-sm">{state.error}</pre>
        </div>
      )}

      {state.report && <ReportView report={state.report} runId={demo ? null : id} />}

      {state.warnings.length > 0 && (
        <section aria-label="Warnings" className="panel border-sand/50 p-5">
          <h2 className="font-semibold">Keep in mind</h2>
          <ul className="mt-2 grid list-disc gap-1 pl-5">
            {state.warnings.map((w, i) => <li key={i} className="max-w-prose break-words">{w}</li>)}
          </ul>
        </section>
      )}

      {selected && (
        <>
          <div className="grid gap-5 min-[980px]:grid-cols-[minmax(0,1fr)_19rem]">
            <section aria-labelledby="tree" className="panel min-w-0 p-5">
              <h2 id="tree" className="mb-4 text-lg font-semibold">Family tree</h2>
              <FamilyTree
                variants={state.variants}
                baseline={state.baseline}
                bestId={state.bestId}
                selectedId={selected.id}
                onSelect={setPicked}
              />
              <p className="mt-3 text-sm text-fog">
                Blue is as slow as the original, orange is 30 times faster or more. Dashed balls were rejected.
              </p>
            </section>
            <section aria-labelledby="fastest" className="panel p-5">
              <h2 id="fastest" className="mb-4 text-lg font-semibold">Fastest so far</h2>
              {state.baseline ? (
                <ScoreChart variants={state.variants} baseline={state.baseline} />
              ) : (
                <p className="text-fog">Times appear after the first race.</p>
              )}
              {state.tests && (
                <p className="mt-5 text-sm text-fog">
                  {state.tests.total} tests: {state.tests.samples} yours, {state.tests.generated} generated
                </p>
              )}
            </section>
          </div>
          <VariantPanel variant={selected} />
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-5 px-5 pb-20 pt-28 sm:px-8">{children}</div>;
}
