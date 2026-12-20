// @ts-check
// Double-submit CSRF check: a request that changes data must echo the csrf cookie in the
// X-CSRF-Token header. Another site can make the browser send the cookie, but cannot read it.
import { safeEqual } from "../../infrastructure/security/signing.js";
import { HttpError } from "../problem.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** @type {import("../kernel.js").Middleware} */
export async function csrf(ctx, next) {
  if (!SAFE.has(ctx.method) && ctx.path.startsWith("/api/")) {
    const sent = String(ctx.req.headers["x-csrf-token"] ?? "");
    // A cookie we only just issued was never seen by the client, so it cannot match.
    if (ctx.state.csrfIssued || !sent || !safeEqual(sent, ctx.state.csrfToken)) {
      throw new HttpError(403, "csrf_failed", "Missing or wrong X-CSRF-Token header.");
    }
  }
  await next();
}
