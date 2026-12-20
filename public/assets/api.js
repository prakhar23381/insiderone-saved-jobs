// @ts-check
// The API client. Retries with exponential backoff and jitter (only when it is safe),
// times out slow requests, caches GETs with ETags, and turns problem+json into errors.

export class ApiError extends Error {
  /** @param {number} status @param {any} problem */
  constructor(status, problem) {
    super(problem?.detail ?? problem?.title ?? `Request failed (${status})`);
    this.status = status;
    this.problem = problem;
    this.code = String(problem?.type ?? "").split("/").pop() || "unknown";
  }
}

export class NetworkError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.code = "network";
  }
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * @param {{ fetch?: typeof fetch, getCsrf: () => string, timeoutMs?: number, retries?: number,
 *           baseDelayMs?: number, sleep?: (ms: number) => Promise<void>, random?: () => number }} options
 */
export function createApi({
  fetch: doFetch = globalThis.fetch.bind(globalThis),
  getCsrf,
  timeoutMs = 8000,
  retries = 3,
  baseDelayMs = 300,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
}) {
  /** @type {Map<string, { etag: string, body: any }>} */
  const etags = new Map();

  /**
   * @param {string} method @param {string} path
   * @param {{ body?: unknown, headers?: Record<string, string>, idempotencyKey?: string, signal?: AbortSignal }} [opts]
   */
  async function request(method, path, opts = {}) {
    // Retry only what is safe to repeat: GET/PUT/DELETE, and POSTs that carry an Idempotency-Key.
    const safeToRetry = method !== "POST" || Boolean(opts.idempotencyKey);
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(method, path, opts);
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        const retryable = err instanceof NetworkError || RETRYABLE.has(status);
        if (!safeToRetry || !retryable || attempt >= retries || opts.signal?.aborted) throw err;
        const retryAfter = err instanceof ApiError ? Number(err.problem?.retryAfter ?? 0) * 1000 : 0;
        // Full jitter: a random wait up to the backoff ceiling, so clients do not retry in step.
        const ceiling = Math.min(8000, baseDelayMs * 2 ** attempt);
        await sleep(Math.max(retryAfter, Math.round(random() * ceiling)));
      }
    }
  }

  /** @param {string} method @param {string} path @param {any} opts */
  async function once(method, path, opts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
    const abortOuter = () => controller.abort(opts.signal?.reason);
    opts.signal?.addEventListener("abort", abortOuter);
    /** @type {Record<string, string>} */
    const headers = { accept: "application/json", ...opts.headers };
    if (method !== "GET") headers["x-csrf-token"] = getCsrf();
    if (opts.body !== undefined) headers["content-type"] = method === "PATCH" ? "application/merge-patch+json" : "application/json";
    if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
    const cached = method === "GET" ? etags.get(path) : undefined;
    if (cached) headers["if-none-match"] = cached.etag;

    /** @type {Response} */
    let res;
    try {
      res = await doFetch(path, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        credentials: "same-origin",
        signal: controller.signal,
      });
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      throw new NetworkError(controller.signal.aborted ? "The request timed out" : "The network is unreachable");
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", abortOuter);
    }

    if (res.status === 304 && cached) return { status: 200, headers: res.headers, body: cached.body, fromCache: true };
    const type = res.headers.get("content-type") ?? "";
    const body = res.status === 204 ? null : type.includes("json") ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) {
      const problem = body && typeof body === "object" ? { ...body, retryAfter: res.headers.get("retry-after") } : { title: String(body) };
      throw new ApiError(res.status, problem);
    }
    const etag = res.headers.get("etag");
    if (method === "GET" && etag) etags.set(path, { etag, body });
    return { status: res.status, headers: res.headers, body, fromCache: false };
  }

  const enc = encodeURIComponent;
  return {
    request,
    session: () => request("GET", "/api/v1/session").then((r) => r.body),
    /** @param {string} q @param {AbortSignal} [signal] */
    jobs: (q, signal) => request("GET", `/api/v1/jobs?q=${enc(q)}`, { signal }).then((r) => r.body.items),
    saved: () => request("GET", `/api/v1/saved?limit=100`).then((r) => r.body),
    /** @param {string} jobId @param {{ note?: string, tags?: string[] }} [body] */
    save: (jobId, body) => request("PUT", `/api/v1/saved/${enc(jobId)}`, { body }).then((r) => ({ version: r.body.version })),
    /** @param {string} jobId */
    unsave: (jobId) =>
      request("DELETE", `/api/v1/saved/${enc(jobId)}`).then((r) => ({
        version: Number(r.headers.get("saved-version")),
        undoToken: r.headers.get("undo-token"),
      })),
    /** @param {string} jobId @param {{ note?: string, tags?: string[] }} patch */
    patch: (jobId, patch) => request("PATCH", `/api/v1/saved/${enc(jobId)}`, { body: patch }).then((r) => ({ version: r.body.version })),
    /** @param {string} token @param {string} key */
    undo: (token, key) => request("POST", "/api/v1/saved/undo", { body: { token }, idempotencyKey: key }).then((r) => r.body),
    /** @param {any[]} operations @param {string} key */
    batch: (operations, key) => request("POST", "/api/v1/saved:batch", { body: { operations }, idempotencyKey: key }).then((r) => r.body),
  };
}

/** @typedef {ReturnType<typeof createApi>} Api */
