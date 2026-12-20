// @ts-check
// Read a user's saved jobs: filter, sort, and page through them with an opaque cursor.
import { InvalidInput } from "../../domain/errors.js";
import { LIMITS } from "../../domain/limits.js";
import { searchJobs } from "../../../lib/jobs.js";

/** @typedef {"newest" | "oldest" | "stipend"} Sort */

/**
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, sort?: Sort, tag?: string, q?: string, limit?: number, cursor?: string }} input
 */
export function listSavedJobs(deps, { userId, sort = "newest", tag, q, limit = LIMITS.pageDefault, cursor }) {
  const state = deps.projection.get(userId);
  const fingerprint = `${sort}|${tag ?? ""}|${q ?? ""}`;
  const offset = cursor ? decodeCursor(cursor, fingerprint) : 0;

  let items = [...state.items].flatMap(([jobId, entry]) => {
    const job = deps.catalog.get(jobId);
    return job ? [{ ...job, ...entry }] : []; // a job taken down drops out quietly
  });
  if (tag) items = items.filter((i) => i.tags.includes(tag.toLowerCase()));
  if (q) items = /** @type {typeof items} */ (searchJobs(items, q));
  items.sort(COMPARE[sort]);

  const page = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? encodeCursor(offset + limit, fingerprint) : null;
  return { items: page, total: items.length, nextCursor: next, version: state.version };
}

/** @type {Record<Sort, (a: any, b: any) => number>} */
const COMPARE = {
  newest: (a, b) => b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id),
  oldest: (a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id),
  stipend: (a, b) => (b.stipend ?? -1) - (a.stipend ?? -1) || a.id.localeCompare(b.id),
};

/** @param {number} offset @param {string} fingerprint */
export function encodeCursor(offset, fingerprint) {
  return Buffer.from(JSON.stringify({ o: offset, f: fingerprint })).toString("base64url");
}

/** @param {string} cursor @param {string} fingerprint */
export function decodeCursor(cursor, fingerprint) {
  try {
    const { o, f } = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (f === fingerprint && Number.isInteger(o) && o >= 0) return o;
  } catch {
    // fall through
  }
  throw new InvalidInput("The cursor is not valid for this query", [{ path: "cursor", message: "start again without it" }]);
}
