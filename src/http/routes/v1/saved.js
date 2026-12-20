// @ts-check
// /api/v1/saved: the saved jobs API.
import { editNote } from "../../../application/commands/EditNote.js";
import { restoreJob } from "../../../application/commands/RestoreJob.js";
import { runBatch } from "../../../application/commands/RunBatch.js";
import { saveJob } from "../../../application/commands/SaveJob.js";
import { setTags } from "../../../application/commands/SetTags.js";
import { unsaveJob } from "../../../application/commands/UnsaveJob.js";
import { getSavedJob } from "../../../application/queries/GetSavedJob.js";
import { listSavedJobs } from "../../../application/queries/ListSavedJobs.js";
import { LIMITS } from "../../../domain/limits.js";
import { HttpError } from "../../problem.js";
import { querySchemas } from "../../schemas.js";
import { expectedVersion, send, setVersion } from "../helpers.js";
import { route } from "../spec.js";

const P = "/api/v1/saved";
const VERSION_HEADER = { "Saved-Version": "The saved list's version after this request." };
const COMMON_ERRORS = {
  403: { description: "CSRF check failed, or a feature is turned off.", schema: "Problem", contentType: "application/problem+json" },
  412: { description: "If-Match did not match.", schema: "Problem", contentType: "application/problem+json" },
  422: { description: "Invalid input.", schema: "Problem", contentType: "application/problem+json" },
  429: { description: "Rate limited.", schema: "Problem", contentType: "application/problem+json" },
  503: { description: "Storage unavailable; nothing changed.", schema: "Problem", contentType: "application/problem+json" },
};

/**
 * @param {{ deps: import("../../../application/deps.js").Deps,
 *           undo: ReturnType<typeof import("../../../infrastructure/security/undoTokens.js").createUndoTokens> }} app
 */
export function savedRoutes({ deps, undo }) {
  const user = (/** @type {import("../../kernel.js").Ctx} */ ctx) => /** @type {string} */ (ctx.state.userId);

  return [
    route({
      method: "GET",
      path: P,
      operationId: "listSaved",
      summary: "List saved jobs",
      description: "Filter by tag or text, sort, and page with an opaque cursor. Send Accept: text/csv for a CSV export of every match.",
      tag: "Saved jobs",
      query: querySchemas.savedList,
      responses: {
        200: { description: "A page of saved jobs (or CSV).", schema: "SavedPage", headers: { ...VERSION_HEADER, Link: "rel=next for the next page" } },
        406: { description: "Accept names no format we can send.", schema: "Problem", contentType: "application/problem+json" },
        422: COMMON_ERRORS[422],
      },
      handler(ctx) {
        const q = ctx.state.query;
        const format = negotiate(String(ctx.req.headers.accept ?? "*/*"));
        if (!format) throw new HttpError(406, "not_acceptable", "Ask for application/json or text/csv.");
        ctx.append("vary", "Accept");
        if (format === "csv") {
          const all = listSavedJobs(deps, { userId: user(ctx), ...q, limit: Number.MAX_SAFE_INTEGER, cursor: undefined });
          setVersion(ctx, all.version);
          ctx.set("content-type", "text/csv; charset=utf-8");
          ctx.set("content-disposition", 'attachment; filename="saved-jobs.csv"');
          return send(ctx, 200, toCsv(all.items));
        }
        const page = listSavedJobs(deps, { userId: user(ctx), ...q });
        setVersion(ctx, page.version);
        if (page.nextCursor) {
          const next = new URL(ctx.url);
          next.searchParams.set("cursor", page.nextCursor);
          ctx.set("link", `<${next.pathname}${next.search}>; rel="next"`);
        }
        send(ctx, 200, page);
      },
    }),

    route({
      method: "GET",
      path: `${P}/:jobId`,
      operationId: "getSaved",
      summary: "Get one saved job",
      tag: "Saved jobs",
      responses: {
        200: { description: "The saved job.", schema: "SavedOne", headers: VERSION_HEADER },
        404: { description: "Not saved, or no such job.", schema: "Problem", contentType: "application/problem+json" },
        422: COMMON_ERRORS[422],
      },
      handler(ctx) {
        const result = getSavedJob(deps, { userId: user(ctx), jobId: ctx.params.jobId });
        setVersion(ctx, result.version);
        send(ctx, 200, result);
      },
    }),

    route({
      method: "PUT",
      path: `${P}/:jobId`,
      operationId: "saveJob",
      summary: "Save a job",
      description: "Safe to repeat. A note and tags may be sent; on a job already saved they replace the old ones.",
      tag: "Saved jobs",
      body: "SaveRequest",
      ifMatch: true,
      csrf: true,
      responses: {
        201: { description: "Saved.", schema: "SaveResult", headers: VERSION_HEADER },
        200: { description: "It was already saved (note or tags updated if sent).", schema: "SaveResult", headers: VERSION_HEADER },
        404: { description: "No such job.", schema: "Problem", contentType: "application/problem+json" },
        ...COMMON_ERRORS,
      },
      async handler(ctx) {
        const input = /** @type {{ note?: string, tags?: string[] } | undefined} */ (ctx.input) ?? {};
        const r = await saveJob(deps, { userId: user(ctx), jobId: ctx.params.jobId, ...input, expectedVersion: expectedVersion(ctx) });
        setVersion(ctx, r.version);
        ctx.set("etag", `"v${r.version}"`);
        if (r.created) ctx.set("location", `${P}/${encodeURIComponent(ctx.params.jobId)}`);
        send(ctx, r.created ? 201 : 200, { id: ctx.params.jobId, saved: true, version: r.version });
      },
    }),

    route({
      method: "PATCH",
      path: `${P}/:jobId`,
      operationId: "patchSaved",
      summary: "Change a saved job's note or tags",
      description: "JSON Merge Patch (RFC 7396). Send only the fields to change.",
      tag: "Saved jobs",
      body: "PatchRequest",
      bodyRequired: true,
      bodyType: "application/merge-patch+json",
      ifMatch: true,
      csrf: true,
      responses: {
        200: { description: "Changed.", schema: "SavedOne", headers: VERSION_HEADER },
        404: { description: "Not saved.", schema: "Problem", contentType: "application/problem+json" },
        ...COMMON_ERRORS,
      },
      async handler(ctx) {
        const patch = /** @type {{ note?: string, tags?: string[] }} */ (ctx.input);
        const userId = user(ctx);
        const jobId = ctx.params.jobId;
        // Both changes in one commit, so they happen together or not at all.
        /** @type {import("../../../application/commands/RunBatch.js").Operation[]} */
        const operations = [];
        if (patch.note !== undefined) operations.push({ op: "note", jobId, note: patch.note });
        if (patch.tags !== undefined) operations.push({ op: "tags", jobId, tags: patch.tags });
        if (operations.length === 1 && patch.note !== undefined) await editNote(deps, { userId, jobId, note: patch.note, expectedVersion: expectedVersion(ctx) });
        else if (operations.length === 1 && patch.tags !== undefined) await setTags(deps, { userId, jobId, tags: patch.tags, expectedVersion: expectedVersion(ctx) });
        else await runBatch(deps, { userId, operations, expectedVersion: expectedVersion(ctx) });
        const result = getSavedJob(deps, { userId, jobId });
        setVersion(ctx, result.version);
        ctx.set("etag", `"v${result.version}"`);
        send(ctx, 200, result);
      },
    }),

    route({
      method: "DELETE",
      path: `${P}/:jobId`,
      operationId: "unsaveJob",
      summary: "Remove a saved job",
      description: "Safe to repeat. When something was removed, the Undo-Token header can bring it back for a short time.",
      tag: "Saved jobs",
      ifMatch: true,
      csrf: true,
      responses: {
        204: { description: "Removed (or was not saved).", headers: { ...VERSION_HEADER, "Undo-Token": "Pass to POST /api/v1/saved/undo." } },
        ...COMMON_ERRORS,
      },
      async handler(ctx) {
        const userId = user(ctx);
        const jobId = ctx.params.jobId;
        const r = await unsaveJob(deps, { userId, jobId, expectedVersion: expectedVersion(ctx) });
        setVersion(ctx, r.version);
        ctx.set("etag", `"v${r.version}"`);
        if (r.removed) ctx.set("undo-token", undo.issue({ userId, jobId, entry: r.removed, now: deps.clock.now() }));
        ctx.status = 204;
      },
    }),

    route({
      method: "POST",
      path: `${P}:batch`,
      operationId: "batchSaved",
      summary: "Several changes at once",
      description: `Up to ${LIMITS.batchMax} operations, applied all together or not at all. On failure, the problem's index says which operation failed. Send Idempotency-Key to retry safely.`,
      tag: "Saved jobs",
      body: "BatchRequest",
      bodyRequired: true,
      ifMatch: true,
      idempotencyKey: true,
      csrf: true,
      responses: {
        200: { description: "All applied.", schema: "BatchResult", headers: VERSION_HEADER },
        404: { description: "A job in the batch does not exist or is not saved.", schema: "Problem", contentType: "application/problem+json" },
        409: { description: "The same Idempotency-Key is still running.", schema: "Problem", contentType: "application/problem+json" },
        ...COMMON_ERRORS,
      },
      async handler(ctx) {
        const { operations } = /** @type {{ operations: any[] }} */ (ctx.input);
        const r = await runBatch(deps, { userId: user(ctx), operations, expectedVersion: expectedVersion(ctx) });
        setVersion(ctx, r.version);
        ctx.set("etag", `"v${r.version}"`);
        send(ctx, 200, r);
      },
    }),

    route({
      method: "POST",
      path: `${P}/undo`,
      operationId: "undoUnsave",
      summary: "Undo a remove",
      tag: "Saved jobs",
      body: "UndoRequest",
      bodyRequired: true,
      idempotencyKey: true,
      csrf: true,
      responses: {
        200: { description: "Put back (restored: false if it was already saved again).", schema: "UndoResult", headers: VERSION_HEADER },
        400: { description: "The token is not valid.", schema: "Problem", contentType: "application/problem+json" },
        410: { description: "The undo window has passed.", schema: "Problem", contentType: "application/problem+json" },
        ...COMMON_ERRORS,
      },
      async handler(ctx) {
        const userId = user(ctx);
        const result = undo.redeem(/** @type {{ token: string }} */ (ctx.input).token, { userId, now: deps.clock.now() });
        if (!result.ok) {
          if (result.reason === "expired") throw new HttpError(410, "undo_expired", "The undo window has passed.");
          if (result.reason === "other_user") throw new HttpError(403, "forbidden", "This undo token belongs to someone else.");
          throw new HttpError(400, "invalid_token", "This undo token is not valid.");
        }
        const r = await restoreJob(deps, { userId, jobId: result.jobId, entry: result.entry });
        setVersion(ctx, r.version);
        send(ctx, 200, { id: result.jobId, restored: r.restored, version: r.version });
      },
    }),
  ];
}

/** @param {string} accept @returns {"json" | "csv" | null} */
export function negotiate(accept) {
  const ranges = accept
    .split(",")
    .map((part, i) => {
      const [type, ...params] = part.trim().toLowerCase().split(";");
      const q = Number(params.map((p) => p.trim()).find((p) => p.startsWith("q="))?.slice(2) ?? 1);
      return { type: type.trim(), q: Number.isFinite(q) ? q : 0, i };
    })
    .filter((r) => r.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { type } of ranges) {
    if (type === "application/json" || type === "application/*" || type === "*/*") return "json";
    if (type === "text/csv" || type === "text/*") return "csv";
  }
  return null;
}

/** @param {Array<Record<string, any>>} items */
export function toCsv(items) {
  const cols = ["id", "title", "company", "location", "stipend", "savedAt", "note", "tags"];
  const cell = (/** @type {unknown} */ v) => {
    let s = Array.isArray(v) ? v.join(" ") : String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...items.map((it) => cols.map((c) => cell(it[c])).join(","))].join("\r\n") + "\r\n";
}
