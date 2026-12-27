/** Renders the unified diff that the engine sends. */
export function CodeDiff({ diff }: { diff: string }) {
  const lines = diff.split("\n").slice(2); // skip the two file name lines
  return (
    <div tabIndex={0} role="region" aria-label="Changes" className="max-h-[560px] overflow-auto rounded-xl border border-line bg-deep py-3">
      <pre className="w-max min-w-full font-mono text-sm leading-6">
        {lines.map((line, i) => {
          const kind = line[0];
          const color =
            kind === "+" ? "bg-good/15 text-good" : kind === "-" ? "bg-bad/15 text-bad" : kind === "@" ? "text-fog" : "";
          return (
            <span key={i} className={`block px-4 ${color}`}>
              {kind === "@" ? "..." : line || " "}
            </span>
          );
        })}
      </pre>
    </div>
  );
}
