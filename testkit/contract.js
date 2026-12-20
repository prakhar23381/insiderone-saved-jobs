// Check a real response against what openapi.json promises for that route and status.
import assert from "node:assert/strict";
import { validate } from "../src/http/validate.js";

/**
 * @param {any} openapi
 * @param {string} method
 * @param {string} pathTemplate e.g. /api/v1/saved/{jobId}
 * @param {{ status: number, headers: Headers, body: unknown }} res
 */
export function assertMatchesSpec(openapi, method, pathTemplate, res) {
  const op = openapi.paths[pathTemplate]?.[method.toLowerCase()];
  assert.ok(op, `${method} ${pathTemplate} is not in the spec`);
  const documented = op.responses[String(res.status)];
  assert.ok(documented, `${method} ${pathTemplate} answered ${res.status}, which the spec does not list`);
  if (!documented.content || res.status === 204) return;
  const type = (res.headers.get("content-type") ?? "").split(";")[0];
  const media = documented.content[type];
  assert.ok(media, `${method} ${pathTemplate} ${res.status}: content-type ${type} is not in the spec`);
  if (!media.schema) return;
  const errors = validate(media.schema, res.body, { root: openapi });
  assert.deepEqual(errors, [], `${method} ${pathTemplate} ${res.status}: body does not match the spec`);
}
