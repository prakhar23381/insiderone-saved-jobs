// @ts-check
// Health, readiness, metrics, the OpenAPI document, and the problem type pages.
import { PROBLEMS } from "../problem.js";
import { route } from "./spec.js";

/**
 * @param {{ state: { ready: boolean, stopping: boolean },
 *           metrics: ReturnType<typeof import("../../observability/metrics.js").createAppMetrics>,
 *           openapi: () => object, checks: () => Record<string, unknown> }} app
 */
export const opsRoutes = ({ state, metrics, openapi, checks }) => [
  route({
    method: "GET",
    path: "/healthz",
    operationId: "liveness",
    summary: "Is the process alive?",
    tag: "Operations",
    responses: { 200: { description: "Alive.", schema: "Health" } },
    handler(ctx) {
      ctx.set("cache-control", "no-store");
      ctx.status = 200;
      ctx.body = { status: "ok" };
    },
  }),
  route({
    method: "GET",
    path: "/readyz",
    operationId: "readiness",
    summary: "Can it take traffic?",
    description: "503 until the event log is replayed and the jobs are loaded, and again while shutting down.",
    tag: "Operations",
    responses: { 200: { description: "Ready.", schema: "Health" }, 503: { description: "Not ready.", schema: "Health" } },
    handler(ctx) {
      ctx.set("cache-control", "no-store");
      const ok = state.ready && !state.stopping;
      ctx.status = ok ? 200 : 503;
      ctx.body = { status: ok ? "ok" : state.stopping ? "stopping" : "starting", checks: checks() };
    },
  }),
  route({
    method: "GET",
    path: "/metrics",
    operationId: "metrics",
    summary: "Prometheus metrics",
    tag: "Operations",
    responses: { 200: { description: "Prometheus text format.", contentType: "text/plain" } },
    handler(ctx) {
      ctx.set("content-type", "text/plain; version=0.0.4; charset=utf-8");
      ctx.set("cache-control", "no-store");
      ctx.status = 200;
      ctx.body = metrics.registry.render();
    },
  }),
  route({
    method: "GET",
    path: "/api/v1/openapi.json",
    operationId: "openapi",
    summary: "This API's OpenAPI 3.1 description",
    tag: "Operations",
    responses: { 200: { description: "OpenAPI document." } },
    handler(ctx) {
      ctx.status = 200;
      ctx.body = openapi();
    },
  }),
  route({
    method: "GET",
    path: "/problems/:code",
    operationId: "problemType",
    summary: "What a problem type means",
    tag: "Operations",
    hidden: true,
    responses: { 200: { description: "Plain text." } },
    handler(ctx) {
      const p = PROBLEMS[/** @type {keyof typeof PROBLEMS} */ (ctx.params.code)];
      if (!p) {
        ctx.status = 404;
        ctx.body = "No such problem type.\n";
        return;
      }
      ctx.status = 200;
      ctx.set("cache-control", "public, max-age=86400");
      ctx.body = `${p[1]} (HTTP ${p[0]})\n\n${p[2]}\n`;
    },
  }),
];
