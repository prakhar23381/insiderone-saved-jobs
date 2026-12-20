// A small load generator: N keep-alive connections hammer one URL for a fixed time,
// then print requests per second and p50/p95/p99 latency.
//
//   node bench/load.js                                  start an in-process app and load it
//   node bench/load.js http://localhost:3000/healthz   load a running server
//   LOAD_SECONDS=10 LOAD_CONNECTIONS=64 node bench/load.js
import http from "node:http";
import { performance } from "node:perf_hooks";
import { startTestApp } from "../testkit/server.js";

const seconds = Number(process.env.LOAD_SECONDS ?? 5);
const connections = Number(process.env.LOAD_CONNECTIONS ?? 32);
let target = process.argv[2];
let app;
if (!target) {
  app = await startTestApp();
  target = `${app.base}/api/v1/jobs?q=intern`;
}

const agent = new http.Agent({ keepAlive: true, maxSockets: connections });
const latencies = [];
const statuses = new Map();
const deadline = performance.now() + seconds * 1000;

const once = () =>
  new Promise((resolve) => {
    const start = performance.now();
    http
      .get(target, { agent }, (res) => {
        res.resume();
        res.on("end", () => {
          latencies.push(performance.now() - start);
          statuses.set(res.statusCode, (statuses.get(res.statusCode) ?? 0) + 1);
          resolve();
        });
      })
      .on("error", () => {
        statuses.set("error", (statuses.get("error") ?? 0) + 1);
        resolve();
      });
  });

const worker = async () => {
  while (performance.now() < deadline) await once();
};
await Promise.all(Array.from({ length: connections }, worker));
agent.destroy();
if (app) await app.stop();

latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))]?.toFixed(2);
console.log(`target       ${target}`);
console.log(`requests     ${latencies.length} in ${seconds}s, ${connections} connections`);
console.log(`throughput   ${Math.round(latencies.length / seconds)} req/s`);
console.log(`latency ms   p50 ${pct(0.5)}  p95 ${pct(0.95)}  p99 ${pct(0.99)}`);
console.log(`statuses     ${JSON.stringify(Object.fromEntries(statuses))}`);
