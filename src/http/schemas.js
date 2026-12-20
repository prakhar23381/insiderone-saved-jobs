// @ts-check
// Every request and response shape, as JSON Schema. Used by the validator and by openapi.js.
import { JOB_ID_PATTERN } from "../domain/JobId.js";
import { LIMITS } from "../domain/limits.js";

const ref = (/** @type {string} */ name) => ({ $ref: `#/components/schemas/${name}` });

const Note = { type: "string", maxLength: LIMITS.noteMaxLength, description: "A private note about the job." };
/** Tags as stored: lower-case. */
const Tags = {
  type: "array",
  maxItems: LIMITS.tagsMax,
  items: { type: "string", minLength: 1, maxLength: LIMITS.tagMaxLength, pattern: LIMITS.tagPattern },
  description: "Short lower-case labels.",
};
/** Tags as sent: any case, spaces around are fine. Stored trimmed, lower-case, without repeats. */
const TagsInput = {
  type: "array",
  maxItems: LIMITS.tagsMax,
  items: { type: "string", minLength: 1, maxLength: LIMITS.tagMaxLength + 8, pattern: "^\\s*[A-Za-z0-9][A-Za-z0-9-]*\\s*$" },
  description: "Short labels of letters, digits and dashes. Stored trimmed, lower-case and without repeats.",
};

export const schemas = {
  JobId: { type: "string", pattern: JOB_ID_PATTERN.source, examples: ["j2"] },
  Job: {
    type: "object",
    required: ["id", "title", "company", "location"],
    properties: {
      id: ref("JobId"),
      title: { type: "string" },
      company: { type: "string" },
      location: { type: "string" },
      stipend: { type: "integer", minimum: 0, description: "Rupees a month." },
    },
    additionalProperties: false,
  },
  SavedJob: {
    type: "object",
    required: ["id", "title", "company", "location", "savedAt", "note", "tags"],
    properties: {
      id: ref("JobId"),
      title: { type: "string" },
      company: { type: "string" },
      location: { type: "string" },
      stipend: { type: "integer", minimum: 0 },
      savedAt: { type: "string", format: "date-time" },
      note: Note,
      tags: Tags,
    },
    additionalProperties: false,
  },
  JobList: {
    type: "object",
    required: ["items", "total"],
    properties: { items: { type: "array", items: ref("Job") }, total: { type: "integer", minimum: 0 } },
    additionalProperties: false,
  },
  SavedPage: {
    type: "object",
    required: ["items", "total", "nextCursor", "version"],
    properties: {
      items: { type: "array", items: ref("SavedJob") },
      total: { type: "integer", minimum: 0 },
      nextCursor: { type: ["string", "null"], description: "Pass as ?cursor= for the next page. Null on the last page." },
      version: { type: "integer", minimum: 0, description: "The saved list's version. Use as If-Match: \"v<version>\"." },
    },
    additionalProperties: false,
  },
  SavedOne: {
    type: "object",
    required: ["item", "version"],
    properties: { item: ref("SavedJob"), version: { type: "integer", minimum: 0 } },
    additionalProperties: false,
  },
  SaveRequest: {
    type: "object",
    properties: { note: Note, tags: TagsInput },
    additionalProperties: false,
  },
  SaveResult: {
    type: "object",
    required: ["id", "saved", "version"],
    properties: { id: ref("JobId"), saved: { const: true }, version: { type: "integer", minimum: 0 } },
    additionalProperties: false,
  },
  PatchRequest: {
    type: "object",
    minProperties: 1,
    properties: { note: Note, tags: TagsInput },
    additionalProperties: false,
  },
  BatchRequest: {
    type: "object",
    required: ["operations"],
    properties: {
      operations: {
        type: "array",
        minItems: 1,
        maxItems: LIMITS.batchMax,
        items: {
          oneOf: [
            { type: "object", required: ["op", "jobId"], properties: { op: { const: "save" }, jobId: ref("JobId"), note: Note, tags: TagsInput }, additionalProperties: false },
            { type: "object", required: ["op", "jobId"], properties: { op: { const: "unsave" }, jobId: ref("JobId") }, additionalProperties: false },
            { type: "object", required: ["op", "jobId", "note"], properties: { op: { const: "note" }, jobId: ref("JobId"), note: Note }, additionalProperties: false },
            { type: "object", required: ["op", "jobId", "tags"], properties: { op: { const: "tags" }, jobId: ref("JobId"), tags: TagsInput }, additionalProperties: false },
          ],
        },
      },
    },
    additionalProperties: false,
  },
  BatchResult: {
    type: "object",
    required: ["applied", "events", "version"],
    properties: {
      applied: { type: "integer", minimum: 0 },
      events: { type: "integer", minimum: 0, description: "Changes actually made (repeats make none)." },
      version: { type: "integer", minimum: 0 },
    },
    additionalProperties: false,
  },
  UndoRequest: {
    type: "object",
    required: ["token"],
    properties: { token: { type: "string", minLength: 1, maxLength: 4096 } },
    additionalProperties: false,
  },
  UndoResult: {
    type: "object",
    required: ["id", "restored", "version"],
    properties: { id: ref("JobId"), restored: { type: "boolean" }, version: { type: "integer", minimum: 0 } },
    additionalProperties: false,
  },
  Session: {
    type: "object",
    required: ["csrfToken", "features"],
    properties: {
      csrfToken: { type: "string", minLength: 32 },
      features: {
        type: "object",
        required: ["notes", "tags", "sse"],
        properties: { notes: { type: "boolean" }, tags: { type: "boolean" }, sse: { type: "boolean" } },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  Health: {
    type: "object",
    required: ["status"],
    properties: { status: { enum: ["ok", "starting", "stopping"] }, checks: { type: "object" } },
  },
  Problem: {
    type: "object",
    required: ["type", "title", "status"],
    properties: {
      type: { type: "string" },
      title: { type: "string" },
      status: { type: "integer", minimum: 400, maximum: 599 },
      detail: { type: "string" },
      instance: { type: "string" },
      requestId: { type: "string" },
      errors: { type: "array", items: { type: "object", required: ["path", "message"], properties: { path: { type: "string" }, message: { type: "string" } } } },
    },
    description: "RFC 9457 problem details. Extra fields depend on the problem type.",
  },
};

/** Query strings. Values arrive as strings; coerceQuery() turns them into these types first. */
export const querySchemas = {
  savedList: {
    type: "object",
    properties: {
      sort: { enum: ["newest", "oldest", "stipend"] },
      tag: { type: "string", maxLength: LIMITS.tagMaxLength, pattern: LIMITS.tagPattern },
      q: { type: "string", maxLength: 100 },
      limit: { type: "integer", minimum: 1, maximum: LIMITS.pageMax },
      cursor: { type: "string", maxLength: 512 },
    },
    additionalProperties: false,
  },
  jobs: {
    type: "object",
    properties: { q: { type: "string", maxLength: 100 } },
    additionalProperties: false,
  },
};

/**
 * Turn query string values into the types the schema asks for (only integers need it here).
 * @param {any} schema @param {URLSearchParams} params
 */
export function coerceQuery(schema, params) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of params) {
    const type = schema.properties?.[k]?.type;
    out[k] = type === "integer" && /^-?\d+$/.test(v) ? Number(v) : v;
  }
  return out;
}
