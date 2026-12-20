// Benchmarks with budgets (PLAN.md section 15). Exits 1 when a budget is missed.
//
//   replay: open a 100,000-event log and build the read model   budget 500 ms
//   GET /api/v1/saved p95 over 2,000 sequential requests        budget 5 ms
//
// BENCH_SLACK=2 multiplies every budget (for slow CI machines).
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { startTestApp } from "../testkit/server.js";

const slack = Number(process.env.BENCH_SLACK ?? 1);
const results = [];
const check = (name, value, budget) => {
  const ok = value <= budget * slack;
  results.push({ name, value: Number(value.toFixed(2)), budget: budget * slack, ok });
};

// --- replay ---------------------------------------------------------------
const EVENTS = 100_000;
const USERS = 1_000;
const dir = await mkdtemp(join(tmpdir(), "jobboard-bench-"));
const lines = [];
let seq = 0;
for (let u = 0; u < USERS; u++) {
  const stream = `u${u}`;
  /** @type {Map<string, object>} */
  const saved = new Map();
  for (let k = 0; k < EVENTS / USERS; k++) {
    const jobId = `j${(k % 8) + 1}`;
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, k)).toISOString();
    seq += 1;
    let event;
    if (saved.has(jobId)) {
      event = { type: "JobUnsaved", v: 1, jobId, at, data: { previous: saved.get(jobId) } };
      saved.delete(jobId);
    } else {
      event = { type: "JobSaved", v: 2, jobId, at, data: { note: "", tags: [] } };
      saved.set(jobId, { savedAt: at, note: "", tags: [] });
    }
    lines.push(JSON.stringify({ c: seq, stream, events: [{ ...event, seq, stream, sv: k + 1 }] }));
  }
}
await writeFile(join(dir, "events.ndjson"), lines.join("\n") + "\n");

const t0 = performance.now();
const replayApp = await startTestApp({ fileStore: true, env: { DATA_DIR: dir, SNAPSHOT_EVERY: "1000000" } });
check("replay 100k events (ms)", performance.now() - t0, 500);
await replayApp.stop();
await rm(dir, { recursive: true, force: true });

// --- latency --------------------------------------------------------------
const app = await startTestApp();
const client = app.client();
await client.request("GET", "/api/v1/session");
for (const id of ["j1", "j2", "j3", "j4", "j5"]) await client.request("PUT", `/api/v1/saved/${id}`, { body: {} });
const samples = [];
for (let i = 0; i < 2_000; i++) {
  const s = performance.now();
  await client.request("GET", "/api/v1/saved");
  samples.push(performance.now() - s);
}
samples.sort((a, b) => a - b);
check("GET /api/v1/saved p95 (ms)", samples[Math.floor(samples.length * 0.95)], 5);
await app.stop();

console.table(results);
process.exit(results.every((r) => r.ok) ? 0 : 1);
