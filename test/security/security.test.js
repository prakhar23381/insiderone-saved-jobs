import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { startTestApp } from "../../testkit/server.js";

let t;
before(async () => (t = await startTestApp({ env: { CORS_ORIGINS: "https://partner.example", BODY_LIMIT_BYTES: "1024" } })));
after(() => t.stop());

test("CSRF: a missing, wrong or just-issued token is refused; safe methods need none", async () => {
  const c = t.client();
  await c.start();
  const missing = await c.put("/api/v1/saved/j1", { csrf: false });
  assert.deepEqual([missing.status, missing.body.type], [403, "/problems/csrf_failed"]);
  assert.equal((await c.put("/api/v1/saved/j1", { headers: { "x-csrf-token": "f".repeat(64) } })).status, 403);
  const fresh = t.client(); // no cookies yet: the server issues one in this same response
  assert.equal((await fresh.put("/api/v1/saved/j1", { headers: { "x-csrf-token": "a".repeat(64) } })).status, 403);
  assert.equal((await c.get("/api/v1/saved")).status, 200);
});

test("a tampered session cookie is thrown away and a new user is made", async () => {
  const c = t.client();
  await c.start();
  await c.put("/api/v1/saved/j1");
  const [id, mac] = decodeURIComponent(c.jar.get("sid")).split(".");
  const forgedId = id.replace(/^./, id[0] === "a" ? "b" : "a");
  c.jar.set("sid", encodeURIComponent(`${forgedId}.${mac}`));
  const r = await c.get("/api/v1/saved");
  assert.equal(r.body.total, 0, "not the original user's list");
  assert.ok(r.headers.getSetCookie().some((s) => s.startsWith("sid=")), "a new session is issued");
});

test("a body over the limit gets 413, by header or by actual size", async () => {
  const c = t.client();
  await c.start();
  const big = await c.put("/api/v1/saved/j1", { body: { note: "x".repeat(2000) } });
  assert.equal(big.status, 413);
  // Chunked upload with no Content-Length: stopped while reading.
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest(t.base + "/api/v1/saved/j1", {
      method: "PUT",
      headers: { "content-type": "application/json", "transfer-encoding": "chunked", cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; "), "x-csrf-token": decodeURIComponent(c.jar.get("csrf")) },
    });
    req.on("response", (res) => resolve(res.statusCode));
    req.on("error", reject);
    for (let i = 0; i < 4; i++) req.write(`{"note":"${"y".repeat(400)}"`);
    req.end("}");
  });
  assert.equal(status, 413);
});

test("path traversal never reaches the file system", async () => {
  for (const p of ["/assets/../server.js", "/assets/%2e%2e/server.js", "/assets/..%2fpackage.json", "/assets/../../etc/passwd", "/server.js", "/.env"]) {
    const res = await fetch(t.base + p);
    assert.equal(res.status, 404, p);
    assert.ok(!(await res.text()).includes("createApp"), p);
  }
});

test("HTML in notes comes back as plain JSON text, never as markup", async () => {
  const c = t.client();
  await c.start();
  const xss = `<img src=x onerror="alert(1)"><script>alert(2)</script>`;
  await c.put("/api/v1/saved/j1", { body: { note: xss } });
  const r = await c.get("/api/v1/saved/j1");
  assert.equal(r.body.item.note, xss, "stored as given");
  assert.match(r.headers.get("content-type"), /^application\/json/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("security headers and a fresh CSP nonce on every page load", async () => {
  const a = await fetch(t.base + "/");
  const b = await fetch(t.base + "/");
  const csp = a.headers.get("content-security-policy");
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self' 'nonce-[\w+/=]+'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  const nonce = /nonce-([\w+/=]+)/.exec(csp)[1];
  assert.notEqual(nonce, /nonce-([\w+/=]+)/.exec(b.headers.get("content-security-policy"))[1]);
  const html = await a.text();
  assert.ok(html.includes(`nonce="${nonce}"`), "the page uses the header's nonce");
  assert.ok(!html.includes("{{"), "no template markers left");
  for (const [h, v] of [["x-frame-options", "DENY"], ["referrer-policy", "no-referrer"], ["cross-origin-opener-policy", "same-origin"]]) {
    assert.equal(a.headers.get(h), v);
  }
  assert.equal(a.headers.get("strict-transport-security"), null, "HSTS only in production");
});

test("CORS: only allowlisted origins, with credentials and a preflight", async () => {
  const pre = await fetch(t.base + "/api/v1/saved/j1", { method: "OPTIONS", headers: { origin: "https://partner.example", "access-control-request-method": "PUT" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://partner.example");
  assert.equal(pre.headers.get("access-control-allow-credentials"), "true");
  assert.match(pre.headers.get("access-control-allow-headers"), /X-CSRF-Token/);
  const get = await fetch(t.base + "/api/v1/jobs", { headers: { origin: "https://partner.example" } });
  assert.match(get.headers.get("access-control-expose-headers"), /Saved-Version/);
  const evil = await fetch(t.base + "/api/v1/jobs", { headers: { origin: "https://evil.example" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
});

test("an incoming request id is echoed if it looks sane, replaced if not", async () => {
  const good = await fetch(t.base + "/healthz", { headers: { "x-request-id": "abc-123_456.7" } });
  assert.equal(good.headers.get("x-request-id"), "abc-123_456.7");
  const bad = await fetch(t.base + "/healthz", { headers: { "x-request-id": "<script>" } });
  assert.match(bad.headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
});

test("trace context is continued from traceparent", async () => {
  const res = await fetch(t.base + "/healthz", { headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" } });
  assert.match(res.headers.get("traceparent"), /^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-01$/);
});
