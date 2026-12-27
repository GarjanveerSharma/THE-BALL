"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { EngineOffline } from "@/components/ui/EngineOffline";
import { api } from "@/lib/api";
import { times } from "@/lib/format";
import { ballStyle, speedHeat } from "@/lib/heat";
import type { RunSummary } from "@/lib/types";

function outcome(run: RunSummary): string {
  if (run.status === "finished") {
    return run.speedup && run.speedup > 1.03 ? `${times(run.speedup)} speed` : "Little or no gain";
  }
  return { queued: "Waiting", running: "Running", failed: "Failed", cancelled: "Cancelled" }[run.status];
}

export function RunList() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [confirming, setConfirming] = useState("");
  const [problem, setProblem] = useState("");

  const load = useCallback(() => {
    api.list().then(
      (list) => {
        setRuns(list);
        setOffline(false);
      },
      () => setOffline(true),
    );
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => !document.hidden && load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  async function remove(id: string) {
    setProblem("");
    try {
      await api.remove(id);
    } catch (error) {
      setProblem((error as Error).message);
    }
    setConfirming("");
    load();
  }

  return (
    <div className="mx-auto grid max-w-[960px] gap-6 px-5 pb-20 pt-28 sm:px-8">
      <h1 className="font-display text-3xl sm:text-4xl">Runs</h1>
      {offline && <EngineOffline onRetry={load} />}
      <p role="alert" className="text-bad empty:hidden">{problem}</p>
      {runs?.length === 0 && (
        <div className="panel grid justify-items-start gap-4 p-6">
          <p>No runs yet. Give The Ball a program and watch it evolve.</p>
          <Link href="/playground" className="btn btn-main">Open the playground</Link>
        </div>
      )}
      {!!runs?.length && (
        <ul className="panel divide-y divide-line">
          {runs.map((run) => {
            const active = run.status === "queued" || run.status === "running";
            return (
              <li key={run.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-5">
                <Link href={`/runs/${run.id}`} className="flex min-h-14 min-w-0 flex-1 basis-60 items-center gap-4">
                  <span
                    aria-hidden
                    className={`size-7 shrink-0 rounded-full ${active ? "working" : ""}`}
                    style={ballStyle(speedHeat(run.speedup ?? 1, 1))}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{run.name}</span>
                    <span className="block text-sm text-fog">
                      {new Date(run.created_at * 1000).toLocaleString()}
                    </span>
                  </span>
                </Link>
                <span className="text-mist">{outcome(run)}</span>
                {!active &&
                  (confirming === run.id ? (
                    <span className="flex gap-2">
                      <button type="button" className="btn text-bad" onClick={() => remove(run.id)}>Delete for good</button>
                      <button type="button" className="btn" onClick={() => setConfirming("")}>Keep</button>
                    </span>
                  ) : (
                    <button type="button" className="btn" aria-label={`Delete ${run.name}`} onClick={() => setConfirming(run.id)}>
                      Delete
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
