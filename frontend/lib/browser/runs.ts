/** Starts, stores and replays runs inside the browser. Same functions as the HTTP API. */

import type { EngineEvent, Health, RunDetail, RunRequest, RunSummary } from "../types";
import { Evolution } from "./evolution";

interface Saved {
  run: RunDetail;
  events: EngineEvent[];
}

interface Live extends Saved {
  engine: Evolution;
  listeners: Set<(event: EngineEvent) => void>;
}

const TERMINAL = ["finished", "failed", "cancelled"];
const live = new Map<string, Live>();
/** Used when the browser does not allow storage, for example in some private windows. */
const memory = new Map<string, Saved>();
let queue: Promise<unknown> = Promise.resolve();

// ---------- storage ----------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("the-ball", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("runs", { keyPath: "run.id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store<T>(mode: IDBTransactionMode, action: (runs: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await openDb();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = action(db.transaction("runs", mode).objectStore("runs"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}

async function save({ run, events }: Saved): Promise<void> {
  memory.set(run.id, { run, events });
  await store("readwrite", (runs) => runs.put({ run, events }));
}

async function load(id: string): Promise<Saved | undefined> {
  const active = live.get(id);
  if (active) return active;
  const saved: Saved | undefined = memory.get(id) ?? (await store("readonly", (runs) => runs.get(id)));
  if (saved && !TERMINAL.includes(saved.run.status) && !(await runsInAnotherTab(id))) {
    const error = "The page was closed or reloaded while this run was active.";
    saved.run = { ...saved.run, status: "failed", error, finished_at: Date.now() / 1000 };
    saved.events = [...saved.events, { type: "failed", data: { error } }];
    await save(saved);
  }
  return saved;
}

// ---------- one tab owns a run ----------

const lockName = (id: string) => `the-ball-${id}`;

async function runsInAnotherTab(id: string): Promise<boolean> {
  if (!navigator.locks) return false;
  const { held = [] } = await navigator.locks.query();
  return held.some((lock) => lock.name === lockName(id));
}

function hold<T>(id: string, work: () => Promise<T>): Promise<T> {
  return navigator.locks ? (navigator.locks.request(lockName(id), work) as Promise<T>) : work();
}

const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

// ---------- API ----------

function record(entry: Live, event: EngineEvent): void {
  entry.events.push(event);
  if (TERMINAL.includes(event.type)) {
    entry.run = {
      ...entry.run,
      status: event.type as RunDetail["status"],
      finished_at: Date.now() / 1000,
      error: event.data.error ?? null,
      speedup: event.data.report?.speedup ?? null,
    };
    live.delete(entry.run.id);
    if (!live.size) window.removeEventListener("beforeunload", warnBeforeLeaving);
    void save(entry);
  }
  for (const listener of entry.listeners) listener(event);
}

export const browserApi = {
  health: async (): Promise<Health> => {
    if (typeof WebAssembly !== "object" || typeof Worker !== "function") {
      return { ok: false, sandbox: "browser", problems: ["This browser is too old. Please use a current version of Chrome, Edge or Firefox"] };
    }
    const response = await fetch("/api/ai", { cache: "no-store" });
    if (!response.ok) throw new Error("The site could not be reached");
    return response.json();
  },

  list: async (): Promise<RunSummary[]> => {
    const saved = (await store("readonly", (runs) => runs.getAll())) as Saved[] | undefined;
    const all = new Map((saved ?? [...memory.values()]).map((s) => [s.run.id, s]));
    for (const id of all.keys()) {
      const current = await load(id); // also closes runs that were interrupted
      if (current) all.set(id, current);
    }
    for (const [id, entry] of live) all.set(id, entry);
    return [...all.values()].map((s) => s.run).sort((a, b) => b.created_at - a.created_at);
  },

  get: async (id: string): Promise<RunDetail | undefined> => (await load(id))?.run,

  create: async (request: RunRequest): Promise<RunDetail> => {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    const run: RunDetail = {
      id, name: request.name, status: "queued", created_at: Date.now() / 1000,
      finished_at: null, error: null, speedup: null, request,
    };
    const entry: Live = {
      run,
      events: [],
      listeners: new Set(),
      engine: new Evolution(
        request,
        (event) => record(entry, event),
        (message) => entry.listeners.forEach((notify) => notify({ type: "status", data: { message } })),
      ),
    };
    live.set(id, entry);
    window.addEventListener("beforeunload", warnBeforeLeaving);
    // Two runs at once would disturb each other's timing, so they wait in line.
    const before = queue;
    queue = hold(id, async () => {
      await save(entry);
      await before;
      if (!live.has(id)) return; // cancelled while waiting
      entry.run = { ...entry.run, status: "running" };
      await entry.engine.run();
    }).catch((error) => {
      if (live.has(id)) record(entry, { type: "failed", data: { error: String(error) } });
    });
    return run;
  },

  cancel: async (id: string): Promise<void> => {
    const entry = live.get(id);
    if (!entry) throw new Error("This run is already over, or it runs in another tab");
    entry.engine.cancel();
    if (entry.run.status === "queued") record(entry, { type: "cancelled", data: {} });
  },

  remove: async (id: string): Promise<void> => {
    memory.delete(id);
    await store("readwrite", (runs) => runs.delete(id));
  },
};

/** Sends all past events, then new ones. Returns a function that stops it. */
export function subscribe(id: string, listener: (event: EngineEvent) => void): () => void {
  let stopped = false;
  const entry = live.get(id);
  if (entry) {
    entry.events.forEach(listener);
    entry.listeners.add(listener);
    return () => entry.listeners.delete(listener);
  }
  void load(id).then((saved) => {
    if (stopped || !saved) return;
    saved.events.forEach(listener);
    if (!TERMINAL.includes(saved.run.status)) {
      listener({ type: "status", data: { message: "This run is active in another tab" } });
    }
  });
  return () => {
    stopped = true;
  };
}
