// @ts-check
import { searchJobs } from "../../../../lib/jobs.js";
import { querySchemas } from "../../schemas.js";
import { route } from "../spec.js";

/** @param {{ deps: import("../../../application/deps.js").Deps }} app */
export const jobRoutes = ({ deps }) => {
  /** @param {import("../../kernel.js").Ctx} ctx */
  const list = (ctx) => {
    const items = searchJobs(deps.catalog.all(), ctx.state.query?.q ?? ctx.url.searchParams.get("q"));
    ctx.set("cache-control", "public, max-age=60");
    ctx.status = 200;
    return items;
  };
  return [
    route({
      method: "GET",
      path: "/api/v1/jobs",
      operationId: "listJobs",
      summary: "List or search jobs",
      tag: "Jobs",
      query: querySchemas.jobs,
      responses: { 200: { description: "Matching jobs.", schema: "JobList" } },
      handler(ctx) {
        const items = list(ctx);
        ctx.body = { items, total: items.length };
      },
    }),
    route({
      method: "GET",
      path: "/api/jobs",
      operationId: "listJobsLegacy",
      summary: "List or search jobs (deprecated)",
      description: "The first release's endpoint. Returns a bare array. Use /api/v1/jobs.",
      tag: "Jobs",
      query: querySchemas.jobs,
      responses: { 200: { description: "Matching jobs, as an array." } },
      handler(ctx) {
        ctx.set("deprecation", "@1798761600"); // 2027-01-01, RFC 9745
        ctx.set("sunset", "Sat, 01 Jan 2028 00:00:00 GMT"); // RFC 8594
        ctx.set("link", '</api/v1/jobs>; rel="successor-version"');
        ctx.body = list(ctx);
      },
    }),
  ];
};
