"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export const REPO =
  process.env.NEXT_PUBLIC_GITHUB_URL || "https://github.com/GarjanveerSharma/THE-BALL";

/** Shown on the public site, where there is no engine to run new code. */
export function Showcase() {
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    fetch("/demo/run.json", { method: "HEAD" }).then(
      (response) => setDemo(response.ok),
      () => setDemo(false),
    );
  }, []);
  return (
    <section aria-labelledby="showcase" className="panel grid gap-4 p-6">
      <h2 id="showcase" className="font-display text-xl">Evolve your own code</h2>
      <p className="max-w-prose text-mist/90">
        The Ball is free and open source. Get it from GitHub, add a free Gemini key and see how
        fast your programs can get, on your own computer.
      </p>
      <div className="flex flex-wrap gap-3">
        <a href={REPO} className="btn btn-main">Get The Ball on GitHub</a>
        {demo && <Link href="/runs/demo" className="btn">Watch a recorded run</Link>}
      </div>
    </section>
  );
}
