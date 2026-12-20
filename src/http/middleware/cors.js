// @ts-check
// CORS for an allowlist of origins only. Everyone else gets no CORS headers at all.

const EXPOSED = ["ETag", "Saved-Version", "Undo-Token", "Link", "Retry-After", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset", "X-Request-Id"];

/** @param {{ origins: readonly string[] }} options @returns {import("../kernel.js").Middleware} */
export function cors({ origins }) {
  const allowed = new Set(origins);
  return async (ctx, next) => {
    const origin = ctx.req.headers.origin;
    if (!origin || !allowed.has(origin)) return next();
    ctx.append("vary", "Origin");
    ctx.set("access-control-allow-origin", origin);
    ctx.set("access-control-allow-credentials", "true");
    ctx.set("access-control-expose-headers", EXPOSED.join(", "));
    if (ctx.method === "OPTIONS" && ctx.req.headers["access-control-request-method"]) {
      ctx.set("access-control-allow-methods", "GET, PUT, PATCH, DELETE, POST");
      ctx.set("access-control-allow-headers", "Content-Type, If-Match, If-None-Match, Idempotency-Key, X-CSRF-Token, X-Request-Id, traceparent");
      ctx.set("access-control-max-age", "600");
      ctx.route = "preflight";
      ctx.status = 204;
      return;
    }
    await next();
  };
}
