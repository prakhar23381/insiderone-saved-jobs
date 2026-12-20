// @ts-check
// Idempotency-Key for POSTs: send the same key again and get the first answer back, without
// doing the work twice. The same key with a different body is refused.
import { createHash } from "node:crypto";
import { HttpError } from "../problem.js";

export class IdempotencyCache {
  /** @param {{ ttlMs: number, maxEntries?: number, now?: () => number }} options */
  constructor({ ttlMs, maxEntries = 10_000, now = Date.now }) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.now = now;
    /** @type {Map<string, { fingerprint: string, at: number, done: boolean, status?: number, headers?: [string, string | string[]][], body?: unknown }>} */
    this.entries = new Map();
  }
  /** @param {string} key */
  get(key) {
    const e = this.entries.get(key);
    if (e && this.now() - e.at > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }
  /** @param {string} key @param {any} value */
  set(key, value) {
    this.entries.delete(key); // re-insert so Map order stays oldest-first
    this.entries.set(key, value);
    while (this.entries.size > this.maxEntries) this.entries.delete(/** @type {string} */ (this.entries.keys().next().value));
  }
  /** @param {string} key */
  delete(key) {
    this.entries.delete(key);
  }
}

const REPLAY_HEADERS = new Set(["content-type", "etag", "saved-version", "location", "link"]);

/** @param {{ cache: IdempotencyCache }} deps @returns {import("../kernel.js").Middleware} */
export function idempotency({ cache }) {
  return async (ctx, next) => {
    const key = ctx.req.headers["idempotency-key"];
    if (ctx.method !== "POST" || typeof key !== "string") return next();
    if (!/^[\w-]{8,128}$/.test(key)) {
      throw new HttpError(400, "bad_request", "Idempotency-Key must be 8 to 128 letters, digits, dashes or underscores.");
    }
    const cacheKey = `${ctx.state.userId}:${key}`;
    const fingerprint = createHash("sha256").update(`${ctx.method} ${ctx.path}\n${ctx.state.rawBody ?? ""}`).digest("base64url");
    const seen = cache.get(cacheKey);
    if (seen) {
      if (seen.fingerprint !== fingerprint) throw new HttpError(422, "idempotency_key_reused", "This Idempotency-Key was used for a different request.");
      if (!seen.done) throw new HttpError(409, "idempotency_in_flight", "A request with this Idempotency-Key is still running.", { headers: { "retry-after": "1" } });
      for (const [k, v] of seen.headers ?? []) ctx.set(k, v);
      ctx.set("idempotent-replayed", "true");
      ctx.status = /** @type {number} */ (seen.status);
      ctx.body = seen.body;
      return;
    }
    cache.set(cacheKey, { fingerprint, at: cache.now(), done: false });
    try {
      await next();
    } catch (err) {
      cache.delete(cacheKey); // failed requests may be retried with the same key
      throw err;
    }
    if (ctx.status >= 500) return void cache.delete(cacheKey);
    cache.set(cacheKey, {
      fingerprint,
      at: cache.now(),
      done: true,
      status: ctx.status,
      body: ctx.body,
      headers: [...ctx.headers].filter(([k]) => REPLAY_HEADERS.has(k)),
    });
  };
}
