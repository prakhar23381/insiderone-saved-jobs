import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestApp } from "../../testkit/server.js";

test("rate limiting: 429 with Retry-After and RateLimit headers; health checks are exempt", async () => {
  const t = await startTestApp({ env: { RATE_LIMIT_CAPACITY: "5", RATE_LIMIT_REFILL_PER_SEC: "1" } });
  try {
    const c = t.client();
    const statuses = [];
    let last;
    for (let i = 0; i < 7; i++) {
      last = await c.get("/api/v1/jobs");
      statuses.push(last.status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429, 429]);
    assert.equal(last.body.type, "/problems/rate_limited");
    assert.ok(Number(last.headers.get("retry-after")) >= 1);
    assert.equal(last.headers.get("ratelimit-limit"), "5");
    assert.equal(last.headers.get("ratelimit-remaining"), "0");
    assert.equal((await c.get("/healthz")).status, 200);
    const metrics = await (await fetch(t.base + "/metrics")).text();
    assert.match(metrics, /^rate_limited_total 2$/m);
  } finally {
    await t.stop();
  }
});

test("behind a proxy: X-Forwarded-For picks the bucket only when TRUST_PROXY is on", async () => {
  const hit = (c, ip) => c.get("/api/v1/jobs", { headers: { "x-forwarded-for": `203.0.113.9, ${ip}` } });
  for (const [trust, expected] of [["true", 200], ["false", 429]]) {
    const t = await startTestApp({ env: { RATE_LIMIT_CAPACITY: "2", RATE_LIMIT_REFILL_PER_SEC: "1", TRUST_PROXY: trust } });
    try {
      // Fresh clients, so only the IP bucket can refuse.
      for (let i = 0; i < 2; i++) assert.equal((await hit(t.client(), "198.51.100.1")).status, 200);
      assert.equal((await hit(t.client(), "198.51.100.2")).status, expected, `TRUST_PROXY=${trust}`);
      if (trust === "true") assert.equal((await hit(t.client(), "198.51.100.1")).status, 429);
    } finally {
      await t.stop();
    }
  }
});
