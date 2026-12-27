import { browserApi } from "./browser/runs";
import type { Health, RunDetail, RunRequest, RunSummary } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

/** True on the public site: runs happen in the visitor's browser, without the Python engine. */
export const IN_BROWSER = process.env.NEXT_PUBLIC_ENGINE === "browser";

export class ApiError extends Error {
  /** status 0 means the engine could not be reached at all. */
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API_URL + path, { cache: "no-store", ...init });
  } catch {
    throw new ApiError(0, `The engine is not running at ${API_URL}`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, describe(body?.detail) || `Error ${response.status}`);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

/** FastAPI sends a string, or a list of field problems. */
function describe(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return "";
  return detail.map((d) => `${d.loc?.slice(1).join(" ")}: ${d.msg}`).join(". ");
}

const httpApi = {
  health: () => call<Health>("/api/health"),
  list: () => call<RunSummary[]>("/api/runs"),
  get: (id: string) => call<RunDetail>(`/api/runs/${encodeURIComponent(id)}`),
  create: (body: RunRequest) =>
    call<RunDetail>("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  cancel: (id: string) => call<unknown>(`/api/runs/${id}/cancel`, { method: "POST" }),
  remove: (id: string) => call<void>(`/api/runs/${id}`, { method: "DELETE" }),
};

export const api: typeof httpApi = IN_BROWSER
  ? {
      ...browserApi,
      get: async (id) => {
        const run = await browserApi.get(id);
        if (!run) throw new ApiError(404, "Run not found");
        return run;
      },
    }
  : httpApi;
