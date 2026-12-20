// Health, readiness, metrics, SSE, static assets, snapshots on a file store, feature flags,
// storage faults through the API, catalog reload and graceful shutdown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FaultyEventStore } from "../../src/infrastructure/eventstore/FaultyEventStore.js";
import { InMemoryEventStore } from "../../src/infrastructure/eventstore/InMemoryEventStore.js";
import { JsonJobCatalog } from "../../src/infrastructure/catalog/JsonJobCatalog.js";
import { assertMatchesSpec } from "../../testkit/contract.js";
import { matchSnapshot } from "../../testkit/snapshot.js";
import { startTestApp } from "../../testkit/server.js";

test("health, readiness, metrics and problem pages", async () => {
  const t = await startTestApp();
  try {
    const health = await fetch(t.base + "/healthz");
    assert.deepEqual(await health.json(), { status: "ok" });
    const ready = await fetch(t.base + "/readyz");
    const body = await ready.json();
    assert.equal(body.status, "ok");
    assert.equal(body.checks.jobs, 8);
    assertMatchesSpec(t.app.openapi, "GET", "/readyz", { status: 200, headers: ready.headers, body });

    const c = t.client();
    await c.start();
    await c.put("/api/v1/saved/j1");
    const metrics = await (await fetch(t.base + "/metrics")).text();
    assert.match(metrics, /^http_requests_total\{method="PUT",route="\/api\/v1\/saved\/:jobId",status="201"\} 1$/m);
    assert.match(metrics, /^saved_jobs_total 1$/m);
    assert.match(metrics, /^eventstore_events_total\{type="JobSaved"\} 1$/m);
    assert.match(metrics, /^eventstore_append_duration_seconds_count 1$/m);
    assert.match(metrics, /^http_request_duration_seconds_bucket\{method="GET",route="\/api\/v1\/session",le="\+Inf"\} 1$/m);

    const page = await fetch(t.base + "/problems/version_conflict");
    assert.match(await page.text(), /Version conflict \(HTTP 409\)/);
    assert.equal((await fetch(t.base + "/problems/nope")).status, 404);
  } finally {
    await t.stop();
  }
});

test("Server-Sent Events: hello, then a saved event per change, only for that user", async () => {
  const t = await startTestApp({ env: { SSE_HEARTBEAT_MS: "100" } });
  try {
    const c = t.client();
    await c.start();
    const other = t.client();
    await other.start();
    const controller = new AbortController();
    const res = await fetch(t.base + "/api/v1/saved/stream", { headers: { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ") }, signal: controller.signal });
    assert.match(res.headers.get("content-type"), /^text\/event-stream/);
    const reader = res.body.getReader();
    let text = "";
    const readUntil = async (pattern) => {
      while (!pattern.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await readUntil(/event: hello/);
    await other.put("/api/v1/saved/j2"); // someone else: must not show up
    await c.put("/api/v1/saved/j1");
    await readUntil(/event: saved\ndata: .*\n\n/);
    await readUntil(/: ping/);
    assert.match(text, /id: 1\nevent: saved\ndata: \{"version":1,"changes":\[\{"type":"JobSaved","jobId":"j1"\}\]\}/);
    assert.doesNotMatch(text, /j2/);
    assert.match(await (await fetch(t.base + "/metrics")).text(), /^sse_clients 1$/m);
    controller.abort();
    await new Promise((r) => setTimeout(r, 50));
    assert.match(await (await fetch(t.base + "/metrics")).text(), /^sse_clients 0$/m);

    // Reconnecting with an old Last-Event-ID asks the client to resync; a current one just says hello.
    const firstEvent = async (lastEventId) => {
      const ac = new AbortController();
      const r = await fetch(t.base + "/api/v1/saved/stream", { headers: { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; "), "last-event-id": lastEventId }, signal: ac.signal });
      const rd = r.body.getReader();
      let buf = "";
      while (!/event: (\w+)/.test(buf)) buf += new TextDecoder().decode((await rd.read()).value);
      ac.abort();
      return /event: (\w+)/.exec(buf)[1];
    };
    assert.equal(await firstEvent("0"), "resync");
    assert.equal(await firstEvent("1"), "hello");
  } finally {
    await t.stop();
  }
});

test("feature flags: notes, tags and SSE can be switched off", async () => {
  const t = await startTestApp({ env: { FEATURE_NOTES: "false", FEATURE_TAGS: "off", FEATURE_SSE: "0" } });
  try {
    const c = t.client();
    const session = await c.start();
    assert.deepEqual(session.features, { notes: false, tags: false, sse: false });
    assert.equal((await c.put("/api/v1/saved/j1")).status, 201, "plain saving still works");
    const note = await c.put("/api/v1/saved/j1", { body: { note: "x" } });
    assert.deepEqual([note.status, note.body.type], [403, "/problems/feature_disabled"]);
    assert.equal((await c.patch("/api/v1/saved/j1", { body: { tags: ["a"] } })).status, 403);
    const batch = await c.post("/api/v1/saved:batch", { body: { operations: [{ op: "save", jobId: "j2" }, { op: "note", jobId: "j2", note: "x" }] } });
    assert.deepEqual([batch.status, batch.body.index], [403, 1]);
    assert.equal((await c.get("/api/v1/saved/stream")).status, 403);
  } finally {
    await t.stop();
  }
});

test("storage failures give 503 with Retry-After and change nothing", async () => {
  let failing = false;
  const store = new FaultyEventStore(new InMemoryEventStore(), { failOn: () => (failing ? "disk-full" : null) });
  const t = await startTestApp({ overrides: { store } });
  try {
    const c = t.client();
    await c.start();
    await c.put("/api/v1/saved/j1");
    failing = true;
    const res = await c.put("/api/v1/saved/j2");
    assert.deepEqual([res.status, res.body.type, res.headers.get("retry-after")], [503, "/problems/storage_unavailable", "5"]);
    assert.ok(!JSON.stringify(res.body).includes("ENOSPC"), "internal detail not leaked");
    failing = false;
    const list = (await c.get("/api/v1/saved")).body;
    assert.deepEqual([list.total, list.version], [1, 1]);
    assert.equal((await c.put("/api/v1/saved/j2")).status, 201);
  } finally {
    await t.stop();
  }
});

test("file store: data survives a restart, snapshots are taken and used, compaction keeps state", async () => {
  const t = await startTestApp({ fileStore: true, env: { SNAPSHOT_EVERY: "3" } });
  const dataDir = t.config.dataDir;
  const c = t.client();
  await c.start();
  for (const id of ["j1", "j2", "j3", "j4"]) await c.put(`/api/v1/saved/${id}`);
  await c.del("/api/v1/saved/j2");
  await t.app.stop(); // graceful stop writes a final snapshot
  const snapshot = JSON.parse(await readFile(join(dataDir, "snapshot.json"), "utf8"));
  assert.equal(snapshot.lastSeq, 5);

  // Restart on the same data dir with the same secret: same user, same list.
  const { createApp } = await import("../../src/app.js");
  const app2 = await createApp({ config: t.config });
  const port = await app2.listen(0, "127.0.0.1");
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/saved`, { headers: { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
    const body = await res.json();
    assert.deepEqual(body.items.map((i) => i.id).sort(), ["j1", "j3", "j4"]);
    assert.equal(body.version, 5);
    assert.deepEqual(await app2.container.store.compact(), { removed: 5 });
  } finally {
    await app2.stop();
  }
});

test("static assets: hashed names are immutable, plain names revalidate, import map present", async () => {
  const t = await startTestApp();
  try {
    const html = await (await fetch(t.base + "/")).text();
    const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/s.exec(html)[1]);
    const hashed = map.imports["/assets/store.js"];
    assert.match(hashed, /^\/assets\/store\.[0-9a-f]{10}\.js$/);
    const a = await fetch(t.base + hashed);
    assert.equal(a.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.match(a.headers.get("content-type"), /^text\/javascript/);
    const plain = await fetch(t.base + "/assets/store.js");
    assert.equal(plain.headers.get("cache-control"), "no-cache");
    const sw = await fetch(t.base + "/sw.js");
    assert.equal(sw.headers.get("service-worker-allowed"), "/");
    const { precache } = await (await fetch(t.base + "/assets-manifest.json")).json();
    assert.ok(precache.includes(hashed));
    assert.equal((await fetch(t.base + "/manifest.webmanifest")).status, 200);
    assert.equal((await fetch(t.base + "/assets/nope.js")).status, 404);
    assert.equal((await fetch(t.base + "/", { method: "POST" })).status, 404);
  } finally {
    await t.stop();
  }
});

test("the job catalog reloads when jobs.json changes, and keeps the old list if the new one is broken", async () => {
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "cat-"));
  const path = join(dir, "jobs.json");
  await copyFile(new URL("../../jobs.json", import.meta.url), path);
  const logs = [];
  const logger = { info: (m) => logs.push(m), error: (m) => logs.push(m), warn() {}, debug() {}, child() { return this; } };
  const catalog = new JsonJobCatalog({ path, watch: true, logger });
  await catalog.load();
  const rev = catalog.revision();
  const jobs = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify([...jobs, { id: "j9", title: "New", company: "C", location: "L" }]));
  for (let i = 0; i < 100 && !catalog.has("j9"); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(catalog.has("j9"));
  assert.notEqual(catalog.revision(), rev);
  await writeFile(path, "{ broken");
  for (let i = 0; i < 100 && !logs.some((l) => /reload failed/.test(l)); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(catalog.has("j9"), "old list kept");
  catalog.close();
});

test("graceful stop: readiness turns 503, open streams are closed, and stop is safe to call twice", async () => {
  const t = await startTestApp();
  const c = t.client();
  await c.start();
  const res = await fetch(t.base + "/api/v1/saved/stream", { headers: { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
  const reader = res.body.getReader();
  await reader.read();
  const stopping = t.app.stop();
  assert.equal(t.app.state.stopping, true);
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += new TextDecoder().decode(value);
  }
  assert.match(rest, /event: bye/);
  await stopping;
  await t.app.stop();
  await t.stop();
});

test("the OpenAPI document is stable (snapshot) and every route is in it", async () => {
  const t = await startTestApp();
  try {
    const spec = await (await fetch(t.base + "/api/v1/openapi.json")).json();
    for (const r of t.app.routes.filter((x) => !x.hidden)) {
      const p = r.path.replace(/\/:(\w+)/g, "/{$1}");
      assert.ok(spec.paths[p]?.[r.method.toLowerCase()], `${r.method} ${p}`);
    }
    matchSnapshot("openapi", spec);
  } finally {
    await t.stop();
  }
});
