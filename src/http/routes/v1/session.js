// @ts-check
import { route } from "../spec.js";

/** @param {{ config: import("../../../config/index.js").Config }} app */
export const sessionRoutes = ({ config }) => [
  route({
    method: "GET",
    path: "/api/v1/session",
    operationId: "getSession",
    summary: "Start or resume an anonymous session",
    description: "Sets the session and CSRF cookies if needed, and returns the CSRF token and which features are on.",
    tag: "Session",
    responses: { 200: { description: "Session info.", schema: "Session" } },
    handler(ctx) {
      ctx.set("cache-control", "no-store");
      ctx.status = 200;
      ctx.body = { csrfToken: ctx.state.csrfToken, features: { ...config.features } };
    },
  }),
];
