// Saves one finished, real run as the demo on the landing page.
// Usage: npm run record-demo            (newest run that got faster)
//        npm run record-demo -- RUN_ID
import { mkdir, writeFile } from "node:fs/promises";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function get(path) {
  const response = await fetch(API + path).catch(() => {
    throw new Error(`The engine is not running at ${API}`);
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

try {
  let id = process.argv[2];
  if (!id) {
    const runs = await (await get("/api/runs")).json();
    id = runs.find((r) => r.status === "finished" && r.speedup > 1.03)?.id;
    if (!id) throw new Error("No finished run with a speedup yet. Start one in the playground.");
  }
  const run = await (await get(`/api/runs/${id}`)).json();
  if (run.status !== "finished") throw new Error(`Run ${id} is ${run.status}, not finished`);
  const text = await (await get(`/api/runs/${id}/events`)).text();
  const events = text
    .split("\n\n")
    .filter((block) => block.includes("data: "))
    .map((block) => {
      const field = (name) => block.split("\n").find((l) => l.startsWith(`${name}: `)).slice(name.length + 2);
      return { type: field("event"), data: JSON.parse(field("data")) };
    });
  delete run.variants;
  delete run.report;
  const folder = new URL("../public/demo/", import.meta.url);
  await mkdir(folder, { recursive: true });
  await writeFile(new URL("run.json", folder), JSON.stringify({ run, events }));
  console.log(`Saved "${run.name}" (${run.speedup}x) to public/demo/run.json`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
