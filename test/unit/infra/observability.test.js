import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigError, createConfig } from "../../../src/config/index.js";
import { formatTraceparent, parseTraceparent, requestContext } from "../../../src/observability/context.js";
import { createLogger, redact } from "../../../src/observability/logger.js";
import { Registry } from "../../../src/observability/metrics.js";

test("config: defaults, parsing, frozen, and every problem listed at once", () => {
  const c = createConfig({ NODE_ENV: "test" });
  assert.equal(c.port, 3000);
  assert.equal(c.logLevel, "silent");
  assert.equal(c.features.sse, true);
  assert.ok(Object.isFrozen(c.rateLimit));
  const c2 = createConfig({ PORT: "8080", FEATURE_TAGS: "off", CORS_ORIGINS: "https://a.example, http://b.test:8080", SESSION_SECRET: "x".repeat(32) });
  assert.deepEqual([c2.port, c2.features.tags, c2.corsOrigins.length, c2.secretGenerated], [8080, false, 2, false]);
  try {
    createConfig({ NODE_ENV: "production", PORT: "99999", FSYNC: "maybe", LOG_LEVEL: "loud", CORS_ORIGINS: "a.example" });
    assert.fail("should throw");
  } catch (err) {
    assert.ok(err instanceof ConfigError);
    assert.equal(err.problems.length, 5);
    assert.match(err.message, /SESSION_SECRET is required/);
  }
  assert.throws(() => createConfig({ SESSION_SECRET: "short" }), /at least 32/);
});

test("logger: JSON lines, levels, request context, child fields, redaction", () => {
  const lines = [];
  const log = createLogger({ level: "info", write: (l) => lines.push(JSON.parse(l)) });
  log.debug("hidden");
  requestContext.run({ reqId: "r1", traceId: "t1", spanId: "s1" }, () => log.child({ component: "x" }).info("hello", { password: "p", nested: { cookie: "c", ok: 1 } }));
  assert.equal(lines.length, 1);
  assert.deepEqual(
    { ...lines[0], ts: undefined },
    { ts: undefined, level: "info", msg: "hello", reqId: "r1", traceId: "t1", component: "x", password: "[redacted]", nested: { cookie: "[redacted]", ok: 1 } },
  );
  assert.deepEqual(redact([{ token: 1 }]), [{ token: "[redacted]" }]);
});

test("traceparent: parse, reject bad or zero ids, format", () => {
  const tp = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  assert.deepEqual(parseTraceparent(tp), { traceId: "0af7651916cd43dd8448eb211c80319c", parentSpanId: "b7ad6b7169203331", flags: "01" });
  assert.equal(parseTraceparent("00-" + "0".repeat(32) + "-b7ad6b7169203331-01"), null);
  assert.equal(parseTraceparent("garbage"), null);
  assert.equal(parseTraceparent(undefined), null);
  assert.equal(formatTraceparent("a".repeat(32), "b".repeat(16)), `00-${"a".repeat(32)}-${"b".repeat(16)}-01`);
});

test("metrics render in the Prometheus text format", () => {
  const r = new Registry();
  const c = r.counter("hits_total", "Hits");
  c.inc({ route: "/a", status: 200 });
  c.inc({ route: "/a", status: 200 });
  c.inc({ route: 'q"x' });
  const g = r.gauge("open", "Open");
  g.inc(3);
  g.dec();
  r.gauge("live", "Live", () => 7);
  const h = r.histogram("lat_seconds", "Latency", [0.1, 1]);
  h.observe(0.05, { route: "/a" });
  h.observe(0.5, { route: "/a" });
  h.startTimer({ route: "/b" })();
  const text = r.render();
  assert.match(text, /^hits_total\{route="\/a",status="200"\} 2$/m);
  assert.match(text, /^hits_total\{route="q\\"x"\} 1$/m);
  assert.match(text, /^open 2$/m);
  assert.match(text, /^live 7$/m);
  assert.match(text, /^lat_seconds_bucket\{route="\/a",le="0.1"\} 1$/m);
  assert.match(text, /^lat_seconds_bucket\{route="\/a",le="\+Inf"\} 2$/m);
  assert.match(text, /^lat_seconds_count\{route="\/a"\} 2$/m);
  assert.equal(c.get({ route: "/a", status: 200 }), 2);
  assert.throws(() => r.counter("hits_total", "again"), /already exists/);
});
