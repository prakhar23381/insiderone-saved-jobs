// @ts-check
// Build the OpenAPI 3.1 document from the route list and schemas.js.
// Nothing is written by hand, so the spec always matches what the server does.
import { schemas } from "./schemas.js";

/** @param {import("./routes/spec.js").RouteSpec[]} routes @param {{ version: string }} info */
export function buildOpenApi(routes, { version }) {
  /** @type {Record<string, Record<string, unknown>>} */
  const paths = {};
  for (const r of routes) {
    if (r.hidden) continue;
    const path = r.path.replace(/\/:(\w+)/g, "/{$1}");
    paths[path] ??= {};
    paths[path][r.method.toLowerCase()] = operation(r);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Job board API",
      version,
      description:
        "Save, list and remove jobs. Every user is anonymous and gets a signed session cookie. " +
        "Requests that change data need the X-CSRF-Token header (from GET /api/v1/session). " +
        'Writes accept If-Match: "v<version>" for optimistic concurrency, where version comes from the Saved-Version header. ' +
        "Errors are RFC 9457 problem details.",
      license: { name: "UNLICENSED", identifier: "UNLICENSED" },
    },
    servers: [{ url: "/" }],
    tags: [
      { name: "Saved jobs" },
      { name: "Jobs" },
      { name: "Session" },
      { name: "Operations" },
    ],
    paths,
    components: {
      schemas,
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "sid", description: "Set automatically on the first request." },
        csrf: { type: "apiKey", in: "header", name: "X-CSRF-Token", description: "Must equal the csrf cookie." },
      },
    },
  };
}

/** @param {import("./routes/spec.js").RouteSpec} r */
function operation(r) {
  /** @type {any[]} */
  const parameters = [];
  for (const [, name] of r.path.matchAll(/\/:(\w+)/g)) {
    parameters.push({ name, in: "path", required: true, schema: { $ref: "#/components/schemas/JobId" } });
  }
  for (const [name, schema] of Object.entries(r.query?.properties ?? {})) {
    parameters.push({ name, in: "query", required: false, schema });
  }
  if (r.ifMatch) {
    parameters.push({ name: "If-Match", in: "header", required: false, description: 'Only apply if the saved list is at this version, e.g. "v12".', schema: { type: "string", pattern: '^(\\*|(W/)?"v\\d+")$' } });
  }
  if (r.idempotencyKey) {
    parameters.push({ name: "Idempotency-Key", in: "header", required: false, description: "Retry safely: the same key gives the same answer for 24 hours.", schema: { type: "string", pattern: "^[\\w-]{8,128}$" } });
  }

  /** @type {Record<string, unknown>} */
  const responses = {};
  for (const [status, res] of Object.entries(r.responses)) {
    /** @type {Record<string, unknown>} */
    const out = { description: res.description };
    if (res.schema || res.contentType) {
      out.content = { [res.contentType ?? "application/json"]: res.schema ? { schema: { $ref: `#/components/schemas/${res.schema}` } } : {} };
    }
    if (res.headers) {
      out.headers = Object.fromEntries(Object.entries(res.headers).map(([h, d]) => [h, { description: d, schema: { type: "string" } }]));
    }
    responses[status] = out;
  }

  return {
    operationId: r.operationId,
    summary: r.summary,
    ...(r.description ? { description: r.description } : {}),
    tags: [r.tag],
    ...(r.operationId === "listJobsLegacy" ? { deprecated: true } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(r.body
      ? { requestBody: { required: Boolean(r.bodyRequired), content: { [r.bodyType ?? "application/json"]: { schema: { $ref: `#/components/schemas/${r.body}` } } } } }
      : {}),
    ...(r.csrf ? { security: [{ session: [], csrf: [] }] } : {}),
    responses,
  };
}
