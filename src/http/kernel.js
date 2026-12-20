// @ts-check
// The request pipeline. Each request gets a context object and runs through the middleware
// stack, onion-style: `await next()` runs everything below and comes back.
//
//   ctx.status / ctx.body / ctx.set(): what to send
//   ctx.raw = true:                     a handler wrote to ctx.res itself (Server-Sent Events)
//   ctx.state:                          things middleware learnt (userId, nonce, ...)

/**
 * @typedef {object} Ctx
 * @property {import("node:http").IncomingMessage} req
 * @property {import("node:http").ServerResponse} res
 * @property {URL} url
 * @property {string} method
 * @property {string} path
 * @property {string} route       Route pattern for metrics, e.g. /api/v1/saved/:jobId
 * @property {Record<string, string>} params
 * @property {unknown} input      The parsed JSON request body
 * @property {number} status
 * @property {unknown} body
 * @property {Map<string, string | string[]>} headers
 * @property {(name: string, value: string | string[]) => void} set
 * @property {(name: string, value: string) => void} append
 * @property {boolean} raw
 * @property {Record<string, any>} state
 * @property {import("../application/ports/Logger.js").Logger} log
 *
 * @typedef {(ctx: Ctx, next: () => Promise<void>) => Promise<void> | void} Middleware
 */

/** @param {Middleware[]} stack */
export function compose(stack) {
  return (/** @type {Ctx} */ ctx) => {
    let last = -1;
    /** @param {number} i @returns {Promise<void>} */
    const run = async (i) => {
      if (i <= last) throw new Error("next() called twice");
      last = i;
      const mw = stack[i];
      if (mw) await mw(ctx, () => run(i + 1));
    };
    return run(0);
  };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {import("../application/ports/Logger.js").Logger} log
 * @returns {Ctx}
 */
export function createContext(req, res, log) {
  const url = new URL(req.url ?? "/", "http://localhost");
  /** @type {Map<string, string | string[]>} */
  const headers = new Map();
  return {
    req,
    res,
    url,
    method: req.method ?? "GET",
    path: url.pathname,
    route: "unmatched",
    params: {},
    input: undefined,
    status: 404,
    body: undefined,
    headers,
    set: (name, value) => void headers.set(name.toLowerCase(), value),
    append: (name, value) => {
      const k = name.toLowerCase();
      const prev = headers.get(k);
      headers.set(k, prev === undefined ? value : [...(Array.isArray(prev) ? prev : [prev]), value]);
    },
    raw: false,
    state: {},
    log,
  };
}
