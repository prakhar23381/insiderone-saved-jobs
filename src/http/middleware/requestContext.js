// @ts-check
// First in: give the request an id and a trace span, run the rest inside that context,
// then write one access-log line and record metrics.
import { formatTraceparent, parseTraceparent, requestContext } from "../../observability/context.js";

/**
 * @param {{ ids: import("../../application/ports/IdGenerator.js").IdGenerator,
 *           metrics: ReturnType<typeof import("../../observability/metrics.js").createAppMetrics> }} deps
 * @returns {import("../kernel.js").Middleware}
 */
export function requestContextMiddleware({ ids, metrics }) {
  return async (ctx, next) => {
    const incoming = String(ctx.req.headers["x-request-id"] ?? "");
    const reqId = /^[\w.-]{8,128}$/.test(incoming) ? incoming : ids.uuid();
    const parent = parseTraceparent(/** @type {string | undefined} */ (ctx.req.headers.traceparent));
    const traceId = parent?.traceId ?? ids.hex(16);
    const spanId = ids.hex(8);
    ctx.state.reqId = reqId;
    ctx.set("x-request-id", reqId);
    ctx.set("traceparent", formatTraceparent(traceId, spanId));

    const stop = metrics.httpDuration.startTimer();
    await requestContext.run({ reqId, traceId, spanId, parentSpanId: parent?.parentSpanId }, async () => {
      try {
        await next();
      } finally {
        const labels = { route: ctx.route, method: ctx.method, status: ctx.raw ? 200 : ctx.status };
        const seconds = stop({ route: ctx.route, method: ctx.method });
        metrics.httpRequests.inc(labels);
        ctx.log.info("request", {
          method: ctx.method,
          path: ctx.path,
          route: ctx.route,
          status: labels.status,
          durationMs: Math.round(seconds * 1e5) / 100,
          userHash: ctx.state.userHash,
          spanId,
        });
      }
    });
  };
}
