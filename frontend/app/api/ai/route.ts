import { type AiRequest, SYSTEM, buildPrompt } from "@/lib/ai/prompts";

/** Asks the AI for the browser engine. The keys stay here, on the server. */

export const maxDuration = 180;
export const dynamic = "force-dynamic";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
const GROQ = "https://api.groq.com/openai/v1/chat/completions";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";
const DEADLINE_MS = 165_000;

/** Google's terms do not allow its free plan for users in these countries. */
const NO_FREE_PLAN = new Set(
  ("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " +
    "IS LI NO CH GB").split(" "),
);

// Per server instance, so this is a soft limit. The provider's free quota is the hard one.
const HOUR = 3_600_000;
const MAX_PER_HOUR = 40;
const recent = new Map<string, number[]>();

function tooMany(ip: string): boolean {
  const now = Date.now();
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < HOUR);
  times.push(now);
  recent.set(ip, times);
  return times.length > MAX_PER_HOUR;
}

const env = (name: string) => process.env[name]?.trim() ?? "";
const fail = (status: number, error: string, retry = false) =>
  Response.json({ error, retry }, { status });

function blockedRegion(request: Request): boolean {
  return NO_FREE_PLAN.has(request.headers.get("x-vercel-ip-country") ?? "");
}

export function GET(request: Request) {
  const problems: string[] = [];
  if (!env("GEMINI_API_KEY") && !env("GROQ_API_KEY")) {
    problems.push("The free AI is not set up on this site yet");
  } else if (blockedRegion(request)) {
    problems.push("The free AI is not available in your country. You can run The Ball on your own computer instead");
  }
  return Response.json({ ok: !problems.length, sandbox: "browser", problems });
}

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return fail(403, "Not allowed");
  if (blockedRegion(request)) return fail(451, "The free AI is not available in your country.");
  const ip = request.headers.get("x-real-ip") ?? "unknown";
  if (tooMany(ip)) return fail(429, "You have used the free AI a lot this hour. Please come back later.");

  const text = await request.text();
  if (text.length > 200_000) return fail(413, "The program is too long.");
  const body = parse(text);
  if (!body) return fail(400, "Invalid request");

  const problems: string[] = [];
  const deadline = Date.now() + DEADLINE_MS;
  const prompt = buildPrompt(body);
  for (const provider of providers()) {
    const left = deadline - Date.now();
    if (left < 10_000) break;
    try {
      const answer = await provider.ask(prompt, AbortSignal.timeout(left));
      if (answer.trim()) return Response.json({ text: answer, provider: provider.name });
      problems.push(`${provider.name}: empty answer`);
    } catch (error) {
      problems.push(`${provider.name}: ${(error as Error).message}`);
    }
  }
  if (!problems.length) return fail(503, "The free AI is not set up on this site yet.");
  console.error("AI request failed:", problems.join(" | "));
  return fail(503, "The free AI is busy, or today's free limit is used up. Please try again later.", true);
}

/** Checks everything, because anyone can send a request here. */
function parse(text: string): AiRequest | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const list = (value: unknown, max: number): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter((v) => v && typeof v === "object").slice(0, max) : [];
  if (!raw || (raw.task !== "generator" && raw.task !== "variants")) return null;
  const source = str(raw.source, 30_001);
  if (!source.trim() || source.length > 30_000) return null;
  return {
    task: raw.task,
    source,
    samples: Array.isArray(raw.samples) ? raw.samples.slice(0, 3).map((s) => str(s, 700)) : [],
    constraints: str(raw.constraints, 2000),
    problem: str(raw.problem, 1500),
    count: Math.min(4, Math.max(1, Math.round(num(raw.count)) || 1)),
    parents: list(raw.parents, 2).map((p) => ({
      id: str(p.id, 20),
      idea: str(p.idea, 300),
      code: str(p.code, 30_000),
      time_ms: num(p.time_ms),
      memory_kb: num(p.memory_kb),
    })),
    rejected: list(raw.rejected, 6).map((r) => ({ idea: str(r.idea, 300), error: str(r.error, 300) })),
  };
}

interface Provider {
  name: string;
  ask: (prompt: string, signal: AbortSignal) => Promise<string>;
}

function providers(): Provider[] {
  const found: Provider[] = [];
  const gemini = env("GEMINI_API_KEY");
  if (gemini) {
    // Each model has its own free limit, so the second one often still works.
    for (const model of new Set([env("GEMINI_MODEL") || "gemini-3.5-flash", FALLBACK_MODEL])) {
      found.push({ name: model, ask: (prompt, signal) => askGemini(gemini, model, prompt, signal) });
    }
  }
  const groq = env("GROQ_API_KEY");
  if (groq) {
    const model = env("GROQ_MODEL") || "openai/gpt-oss-120b";
    found.push({ name: model, ask: (prompt, signal) => askGroq(groq, model, prompt, signal) });
  }
  return found;
}

async function post(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response.json();
}

async function askGemini(key: string, model: string, prompt: string, signal: AbortSignal) {
  const data = await post(
    `${GEMINI}/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": key },
    {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 32768 },
    },
    signal,
  );
  const parts: { text?: string; thought?: boolean }[] = data.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
}

async function askGroq(key: string, model: string, prompt: string, signal: AbortSignal) {
  const data = await post(
    GROQ,
    { Authorization: `Bearer ${key}` },
    {
      model,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
      max_completion_tokens: 6000,
      ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
    },
    signal,
  );
  return (data.choices?.[0]?.message?.content as string) ?? "";
}
