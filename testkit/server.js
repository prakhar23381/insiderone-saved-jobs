// Start the real app on a free port with test settings, plus an HTTP client that keeps
// cookies and sends the CSRF token, like a browser would.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { createConfig } from "../src/config/index.js";
import { FixedClock } from "../src/infrastructure/clock/FixedClock.js";
import { InMemoryEventStore } from "../src/infrastructure/eventstore/InMemoryEventStore.js";

/**
 * @param {{ env?: Record<string, string>, overrides?: import("../src/container.js").Overrides, fileStore?: boolean }} [options]
 */
export async function startTestApp({ env = {}, overrides = {}, fileStore = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "jobboard-test-"));
  const config = createConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATA_DIR: join(dir, "data"),
    SESSION_SECRET: "test-secret-test-secret-test-secret-0000",
    RATE_LIMIT_CAPACITY: "10000",
    RATE_LIMIT_REFILL_PER_SEC: "10000",
    FSYNC: "false",
    WATCH_JOBS: "false",
    ...env,
  });
  const clock = overrides.clock ?? new FixedClock("2026-03-01T10:00:00.000Z");
  const store = overrides.store ?? (fileStore ? undefined : new InMemoryEventStore());
  const app = await createApp({ config, overrides: { clock, ...overrides, ...(store ? { store } : {}) } });
  const port = await app.listen(0, "127.0.0.1");
  const base = `http://127.0.0.1:${port}`;
  return {
    app,
    base,
    dir,
    clock,
    config,
    client: () => createClient(base),
    async stop() {
      await app.stop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** @param {string} base */
export function createClient(base) {
  /** @type {Map<string, string>} */
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

  /**
   * @param {string} method @param {string} path
   * @param {{ body?: unknown, raw?: string, headers?: Record<string, string>, csrf?: boolean }} [opts]
   */
  async function request(method, path, opts = {}) {
    /** @type {Record<string, string>} */
    const headers = { ...opts.headers };
    if (jar.size) headers.cookie = cookieHeader();
    if (opts.csrf !== false && method !== "GET" && method !== "HEAD" && jar.has("csrf")) headers["x-csrf-token"] ??= decodeURIComponent(jar.get("csrf") ?? "");
    let body;
    if (opts.raw !== undefined) body = opts.raw;
    else if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers["content-type"] ??= method === "PATCH" ? "application/merge-patch+json" : "application/json";
    }
    const res = await fetch(base + path, { method, headers, body, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    const type = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const parsed = type.includes("json") && text ? JSON.parse(text) : text;
    return { status: res.status, headers: res.headers, body: parsed, text };
  }

  const client = {
    jar,
    request,
    /** Start a session (cookies + csrf) like the page does on load. */
    async start() {
      const r = await request("GET", "/api/v1/session");
      return r.body;
    },
    get: (/** @type {string} */ p, /** @type {any} */ o) => request("GET", p, o),
    put: (/** @type {string} */ p, /** @type {any} */ o) => request("PUT", p, o),
    patch: (/** @type {string} */ p, /** @type {any} */ o) => request("PATCH", p, o),
    del: (/** @type {string} */ p, /** @type {any} */ o) => request("DELETE", p, o),
    post: (/** @type {string} */ p, /** @type {any} */ o) => request("POST", p, o),
  };
  return client;
}
