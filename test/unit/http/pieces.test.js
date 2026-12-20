import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCookies, serializeCookie } from "../../../src/http/cookies.js";
import { IdempotencyCache } from "../../../src/http/middleware/idempotency.js";
import { TokenBuckets } from "../../../src/http/middleware/rateLimit.js";
import { matchesEtag } from "../../../src/http/middleware/respond.js";
import { HttpError, PROBLEMS, toProblem } from "../../../src/http/problem.js";
import { negotiate, toCsv } from "../../../src/http/routes/v1/saved.js";
import { coerceQuery, querySchemas } from "../../../src/http/schemas.js";
import { JobNotFound, VersionConflict } from "../../../src/domain/errors.js";

test("cookies: parse, skip junk, first wins; serialize with flags", () => {
  assert.deepEqual({ ...parseCookies("a=1; b=x%20y; bad; =v; a=2; c=%E0") }, { a: "1", b: "x y" });
  assert.deepEqual({ ...parseCookies(undefined) }, {});
  assert.deepEqual({ ...parseCookies("constructor=1; toString=2") }, { constructor: "1", toString: "2" });
  assert.equal(serializeCookie("sid", "v", { httpOnly: true, secure: true, maxAgeSec: 5, sameSite: "Strict" }), "sid=v; Path=/; Max-Age=5; HttpOnly; Secure; SameSite=Strict");
  assert.equal(serializeCookie("c", "a b"), "c=a%20b; Path=/; SameSite=Lax");
});

test("ETag matching: lists, weak tags and *", () => {
  assert.ok(matchesEtag('"a", "b"', '"b"'));
  assert.ok(matchesEtag('W/"a"', '"a"'));
  assert.ok(matchesEtag("*", '"z"'));
  assert.ok(!matchesEtag('"a"', '"b"'));
});

test("problems: domain errors, HTTP errors, unknown errors and If-Match conflicts", () => {
  const ctx = { instance: "/x", requestId: "r1" };
  assert.equal(toProblem(new JobNotFound("j9"), ctx).status, 404);
  assert.equal(toProblem(new VersionConflict(1, 2), ctx).status, 409);
  assert.equal(toProblem(new VersionConflict(1, 2), { ...ctx, ifMatchSent: true }).body.type, "/problems/precondition_failed");
  const http = toProblem(new HttpError(429, "rate_limited", "slow", { headers: { "retry-after": "3" } }), ctx);
  assert.deepEqual([http.status, http.headers["retry-after"]], [429, "3"]);
  const boom = toProblem(new Error("secret internals"), ctx);
  assert.equal(boom.status, 500);
  assert.ok(!JSON.stringify(boom.body).includes("secret"), "internal messages never leak");
  assert.equal(toProblem({ code: "storage_unavailable" }, ctx).status, 503);
  for (const [code, [status]] of Object.entries(PROBLEMS)) assert.ok(status >= 400 && status < 600, code);
});

test("content negotiation for the saved list", () => {
  assert.equal(negotiate("*/*"), "json");
  assert.equal(negotiate("text/csv"), "csv");
  assert.equal(negotiate("application/json;q=0.5, text/csv"), "csv");
  assert.equal(negotiate("text/csv;q=0, application/*"), "json");
  assert.equal(negotiate("image/png"), null);
  assert.equal(negotiate("text/*;q=0.9, application/json;q=0.1"), "csv");
});

test("CSV: quoting, line breaks, formula injection, tags", () => {
  const csv = toCsv([{ id: "j1", title: 'Say "hi", ok', company: "=HYPERLINK(1)", location: "a\nb", stipend: 5, savedAt: "t", note: "@x", tags: ["a", "b"] }]);
  const [header, row] = csv.split("\r\n");
  assert.equal(header, "id,title,company,location,stipend,savedAt,note,tags");
  assert.equal(row, `j1,"Say ""hi"", ok",'=HYPERLINK(1),"a\nb",5,t,'@x,a b`);
  assert.ok(csv.endsWith("\r\n"));
});

test("query coercion turns integer fields into numbers only", () => {
  const q = coerceQuery(querySchemas.savedList, new URLSearchParams("limit=5&tag=7&q=x&limit2=3"));
  assert.deepEqual(q, { limit: 5, tag: "7", q: "x", limit2: "3" });
  assert.deepEqual(coerceQuery(querySchemas.savedList, new URLSearchParams("limit=five")), { limit: "five" });
});

test("token buckets refill over time and forget idle keys", () => {
  let now = 0;
  const b = new TokenBuckets({ capacity: 2, refillPerSec: 1, now: () => now, maxKeys: 2 });
  assert.ok(b.take("a").ok);
  assert.ok(b.take("a").ok);
  const refused = b.take("a");
  assert.equal(refused.ok, false);
  assert.equal(refused.retryAfterSec, 1);
  now = 1000;
  assert.ok(b.take("a").ok);
  now = 10_000;
  b.take("b");
  b.take("c"); // over maxKeys: idle full buckets are swept
  assert.ok(b.buckets.size <= 2);
});

test("idempotency cache expires entries and caps its size", () => {
  let now = 0;
  const c = new IdempotencyCache({ ttlMs: 100, maxEntries: 2, now: () => now });
  c.set("a", { v: 1 });
  c.set("b", { v: 2 });
  c.set("c", { v: 3 });
  assert.equal(c.get("a"), undefined, "oldest dropped");
  c.set("x", { at: 0 });
  now = 1000;
  assert.equal(c.get("x"), undefined, "expired");
});
