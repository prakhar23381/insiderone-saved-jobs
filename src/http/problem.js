// @ts-check
// Errors as RFC 9457 problem details (application/problem+json).
// Every problem type has a page at /problems/<code> that explains it.
import { DomainError } from "../domain/errors.js";

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} detail
   * @param {{ headers?: Record<string, string>, extra?: Record<string, unknown> }} [options]
   */
  constructor(status, code, detail, { headers = {}, extra = {} } = {}) {
    super(detail);
    this.status = status;
    this.code = code;
    this.headers = headers;
    this.extra = extra;
  }
}

/** code -> [status, title, what it means] @type {Record<string, [number, string, string]>} */
export const PROBLEMS = {
  invalid_input: [422, "Invalid input", "The request was understood, but some fields break the rules. See errors[]."],
  bad_request: [400, "Bad request", "The request could not be read, for example broken JSON."],
  job_not_found: [404, "Job not found", "There is no job with that id."],
  not_saved: [404, "Job not saved", "That job is not in your saved list."],
  not_found: [404, "Not found", "Nothing lives at this address."],
  method_not_allowed: [405, "Method not allowed", "This address exists, but not for this method. See the Allow header."],
  not_acceptable: [406, "Not acceptable", "None of the formats in your Accept header can be produced."],
  version_conflict: [409, "Version conflict", "The saved list changed while your request ran. Read it again and retry."],
  precondition_failed: [412, "Precondition failed", "If-Match did not match the saved list's current version."],
  undo_expired: [410, "Undo expired", "The undo window has passed."],
  payload_too_large: [413, "Payload too large", "The request body is over the size limit."],
  unsupported_media_type: [415, "Unsupported media type", "Send JSON with the right Content-Type."],
  idempotency_key_reused: [422, "Idempotency key reused", "This Idempotency-Key was used for a different request."],
  idempotency_in_flight: [409, "Request in progress", "A request with this Idempotency-Key is still running."],
  csrf_failed: [403, "CSRF check failed", "Send the X-CSRF-Token header with the value from the csrf cookie."],
  forbidden: [403, "Forbidden", "You may not do this."],
  feature_disabled: [403, "Feature disabled", "This feature is turned off on this server."],
  invalid_token: [400, "Invalid token", "The token is malformed or its signature does not match."],
  rate_limited: [429, "Too many requests", "Slow down. See Retry-After."],
  storage_unavailable: [503, "Storage unavailable", "Saving is failing right now. Nothing was changed. Try again shortly."],
  not_ready: [503, "Not ready", "The server is starting or stopping."],
  internal: [500, "Something went wrong", "An unexpected error. It has been logged with the request id."],
};

/**
 * Turn any error into { status, headers, body }.
 * @param {unknown} err
 * @param {{ instance: string, requestId: string, ifMatchSent?: boolean }} ctx
 */
export function toProblem(err, { instance, requestId, ifMatchSent = false }) {
  /** @type {string} */
  let code = "internal";
  let detail = PROBLEMS.internal[2];
  /** @type {Record<string, unknown>} */
  let extra = {};
  /** @type {Record<string, string>} */
  let headers = {};

  if (err instanceof HttpError) {
    code = err.code;
    detail = err.message;
    extra = err.extra;
    headers = err.headers;
  } else if (err instanceof DomainError) {
    code = err.code === "version_conflict" && ifMatchSent ? "precondition_failed" : err.code;
    detail = err.message;
    extra = err.details;
  } else if (err && typeof err === "object" && /** @type {any} */ (err).code === "storage_unavailable") {
    code = "storage_unavailable";
    headers = { "retry-after": "5" };
  }

  const [status, title] = PROBLEMS[/** @type {keyof typeof PROBLEMS} */ (code)] ?? PROBLEMS.internal;
  return {
    status,
    headers,
    body: { type: `/problems/${code}`, title, status, detail, instance, requestId, ...extra },
  };
}
