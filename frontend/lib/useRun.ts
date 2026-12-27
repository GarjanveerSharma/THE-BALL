"use client";

import { useEffect, useReducer, useState } from "react";

import { API_URL, ApiError, IN_BROWSER, api } from "./api";
import { subscribe } from "./browser/runs";
import type { EngineEvent, Report, RunDetail, RunStatus, Score, Variant } from "./types";

export interface RunState {
  status: RunStatus;
  message: string;
  generation: number;
  generations: number;
  variants: Variant[];
  bestId: string;
  baseline: Score | null;
  tests: { total: number; samples: number; generated: number } | null;
  warnings: string[];
  report: Report | null;
  error: string;
}

const START: RunState = {
  status: "queued",
  message: "Waiting for the engine",
  generation: 0,
  generations: 0,
  variants: [],
  bestId: "g0",
  baseline: null,
  tests: null,
  warnings: [],
  report: null,
  error: "",
};

const TYPES = [
  "status", "warning", "baseline", "tests_ready", "generation_started", "variant",
  "new_best", "generation_finished", "llm_wait", "finished", "failed", "cancelled",
];
const TERMINAL = ["finished", "failed", "cancelled"];

/** Pauses between events when a recorded run is played, in milliseconds. */
const REPLAY_PACE: Record<string, number> = { status: 900, variant: 220, new_best: 1200 };

/** Rebuilds the whole run from its events, so a page refresh loses nothing. */
export function reduce(state: RunState, { type, data }: EngineEvent): RunState {
  const next: RunState = state.status === "queued" ? { ...state, status: "running" } : { ...state };
  switch (type) {
    case "status":
      next.message = data.message;
      break;
    case "warning":
      next.warnings = [...state.warnings, data.message];
      break;
    case "baseline":
      next.baseline = data.score;
      break;
    case "tests_ready":
      next.tests = data;
      break;
    case "generation_started":
      next.generation = data.number;
      next.generations = data.total;
      break;
    case "llm_wait":
      next.message = `The AI is busy right now. Trying again in ${Math.ceil(data.seconds)} seconds`;
      break;
    case "new_best":
      next.bestId = data.id;
      break;
    case "variant": {
      const variant: Variant = data.variant;
      const known = state.variants.some((v) => v.id === variant.id);
      next.variants = known
        ? state.variants.map((v) => (v.id === variant.id ? variant : v))
        : [...state.variants, variant];
      break;
    }
    case "finished":
      next.status = "finished";
      next.report = data.report;
      next.bestId = data.report.best_id;
      break;
    case "failed":
      next.status = "failed";
      next.error = data.error;
      break;
    case "cancelled":
      next.status = "cancelled";
      break;
  }
  return next;
}

export type Connection = "loading" | "open" | "reconnecting" | "missing" | "offline" | "closed";

export function useRun(id: string) {
  const [state, dispatch] = useReducer(reduce, START);
  const [run, setRun] = useState<RunDetail | null>(null);
  const [connection, setConnection] = useState<Connection>("loading");

  useEffect(() => {
    let stopped = false;
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    function follow() {
      if (IN_BROWSER) {
        setConnection("open");
        unsubscribe = subscribe(id, dispatch);
        return;
      }
      source = new EventSource(`${API_URL}/api/runs/${encodeURIComponent(id)}/events`);
      source.onopen = () => setConnection("open");
      source.onerror = () =>
        setConnection(source?.readyState === EventSource.CLOSED ? "offline" : "reconnecting");
      for (const type of TYPES) {
        source.addEventListener(type, (event) => {
          dispatch({ type, data: JSON.parse((event as MessageEvent).data) });
          if (TERMINAL.includes(type)) {
            source?.close();
            setConnection("closed");
          }
        });
      }
    }

    /** Plays a recorded run at a steady pace. */
    async function replay() {
      const response = await fetch("/demo/run.json").catch(() => null);
      if (stopped) return;
      if (!response?.ok) return setConnection("missing");
      const demo: { run: RunDetail; events: EngineEvent[] } = await response.json();
      if (stopped) return;
      setRun(demo.run);
      setConnection("open");
      let index = 0;
      const play = () => {
        const event = demo.events[index++];
        if (!event) return setConnection("closed");
        dispatch(event);
        timer = setTimeout(play, REPLAY_PACE[event.type] ?? 400);
      };
      play();
    }

    if (id === "demo") {
      replay();
    } else {
      api.get(id).then(
        (detail) => {
          if (stopped) return;
          setRun(detail);
          follow();
        },
        (error: ApiError) => {
          if (!stopped) setConnection(error.status === 404 ? "missing" : "offline");
        },
      );
    }
    return () => {
      stopped = true;
      source?.close();
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [id]);

  return { state, run, connection };
}
