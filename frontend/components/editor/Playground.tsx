"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { EngineOffline } from "@/components/ui/EngineOffline";
import { ApiError, IN_BROWSER, api } from "@/lib/api";
import { EXAMPLE } from "@/lib/example";
import type { Health, RunRequest } from "@/lib/types";

import { InputPanel } from "./InputPanel";

const CodeEditor = dynamic(() => import("./CodeEditor"), {
  ssr: false,
  loading: () => <div className="h-[440px] rounded-xl border border-line bg-deep" />,
});

const EMPTY: RunRequest = {
  name: "",
  source: "",
  inputs: [""],
  constraints: "",
  generations: IN_BROWSER ? 2 : 3,
  population: 4,
  time_limit_s: IN_BROWSER ? 3 : 5,
  memory_limit_mb: 512,
  std: "gnu++17",
  float_tolerance: null,
};
const DRAFT = "the-ball-draft";

/** Browser storage can be blocked, so every access is guarded. */
function readDraft(): RunRequest | null {
  try {
    const saved = localStorage.getItem(DRAFT);
    return saved ? { ...EMPTY, ...JSON.parse(saved) } : null;
  } catch {
    return null;
  }
}

interface Slider {
  key: "generations" | "population" | "time_limit_s" | "memory_limit_mb";
  label: string;
  help: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}
const SLIDERS: Slider[] = [
  { key: "generations", label: "Generations", help: "Each one uses an AI request", min: 1, max: IN_BROWSER ? 3 : 10, step: 1, unit: "" },
  { key: "population", label: "Variants per generation", help: "More ideas, longer run", min: 1, max: IN_BROWSER ? 4 : 8, step: 1, unit: "" },
  { key: "time_limit_s", label: "Time limit per test", help: "Inputs where the original is slower are skipped", min: 1, max: 20, step: 1, unit: " s" },
  { key: "memory_limit_mb", label: "Memory limit", help: "Variants that need more are rejected", min: 64, max: 2048, step: 64, unit: " MB" },
];

export function Playground() {
  const router = useRouter();
  const from = useSearchParams().get("from");
  const [form, setForm] = useState<RunRequest>(EMPTY);
  const [ready, setReady] = useState(false);
  const [health, setHealth] = useState<Health | "offline" | null>(null);
  const [errors, setErrors] = useState<{ source?: string; inputs?: string; form?: string }>({});
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (changes: Partial<RunRequest>) => {
    setForm((f) => ({ ...f, ...changes }));
    setErrors({});
  };

  const checkHealth = useCallback(() => {
    api.health().then(setHealth, () => setHealth("offline"));
  }, []);

  useEffect(checkHealth, [checkHealth]);

  useEffect(() => {
    let stopped = false;
    const finish = (value: RunRequest | null) => {
      if (stopped) return;
      if (value) setForm(value);
      setReady(true);
    };
    if (from) {
      api.get(from).then(
        (run) => finish(run.request),
        () => finish(readDraft()),
      );
    } else {
      finish(readDraft());
    }
    return () => {
      stopped = true;
    };
  }, [from]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(DRAFT, JSON.stringify(form));
    } catch {
      // Too big or blocked. The form still works without a draft.
    }
  }, [form, ready]);

  async function openFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 100_000) return setErrors({ source: "That file is larger than 100 KB." });
    set({ source: await file.text(), name: form.name || file.name });
  }

  async function start() {
    const found: typeof errors = {};
    if (!form.source.trim()) found.source = "Paste a C++ program, or load the example.";
    else if (IN_BROWSER && form.source.length > 30_000) {
      found.source = "This program is too long for the website. The limit is 30,000 characters.";
    }
    if (form.inputs.some((i) => !i.trim())) {
      found.inputs = "Fill in every sample input, or remove the empty ones.";
    }
    setErrors(found);
    if (found.source || found.inputs) return;
    setSending(true);
    try {
      const run = await api.create({ ...form, name: form.name.trim() || "Untitled" });
      router.push(`/runs/${run.id}`);
    } catch (error) {
      if ((error as ApiError).status === 0) setHealth("offline");
      setErrors({ form: (error as Error).message });
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-20 pt-28 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-3xl sm:text-4xl">Playground</h1>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn" onClick={() => set(EXAMPLE)}>Load the example</button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Open a file</button>
          <input
            ref={fileRef}
            type="file"
            accept=".cpp,.cc,.cxx,.txt"
            aria-label="C++ file"
            className="hidden"
            onChange={(e) => {
              openFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div className="mt-6 grid gap-4 empty:hidden">
        {health === "offline" && !IN_BROWSER && <EngineOffline onRetry={checkHealth} />}
        {health && health !== "offline" && health.problems.length > 0 && (
          <p className="panel border-sand/60 p-4">
            {IN_BROWSER
              ? `${health.problems.join(". ")}.`
              : `The engine is running, but: ${health.problems.join(". ")}. Fix it, then restart the engine.`}
          </p>
        )}
      </div>

      <div className="mt-6 grid gap-8 min-[980px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="program"
          className="min-w-0"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            openFile(e.dataTransfer.files[0]);
          }}
        >
          <h2 id="program" className="mb-3 text-lg font-semibold">Your C++ program</h2>
          <CodeEditor
            value={form.source}
            onChange={(source) => set({ source })}
            label="C++ program"
            height="clamp(320px, 62dvh, 640px)"
          />
          <p aria-live="polite" className="mt-2 text-sm text-bad">{errors.source}</p>
          <p className="mt-1 text-sm text-fog">
            It must be a single file that reads standard input and prints to standard output.
          </p>
        </section>

        <div className="grid min-w-0 content-start gap-8">
          <section aria-labelledby="inputs">
            <h2 id="inputs" className="mb-3 text-lg font-semibold">Sample inputs</h2>
            <InputPanel inputs={form.inputs} onChange={(inputs) => set({ inputs })} error={errors.inputs} />
          </section>

          <div>
            <label htmlFor="constraints" className="text-lg font-semibold">Input limits</label>
            <p id="limits-help" className="mb-3 text-sm text-fog">
              Optional, but it makes the generated tests much better.
            </p>
            <input
              id="constraints"
              className="field"
              value={form.constraints}
              maxLength={2000}
              aria-describedby="limits-help"
              placeholder="1 <= n <= 200000"
              onChange={(e) => set({ constraints: e.target.value })}
            />
          </div>

          <details className="panel group px-5">
            <summary className="flex min-h-14 items-center font-semibold">Settings</summary>
            <div className="grid gap-6 pb-6 pt-2">
              <div>
                <label htmlFor="name" className="mb-2 block">Run name</label>
                <input
                  id="name"
                  className="field"
                  maxLength={100}
                  value={form.name}
                  placeholder="Untitled"
                  onChange={(e) => set({ name: e.target.value })}
                />
              </div>
              {SLIDERS.map((s) => (
                <div key={s.key}>
                  <div className="flex justify-between gap-3">
                    <label htmlFor={s.key}>{s.label}</label>
                    <output htmlFor={s.key} className="tabular-nums">{form[s.key]}{s.unit}</output>
                  </div>
                  <input
                    id={s.key}
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={form[s.key]}
                    aria-describedby={`${s.key}-help`}
                    onChange={(e) => set({ [s.key]: Number(e.target.value) })}
                    className="h-8 w-full accent-hot"
                  />
                  <p id={`${s.key}-help`} className="text-sm text-fog">{s.help}</p>
                </div>
              ))}
              <div>
                <label htmlFor="std" className="mb-2 block">C++ standard</label>
                <select
                  id="std"
                  className="field"
                  value={form.std}
                  onChange={(e) => set({ std: e.target.value as RunRequest["std"] })}
                >
                  {["gnu++17", "c++17", "gnu++20", "c++20"].map((v) => <option key={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="tolerance" className="mb-2 block">Comparing decimal numbers</label>
                <select
                  id="tolerance"
                  className="field"
                  value={form.float_tolerance ?? ""}
                  onChange={(e) => set({ float_tolerance: Number(e.target.value) || null })}
                >
                  <option value="">Must match exactly</option>
                  <option value="0.000001">Allow a difference of 0.000001</option>
                  <option value="0.0001">Allow a difference of 0.0001</option>
                </select>
              </div>
            </div>
          </details>

          <div>
            <button
              type="button"
              className="btn btn-main min-h-14 w-full text-lg"
              aria-disabled={sending}
              onClick={() => !sending && start()}
            >
              {sending ? "Starting" : "Start evolving"}
            </button>
            <p aria-live="polite" className="mt-3 text-bad">{errors.form}</p>
            <p className="mt-3 text-sm text-fog">
              {IN_BROWSER
                ? "Free to use. Your program compiles and runs in this browser tab, and AI (Gemini or Groq) reads it to write new versions, so share only code you are happy to share. "
                : "Powered by Gemini, with Groq as backup. "}
              Other languages are coming soon.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
