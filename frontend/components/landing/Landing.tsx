"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { ms, times } from "@/lib/format";

import { Ball, type BallMode, type BallStage } from "./Ball";
import { Languages } from "./Languages";

export interface DemoSummary {
  name: string;
  speedup: number;
  before: number;
  after: number;
  tried: number;
  rejected: number;
}

const STEPS: { title: string; text: string; mode: BallMode; heat: number }[] = [
  {
    title: "You hand over the code",
    text: "Paste a C++ program and a sample input. The engine runs it and saves the output, so every new version can be checked against it.",
    mode: "solo",
    heat: 0,
  },
  {
    title: "AI writes the variants",
    text: "One request, several complete programs. Each tries a different idea: a better algorithm, tighter memory layout, faster input and output.",
    mode: "split",
    heat: 0.05,
  },
  {
    title: "Only correct code moves on",
    text: "Every variant is compiled, tested on many inputs and checked for memory errors. It must match your original every time.",
    mode: "reject",
    heat: 0.15,
  },
  {
    title: "Then they race",
    text: "Correct variants race on the heaviest inputs. Each one runs several times and the median counts, so a lucky run cannot win.",
    mode: "race",
    heat: 0.3,
  },
  {
    title: "The best leads the next round",
    text: "The fastest variant becomes the starting point for the next generation. At the end you get the best code and a before and after report.",
    mode: "merge",
    heat: 1,
  },
];

const PRESS_CYCLE: [BallMode, number][] = [
  ["split", 0],
  ["reject", 900],
  ["race", 1700],
  ["merge", 2700],
  ["solo", 3500],
];

export function Landing({ demo }: { demo: DemoSummary | null }) {
  const [active, setActive] = useState("hero");
  const [pressed, setPressed] = useState<BallMode>("solo");
  const [warmth, setWarmth] = useState(0);
  const [wide, setWide] = useState(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = matchMedia("(min-width: 900px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive((entry.target as HTMLElement).dataset.stage!);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    pageRef.current!.querySelectorAll("[data-stage]").forEach((el) => observer.observe(el));
    const pending = timers.current;
    return () => {
      query.removeEventListener("change", update);
      observer.disconnect();
      pending.forEach(clearTimeout);
    };
  }, []);

  const press = useCallback(() => {
    if (pressed !== "solo") return;
    timers.current = PRESS_CYCLE.map(([mode, delay]) =>
      setTimeout(() => {
        setPressed(mode);
        if (mode === "merge") setWarmth((w) => (w >= 1 ? 0 : Math.min(1, w + 0.34)));
      }, delay),
    );
  }, [pressed]);

  const step = STEPS[Number(active)];
  let stage: BallStage;
  if (step) {
    stage = { mode: step.mode, heat: step.heat, x: wide ? 0.55 : 0.5, y: wide ? 0.54 : 0.4, r: wide ? 0.27 : 0.22 };
  } else if (active === "hero") {
    stage = { mode: pressed, heat: warmth, x: wide ? 0.75 : 0.5, y: wide ? 0.53 : 0.34, r: wide ? 0.28 : 0.25 };
  } else if (active === "rules") {
    stage = { mode: "solo", heat: 1, x: wide ? 0.88 : 0.95, y: 0.55, r: wide ? 0.3 : 0.24 };
  } else if (active === "languages") {
    stage = { mode: "solo", heat: 1, x: 0.5, y: 1.42, r: wide ? 0.62 : 0.7 };
  } else {
    stage = { mode: "solo", heat: 1, x: 0.5, y: wide ? 0.62 : 0.6, r: wide ? 0.42 : 0.4 };
  }

  return (
    <div ref={pageRef} className="overflow-x-clip">
      <Ball stage={stage} onPress={press} />
      {/* Empty space lets touches through to the ball behind. */}
      <div className="pointer-events-none relative z-10 mx-auto max-w-[1240px] px-5 sm:px-8 [&_a]:pointer-events-auto">
        <section data-stage="hero" className="flex min-h-dvh flex-col justify-end pb-12 min-[900px]:justify-center min-[900px]:pb-0">
          <h1 className="font-display text-[clamp(2rem,5.4vw,4.6rem)] font-medium leading-[1.08] tracking-tight">
            Slow code in.
            <br />
            The fastest
            <br />
            survivor out.
          </h1>
          <p className="mt-6 max-w-[34rem] text-lg text-mist/90">
            The Ball turns your C++ program into a faster one. AI writes new versions, then real tests and benchmarks pick the best.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/playground" className="btn btn-main px-6">Evolve my code</Link>
            {demo && <Link href="/runs/demo" className="btn acrylic px-6">Watch a recorded run</Link>}
          </div>
          <p className="mt-6 text-sm text-fog">Tap the ball to see a generation evolve, or drag it around.</p>
        </section>

        <section aria-labelledby="how">
          <h2 id="how" className="sr-only">How it works</h2>
          <ol>
            {STEPS.map((item, i) => (
              <li
                key={item.title}
                data-stage={i}
                className="flex min-h-dvh items-end pb-16 min-[900px]:items-center min-[900px]:pb-0"
              >
                <div className="acrylic pointer-events-auto max-w-[27rem] rounded-3xl p-7 sm:p-9">
                  <h3 className="font-display text-2xl leading-tight">
                    {i + 1}. {item.title}
                  </h3>
                  <p className="mt-4 text-[17px] text-mist/90">{item.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section data-stage="rules" className="flex min-h-dvh items-center py-28">
          <div className="max-w-[44rem]">
            <h2 className="font-display text-[clamp(1.7rem,3.6vw,3rem)] leading-tight">
              What counts as best, in this order
            </h2>
            <ol className="mt-8 divide-y divide-line border-y border-line">
              {[
                ["Correct", "Same output as the original on every test."],
                ["Fast", "Less CPU time on the heaviest inputs."],
                ["Light", "Less peak memory when the times are equal."],
                ["Clean", "Shorter code when everything else is equal."],
              ].map(([name, text]) => (
                <li key={name} className="grid gap-1 py-5 sm:grid-cols-[9rem_1fr] sm:items-baseline">
                  <span className="font-display text-lg">{name}</span>
                  <span className="max-w-md text-mist/90">{text}</span>
                </li>
              ))}
            </ol>
            <p className="mt-8 max-w-xl text-mist/90">
              Read the changes before you use the new code. Tests catch many mistakes, but they cannot prove that a program is correct.
            </p>
          </div>
        </section>

        <Languages />

        <section data-stage="end" className="flex min-h-dvh flex-col items-center justify-center py-28 text-center">
          <div className="acrylic pointer-events-auto w-full max-w-[38rem] rounded-3xl p-8 sm:p-12">
            {demo ? (
              <>
                <h2 className="font-display text-3xl leading-tight">
                  {demo.name}, now at {times(demo.speedup)} the speed
                </h2>
                <p className="mx-auto mt-4 max-w-md text-mist/90">
                  From {ms(demo.before)} to {ms(demo.after)}. {demo.tried} variants were written,{" "}
                  {demo.rejected} were rejected. This is a recording of a real run.
                </p>
              </>
            ) : (
              <>
                <h2 className="font-display text-3xl leading-tight">Bring your slowest program</h2>
                <p className="mx-auto mt-4 max-w-md text-mist/90">
                  Paste it in, press start, and watch new versions compete one generation at a time.
                </p>
              </>
            )}
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/playground" className="btn btn-main px-6">Evolve my code</Link>
              {demo && <Link href="/runs/demo" className="btn px-6">Watch the run</Link>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
