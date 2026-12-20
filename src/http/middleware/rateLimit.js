// @ts-check
// Token buckets, one per IP and one per user. A request needs a token from both.
// Health, readiness and metrics are never limited.
import { HttpError } from "../problem.js";

export class TokenBuckets {
  /** @param {{ capacity: number, refillPerSec: number, now?: () => number, maxKeys?: number }} options */
  constructor({ capacity, refillPerSec, now = () => performance.now(), maxKeys = 50_000 }) {
    this.capacity = capacity;
    this.refillPerMs = refillPerSec / 1000;
    this.now = now;
    this.maxKeys = maxKeys;
    /** @type {Map<string, { tokens: number, at: number }>} */
    this.buckets = new Map();
  }

  /** @param {string} key @returns {{ ok: boolean, remaining: number, retryAfterSec: number, resetSec: number }} */
  take(key) {
    const now = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= this.maxKeys) this.#sweep(now);
      b = { tokens: this.capacity, at: now };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + (now - b.at) * this.refillPerMs);
    b.at = now;
    const resetSec = Math.ceil((this.capacity - b.tokens) / this.refillPerMs / 1000);
    if (b.tokens < 1) {
      return { ok: false, remaining: 0, retryAfterSec: Math.ceil((1 - b.tokens) / this.refillPerMs / 1000), resetSec };
    }
    b.tokens -= 1;
    return { ok: true, remaining: Math.floor(b.tokens), retryAfterSec: 0, resetSec };
  }

  /** Forget full buckets; they behave the same as new ones. @param {number} now */
  #sweep(now) {
    for (const [k, b] of this.buckets) {
      if (b.tokens + (now - b.at) * this.refillPerMs >= this.capacity) this.buckets.delete(k);
    }
  }
}

const EXEMPT = new Set(["/healthz", "/readyz", "/metrics"]);

/**
 * The client's address. Behind a reverse proxy every socket comes from the proxy, so with
 * trustProxy the last X-Forwarded-For entry (the one our proxy appended) is used instead.
 * Off by default: a client could otherwise forge the header to dodge the limit.
 * @param {import("node:http").IncomingMessage} req @param {boolean} trustProxy
 */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const hops = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return req.socket.remoteAddress ?? "?";
}

/**
 * @param {{ buckets: TokenBuckets, metrics: ReturnType<typeof import("../../observability/metrics.js").createAppMetrics>, trustProxy?: boolean }} deps
 * @returns {import("../kernel.js").Middleware}
 */
export function rateLimit({ buckets, metrics, trustProxy = false }) {
  return async (ctx, next) => {
    if (EXEMPT.has(ctx.path)) return next();
    const keys = [`ip:${clientIp(ctx.req, trustProxy)}`];
    if (ctx.state.userId) keys.push(`user:${ctx.state.userId}`);
    const results = keys.map((k) => buckets.take(k));
    const worst = results.reduce((a, b) => (a.remaining <= b.remaining ? a : b));
    ctx.set("ratelimit-limit", String(buckets.capacity));
    ctx.set("ratelimit-remaining", String(worst.remaining));
    ctx.set("ratelimit-reset", String(worst.resetSec));
    const refused = results.find((r) => !r.ok);
    if (refused) {
      metrics.rateLimited.inc();
      throw new HttpError(429, "rate_limited", "Too many requests from you. Try again shortly.", {
        headers: { "retry-after": String(Math.max(1, refused.retryAfterSec)) },
      });
    }
    await next();
  };
}
