// @ts-check
// Catch anything thrown below and answer with problem+json.
import { toProblem } from "../problem.js";

/** @type {import("../kernel.js").Middleware} */
export async function errors(ctx, next) {
  try {
    await next();
  } catch (err) {
    if (ctx.raw) {
      ctx.log.error("error after the response started", { error: String(err) });
      ctx.res.destroy();
      return;
    }
    const problem = toProblem(err, {
      instance: ctx.path,
      requestId: ctx.state.reqId,
      ifMatchSent: ctx.req.headers["if-match"] !== undefined,
    });
    if (problem.status >= 500) ctx.log.error("request failed", { error: String(err), stack: /** @type {any} */ (err)?.stack });
    ctx.status = problem.status;
    ctx.body = problem.body;
    ctx.set("content-type", "application/problem+json; charset=utf-8");
    ctx.set("cache-control", "no-store");
    for (const [k, v] of Object.entries(problem.headers)) ctx.set(k, v);
  }
}
