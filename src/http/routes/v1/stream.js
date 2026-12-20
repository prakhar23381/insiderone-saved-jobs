// @ts-check
// Server-Sent Events: tell every open tab of a user when their saved list changes.
// Events carry the new version; a client that reconnects with an older Last-Event-ID
// gets a "resync" event and reloads the list.
import { FeatureDisabled } from "../../../domain/errors.js";
import { route } from "../spec.js";

/**
 * @param {{ deps: import("../../../application/deps.js").Deps, config: import("../../../config/index.js").Config,
 *           metrics: ReturnType<typeof import("../../../observability/metrics.js").createAppMetrics>,
 *           sseClients: Set<import("node:http").ServerResponse> }} app
 */
export const streamRoutes = ({ deps, config, metrics, sseClients }) => [
  route({
    method: "GET",
    path: "/api/v1/saved/stream",
    operationId: "streamSaved",
    summary: "Live changes to the saved list (Server-Sent Events)",
    tag: "Saved jobs",
    responses: { 200: { description: "text/event-stream of `saved` and `resync` events.", contentType: "text/event-stream" } },
    handler(ctx) {
      if (!config.features.sse) throw new FeatureDisabled("sse");
      const userId = /** @type {string} */ (ctx.state.userId);
      const res = ctx.res;
      ctx.raw = true;
      for (const [k, v] of ctx.headers) res.setHeader(k, v);
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      const current = deps.projection.get(userId).version;
      const lastSeen = Number(ctx.req.headers["last-event-id"] ?? NaN);
      res.write(`retry: 3000\n\n`);
      res.write(`id: ${current}\nevent: ${Number.isFinite(lastSeen) && lastSeen < current ? "resync" : "hello"}\ndata: ${JSON.stringify({ version: current })}\n\n`);

      const off = deps.projection.onChange((change) => {
        if (change.userId !== userId) return;
        const data = { version: change.version, changes: change.events.map((e) => ({ type: e.type, jobId: e.jobId })) };
        res.write(`id: ${change.version}\nevent: saved\ndata: ${JSON.stringify(data)}\n\n`);
      });
      const ping = setInterval(() => res.write(`: ping\n\n`), config.sseHeartbeatMs);
      sseClients.add(res);
      metrics.sseClients.inc();
      const cleanup = () => {
        if (!sseClients.delete(res)) return;
        clearInterval(ping);
        off();
        metrics.sseClients.dec();
      };
      res.on("close", cleanup);
      ctx.req.on("close", cleanup);
    },
  }),
];
