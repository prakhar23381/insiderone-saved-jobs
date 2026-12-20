import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, NetworkError, createApi } from "../../public/assets/api.js";

/** A fake fetch that answers from a script and records calls. */
function fakeFetch(script) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, ...init });
    const next = script.shift();
    if (next instanceof Error) throw next;
    const { status = 200, headers = {}, body } = next;
    return new Response(status === 204 || status === 304 ? null : typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers },
    });
  };
  return { fn, calls };
}
const make = (script, extra = {}) => {
  const f = fakeFetch(script);
  const sleeps = [];
  const api = createApi({ fetch: f.fn, getCsrf: () => "tok", sleep: async (ms) => void sleeps.push(ms), random: () => 0.5, ...extra });
  return { api, calls: f.calls, sleeps };
};

test("writes carry the CSRF token and the right content type", async () => {
  const { api, calls } = make([{ status: 201, body: { version: 1 } }, { status: 200, body: { version: 2 } }]);
  assert.deepEqual(await api.save("j1", { note: "n" }), { version: 1 });
  await api.patch("j1", { note: "m" });
  assert.equal(calls[0].method, "PUT");
  assert.equal(calls[0].headers["x-csrf-token"], "tok");
  assert.equal(calls[0].headers["content-type"], "application/json");
  assert.equal(calls[1].headers["content-type"], "application/merge-patch+json");
  assert.equal(calls[0].url, "/api/v1/saved/j1");
});

test("unsave reads version and undo token from headers", async () => {
  const { api } = make([{ status: 204, headers: { "saved-version": "7", "undo-token": "u.t" } }]);
  assert.deepEqual(await api.unsave("j1"), { version: 7, undoToken: "u.t" });
});

test("problem+json becomes an ApiError with a code", async () => {
  const { api } = make([{ status: 404, body: { type: "/problems/job_not_found", title: "Job not found", detail: "No job with id x" } }]);
  await assert.rejects(api.save("x"), (e) => e instanceof ApiError && e.code === "job_not_found" && e.message === "No job with id x" && e.status === 404);
});

test("retries 503 and network errors with jittered backoff, honouring Retry-After", async () => {
  const { api, calls, sleeps } = make([
    { status: 503, headers: { "retry-after": "2" }, body: { type: "/problems/storage_unavailable" } },
    new TypeError("fetch failed"),
    { status: 200, body: { items: [] } },
  ]);
  assert.deepEqual(await api.jobs(""), []);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [2000, 300]); // max(Retry-After, jitter); then 0.5 * 600
});

test("gives up after the retry budget, and never retries a 4xx", async () => {
  const net = () => new TypeError("down");
  const { api, calls } = make([net(), net(), net(), net()]);
  await assert.rejects(api.saved(), NetworkError);
  assert.equal(calls.length, 4);
  const { api: api2, calls: calls2 } = make([{ status: 422, body: { type: "/problems/invalid_input" } }]);
  await assert.rejects(api2.save("j1"));
  assert.equal(calls2.length, 1);
});

test("POSTs are only retried with an Idempotency-Key", async () => {
  const { api, calls } = make([new TypeError("down"), { status: 200, body: { applied: 1 } }]);
  assert.deepEqual(await api.batch([{ op: "save", jobId: "j1" }], "key-12345"), { applied: 1 });
  assert.equal(calls[1].headers["idempotency-key"], "key-12345");
  const { api: api2, calls: calls2 } = make([new TypeError("down")]);
  await assert.rejects(api2.request("POST", "/x", { body: {} }), NetworkError);
  assert.equal(calls2.length, 1);
});

test("ETag cache: sends If-None-Match and serves the cached body on 304", async () => {
  const { api, calls } = make([{ status: 200, headers: { etag: '"a"' }, body: { items: [{ id: "j1" }] } }, { status: 304 }]);
  await api.jobs("q");
  const again = await api.jobs("q");
  assert.deepEqual(again, [{ id: "j1" }]);
  assert.equal(calls[1].headers["if-none-match"], '"a"');
});

test("timeouts and caller aborts", async () => {
  const hanging = (_u, init) => new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const api = createApi({ fetch: hanging, getCsrf: () => "", timeoutMs: 10, retries: 0 });
  await assert.rejects(api.jobs(""), (e) => e instanceof NetworkError && /timed out/.test(e.message));
  const ac = new AbortController();
  const p = createApi({ fetch: hanging, getCsrf: () => "", retries: 3 }).jobs("", ac.signal);
  ac.abort();
  await assert.rejects(p, /aborted/);
});

test("non-JSON error bodies still make a useful error", async () => {
  const { api } = make([{ status: 502, body: "Bad gateway" }], { retries: 0 });
  await assert.rejects(api.saved(), (e) => e.status === 502 && e.message === "Bad gateway");
});
