// The saved-jobs API end to end. Every response is also checked against openapi.json.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { assertMatchesSpec } from "../../testkit/contract.js";
import { matchSnapshot } from "../../testkit/snapshot.js";
import { startTestApp } from "../../testkit/server.js";

let t;
before(async () => (t = await startTestApp()));
after(() => t.stop());

/** Call and check against the spec in one go. */
async function call(client, method, path, template, opts) {
  const res = await client.request(method, path, opts);
  assertMatchesSpec(t.app.openapi, method, template, res);
  return res;
}
const ITEM = "/api/v1/saved/{jobId}";
const LIST = "/api/v1/saved";

test("a new session gets cookies and a CSRF token", async () => {
  const c = t.client();
  const r = await call(c, "GET", "/api/v1/session", "/api/v1/session");
  assert.equal(r.status, 200);
  assert.ok(c.jar.has("sid") && c.jar.has("csrf"));
  assert.equal(r.body.csrfToken, decodeURIComponent(c.jar.get("csrf")));
  assert.equal(r.headers.get("cache-control"), "no-store");
  const cookies = r.headers.getSetCookie().join("\n");
  assert.match(cookies, /sid=.*HttpOnly.*SameSite=Lax/);
  assert.match(cookies, /csrf=.*SameSite=Strict/);
});

test("save, list, get, remove, with versions and Location", async () => {
  const c = t.client();
  await c.start();
  assert.deepEqual((await call(c, "GET", LIST, LIST)).body, { items: [], total: 0, nextCursor: null, version: 0 });

  const put = await call(c, "PUT", "/api/v1/saved/j2", ITEM);
  assert.equal(put.status, 201);
  assert.deepEqual(put.body, { id: "j2", saved: true, version: 1 });
  assert.equal(put.headers.get("location"), "/api/v1/saved/j2");
  assert.equal(put.headers.get("saved-version"), "1");
  assert.equal(put.headers.get("etag"), '"v1"');

  const again = await call(c, "PUT", "/api/v1/saved/j2", ITEM);
  assert.deepEqual([again.status, again.body.version], [200, 1], "repeat is a no-op");

  const one = await call(c, "GET", "/api/v1/saved/j2", ITEM);
  assert.equal(one.body.item.company, "Kite Learning");
  assert.equal(one.body.item.savedAt, "2026-03-01T10:00:00.000Z");

  const del = await call(c, "DELETE", "/api/v1/saved/j2", ITEM);
  assert.equal(del.status, 204);
  assert.ok(del.headers.get("undo-token"));
  const delAgain = await call(c, "DELETE", "/api/v1/saved/j2", ITEM);
  assert.equal(delAgain.status, 204);
  assert.equal(delAgain.headers.get("undo-token"), null, "nothing to undo");
  assert.equal((await call(c, "GET", "/api/v1/saved/j2", ITEM)).status, 404);
});

test("users are isolated from each other", async () => {
  const a = t.client();
  const b = t.client();
  await a.start();
  await b.start();
  await a.put("/api/v1/saved/j1");
  assert.equal((await b.get(LIST)).body.total, 0);
  assert.equal((await a.get(LIST)).body.total, 1);
});

test("notes and tags: on save, by PATCH (merge patch), normalised, validated", async () => {
  const c = t.client();
  await c.start();
  await call(c, "PUT", "/api/v1/saved/j3", ITEM, { body: { note: "first", tags: ["Remote", "remote", " Writing "] } });
  let item = (await c.get("/api/v1/saved/j3")).body.item;
  assert.deepEqual([item.note, item.tags], ["first", ["remote", "writing"]]);

  const patched = await call(c, "PATCH", "/api/v1/saved/j3", ITEM, { body: { note: "second" } });
  assert.equal(patched.body.item.note, "second");
  assert.deepEqual(patched.body.item.tags, ["remote", "writing"], "untouched field kept");
  const both = await call(c, "PATCH", "/api/v1/saved/j3", ITEM, { body: { note: "third", tags: [] } });
  assert.deepEqual([both.body.item.note, both.body.item.tags], ["third", []]);
  const tagsOnly = await call(c, "PATCH", "/api/v1/saved/j3", ITEM, { body: { tags: ["a"] } });
  assert.deepEqual(tagsOnly.body.item.tags, ["a"]);

  const bad = await call(c, "PATCH", "/api/v1/saved/j3", ITEM, { body: { note: "x".repeat(501), extra: 1 } });
  assert.equal(bad.status, 422);
  assert.deepEqual(bad.body.errors.map((e) => e.path).sort(), ["body/extra", "body/note"]);
  assert.equal((await call(c, "PATCH", "/api/v1/saved/j3", ITEM, { body: {} })).status, 422);
  assert.equal((await call(c, "PATCH", "/api/v1/saved/j5", ITEM, { body: { note: "n" } })).status, 404, "not saved");
  item = (await c.get("/api/v1/saved/j3")).body.item;
  assert.equal(item.note, "third", "failed patches change nothing");
});

test("If-Match: matching version applies, stale version gets 412, bad format 412, * always applies", async () => {
  const c = t.client();
  await c.start();
  await c.put("/api/v1/saved/j1"); // v1
  const ok = await call(c, "PUT", "/api/v1/saved/j2", ITEM, { headers: { "if-match": '"v1"' } });
  assert.equal(ok.status, 201);
  const stale = await call(c, "DELETE", "/api/v1/saved/j1", ITEM, { headers: { "if-match": '"v1"' } });
  assert.equal(stale.status, 412);
  assert.deepEqual([stale.body.expected, stale.body.actual], [1, 2]);
  assert.equal((await c.del("/api/v1/saved/j1", { headers: { "if-match": "garbage" } })).status, 412);
  assert.equal((await c.del("/api/v1/saved/j1", { headers: { "if-match": "*" } })).status, 204);
  assert.equal((await c.get(LIST)).body.total, 1);
});

test("list: sort, tag and text filters, cursor paging with Link, bad cursor", async () => {
  const c = t.client();
  await c.start();
  for (const id of ["j1", "j2", "j3", "j4", "j5", "j6"]) {
    t.clock.advance(1000);
    await c.put(`/api/v1/saved/${id}`, { body: id === "j6" || id === "j1" ? { tags: ["remote"] } : undefined });
  }
  const newest = await call(c, "GET", `${LIST}?limit=4`, LIST);
  assert.deepEqual(newest.body.items.map((i) => i.id), ["j6", "j5", "j4", "j3"]);
  assert.equal(newest.body.total, 6);
  assert.ok(newest.body.nextCursor);
  assert.match(newest.headers.get("link"), /^<\/api\/v1\/saved\?limit=4&cursor=[\w-]+>; rel="next"$/);
  const page2 = await call(c, "GET", `${LIST}?limit=4&cursor=${newest.body.nextCursor}`, LIST);
  assert.deepEqual(page2.body.items.map((i) => i.id), ["j2", "j1"]);
  assert.equal(page2.body.nextCursor, null);
  assert.equal(page2.headers.get("link"), null);

  assert.deepEqual((await c.get(`${LIST}?sort=oldest&limit=2`)).body.items.map((i) => i.id), ["j1", "j2"]);
  assert.deepEqual((await c.get(`${LIST}?sort=stipend`)).body.items.map((i) => i.stipend), [20000, 15000, 15000, 12000, 10000, 8000]);
  assert.deepEqual((await c.get(`${LIST}?tag=remote`)).body.items.map((i) => i.id), ["j6", "j1"]);
  assert.deepEqual((await c.get(`${LIST}?q=pune`)).body.items.map((i) => i.id), ["j2"]);

  const reused = await call(c, "GET", `${LIST}?sort=oldest&cursor=${newest.body.nextCursor}`, LIST);
  assert.equal(reused.status, 422, "a cursor only works for the query that made it");
  assert.equal((await c.get(`${LIST}?cursor=%%%`)).status, 422);
  const badQuery = await call(c, "GET", `${LIST}?limit=0&sort=random&colour=blue`, LIST);
  assert.equal(badQuery.status, 422);
  assert.deepEqual(badQuery.body.errors.map((e) => e.path).sort(), ["query/colour", "query/limit", "query/sort"]);
});

test("CSV export by content negotiation, and 406 for formats we cannot make", async () => {
  const c = t.client();
  await c.start();
  await c.put("/api/v1/saved/j4", { body: { note: "=1+1" } });
  const csv = await c.get(LIST, { headers: { accept: "text/csv" } });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /^text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /saved-jobs\.csv/);
  assert.match(csv.headers.get("vary"), /Accept/);
  assert.equal(csv.text.split("\r\n")[1], "j4,Finance Intern,Kosha Fintech,Mumbai,10000,2026-03-01T10:00:06.000Z,'=1+1,");
  const no = await call(c, "GET", LIST, LIST, { headers: { accept: "image/png" } });
  assert.equal(no.status, 406);
});

test("batch: all or nothing, names the failing operation, idempotency keys", async () => {
  const c = t.client();
  await c.start();
  const ops = [{ op: "save", jobId: "j1", tags: ["a"] }, { op: "save", jobId: "j2" }, { op: "note", jobId: "j1", note: "hi" }];
  const ok = await call(c, "POST", "/api/v1/saved:batch", "/api/v1/saved:batch", { body: { operations: ops }, headers: { "idempotency-key": "batch-key-1" } });
  assert.deepEqual(ok.body, { applied: 3, events: 3, version: 3 });

  const replay = await c.post("/api/v1/saved:batch", { body: { operations: ops }, headers: { "idempotency-key": "batch-key-1" } });
  assert.deepEqual([replay.status, replay.body, replay.headers.get("idempotent-replayed")], [200, ok.body, "true"]);
  assert.equal(replay.headers.get("saved-version"), "3");
  const reused = await call(c, "POST", "/api/v1/saved:batch", "/api/v1/saved:batch", { body: { operations: [ops[0]] }, headers: { "idempotency-key": "batch-key-1" } });
  assert.equal(reused.status, 422);
  assert.equal(reused.body.type, "/problems/idempotency_key_reused");
  assert.equal((await c.post("/api/v1/saved:batch", { body: { operations: ops }, headers: { "idempotency-key": "short" } })).status, 400);

  const failing = await call(c, "POST", "/api/v1/saved:batch", "/api/v1/saved:batch", {
    body: { operations: [{ op: "unsave", jobId: "j1" }, { op: "save", jobId: "j3" }, { op: "save", jobId: "nope" }] },
  });
  assert.equal(failing.status, 404);
  assert.equal(failing.body.index, 2);
  const after = (await c.get(LIST)).body;
  assert.deepEqual(after.items.map((i) => i.id).sort(), ["j1", "j2"], "nothing from the failed batch happened");
  assert.equal(after.version, 3);

  const tooMany = await c.post("/api/v1/saved:batch", { body: { operations: Array(51).fill({ op: "save", jobId: "j1" }) } });
  assert.equal(tooMany.status, 422);
  const notSaved = await c.post("/api/v1/saved:batch", { body: { operations: [{ op: "tags", jobId: "j5", tags: [] }] } });
  assert.deepEqual([notSaved.status, notSaved.body.index], [404, 0]);
});

test("undo: restores note, tags and savedAt; expired, forged and other users' tokens are refused", async () => {
  const c = t.client();
  await c.start();
  await c.put("/api/v1/saved/j7", { body: { note: "keep", tags: ["x"] } });
  const before = (await c.get("/api/v1/saved/j7")).body.item;
  const token = (await c.del("/api/v1/saved/j7")).headers.get("undo-token");

  const other = t.client();
  await other.start();
  assert.equal((await call(other, "POST", "/api/v1/saved/undo", "/api/v1/saved/undo", { body: { token } })).status, 403);
  assert.equal((await call(c, "POST", "/api/v1/saved/undo", "/api/v1/saved/undo", { body: { token: token + "x" } })).status, 400);

  const ok = await call(c, "POST", "/api/v1/saved/undo", "/api/v1/saved/undo", { body: { token } });
  assert.deepEqual([ok.status, ok.body.restored], [200, true]);
  assert.deepEqual((await c.get("/api/v1/saved/j7")).body.item, before);
  const twice = await c.post("/api/v1/saved/undo", { body: { token } });
  assert.deepEqual([twice.status, twice.body.restored], [200, false], "undo twice is harmless");

  const token2 = (await c.del("/api/v1/saved/j7")).headers.get("undo-token");
  t.clock.advance(t.config.undoTtlMs + 1);
  const late = await call(c, "POST", "/api/v1/saved/undo", "/api/v1/saved/undo", { body: { token: token2 } });
  assert.equal(late.status, 410);
});

test("bad input: unknown job 404, malformed id 422, broken encoding 400, JSON errors", async () => {
  const c = t.client();
  await c.start();
  assert.equal((await call(c, "PUT", "/api/v1/saved/nope", ITEM)).status, 404);
  const malformed = await call(c, "PUT", "/api/v1/saved/BAD!", ITEM);
  assert.deepEqual([malformed.status, malformed.body.errors[0].path], [422, "jobId"]);
  assert.equal((await c.put("/api/v1/saved/%E0%A4")).status, 400);
  assert.equal((await c.put("/api/v1/saved/j1", { raw: "{nope", headers: { "content-type": "application/json" } })).status, 400);
  assert.equal((await c.put("/api/v1/saved/j1", { raw: "note=x", headers: { "content-type": "application/x-www-form-urlencoded" } })).status, 415);
  const body = await c.post("/api/v1/saved/undo");
  assert.deepEqual([body.status, body.body.errors[0].path], [422, "(body)"]);
  assert.equal((await c.del("/api/v1/saved/j1", { body: { x: 1 } })).status, 422, "DELETE takes no body");
});

test("unknown paths are 404 and wrong methods 405 with Allow", async () => {
  const c = t.client();
  await c.start();
  const nf = await c.get("/api/v1/nothing");
  assert.deepEqual([nf.status, nf.body.type], [404, "/problems/not_found"]);
  assert.match(nf.headers.get("content-type"), /application\/problem\+json/);
  const m = await c.post("/api/v1/saved");
  assert.equal(m.status, 405);
  assert.equal(m.headers.get("allow"), "GET, HEAD");
});

test("ETag and 304 on GETs; HEAD has headers but no body", async () => {
  const c = t.client();
  await c.start();
  const first = await c.get("/api/v1/jobs?q=remote");
  const etag = first.headers.get("etag");
  assert.match(etag, /^"[\w-]{27}"$/);
  const second = await c.get("/api/v1/jobs?q=remote", { headers: { "if-none-match": etag } });
  assert.deepEqual([second.status, second.text], [304, ""]);
  const head = await c.request("HEAD", "/api/v1/jobs");
  assert.deepEqual([head.status, head.text], [200, ""]);
  assert.ok(Number(head.headers.get("content-length")) > 0);
});

test("big responses are compressed when the client allows it", async () => {
  const c = t.client();
  await c.start();
  const raw = await fetch(t.base + "/api/v1/openapi.json", { headers: { "accept-encoding": "br" } });
  assert.equal(raw.headers.get("content-encoding"), "br");
  assert.match(raw.headers.get("vary"), /Accept-Encoding/);
  assert.equal((await raw.json()).openapi, "3.1.0", "fetch decodes it");
  const gz = await fetch(t.base + "/api/v1/openapi.json", { headers: { "accept-encoding": "gzip" } });
  assert.equal(gz.headers.get("content-encoding"), "gzip");
  const small = await fetch(t.base + "/healthz", { headers: { "accept-encoding": "br" } });
  assert.equal(small.headers.get("content-encoding"), null, "not worth it under 1 KB");
});

test("jobs: v1 is an object, the legacy route is an array with deprecation headers", async () => {
  const c = t.client();
  const v1 = await call(c, "GET", "/api/v1/jobs?q=REMOTE", "/api/v1/jobs");
  assert.deepEqual(v1.body.items.map((j) => j.id), ["j1", "j3", "j6", "j8"]);
  const old = await c.get("/api/jobs?q=kosha");
  assert.deepEqual(old.body.map((j) => j.id), ["j4"]);
  assert.equal(old.headers.get("deprecation"), "@1798761600");
  assert.match(old.headers.get("link"), /successor-version/);
  assert.ok(old.headers.get("sunset"));
  assert.equal((await c.get("/api/v1/jobs?page=2")).status, 422);
});

test("problem bodies keep their shape (snapshot)", async () => {
  const c = t.client();
  await c.start();
  const strip = (b) => ({ ...b, requestId: "<id>" });
  matchSnapshot("problems", {
    notFound: strip((await c.put("/api/v1/saved/nope")).body),
    invalid: strip((await c.put("/api/v1/saved/j1", { body: { tags: "x" } })).body),
    method: strip((await c.post("/api/v1/saved")).body),
    csrf: strip((await c.put("/api/v1/saved/j1", { csrf: false })).body),
  });
});
