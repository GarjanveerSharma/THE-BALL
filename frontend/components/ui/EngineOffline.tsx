import { SHOWCASE } from "@/lib/api";

import { CopyButton } from "./CopyButton";
import { Showcase } from "./Showcase";

const COMMAND =
  "uvicorn app.main:app --app-dir backend --port 8000 --timeout-graceful-shutdown 3";

export function EngineOffline({ onRetry }: { onRetry?: () => void }) {
  if (SHOWCASE) return <Showcase />;

  return (
    <section className="panel grid gap-3 p-5" aria-label="Engine not running">
      <h2 className="text-lg font-semibold">The engine is not running</h2>
      <p className="max-w-prose text-fog">
        New runs need the engine on your computer. Start it from the project folder (in WSL on
        Windows, with the virtual environment active):
      </p>
      <pre className="overflow-x-auto rounded-lg bg-deep p-3 font-mono text-sm">{COMMAND}</pre>
      <div className="flex flex-wrap gap-3">
        <CopyButton text={COMMAND} label="Copy command" />
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>Check again</button>
        )}
      </div>
    </section>
  );
}
