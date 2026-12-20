// @ts-check
import { HttpError } from "../problem.js";

/**
 * Read If-Match. We use the saved list's version as its entity tag: "v<version>".
 * Returns undefined when there is no If-Match or it is "*".
 * @param {import("../kernel.js").Ctx} ctx
 */
export function expectedVersion(ctx) {
  const header = ctx.req.headers["if-match"];
  if (header === undefined || header.trim() === "*") return undefined;
  const m = /^\s*(?:W\/)?"v(\d{1,15})"\s*$/.exec(header);
  if (!m) throw new HttpError(412, "precondition_failed", 'If-Match must look like "v12" (the saved list version).');
  return Number(m[1]);
}

/** @param {import("../kernel.js").Ctx} ctx @param {number} version */
export function setVersion(ctx, version) {
  ctx.set("saved-version", String(version));
}

/** @param {import("../kernel.js").Ctx} ctx @param {number} status @param {unknown} body */
export function send(ctx, status, body) {
  ctx.status = status;
  ctx.body = body;
}
