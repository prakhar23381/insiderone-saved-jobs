// @ts-check
// Request context that follows async work, so any log line knows which request it belongs to.
import { AsyncLocalStorage } from "node:async_hooks";

/** @typedef {{ reqId: string, traceId: string, spanId: string, parentSpanId?: string, userId?: string }} RequestContext */

/** @type {AsyncLocalStorage<RequestContext>} */
export const requestContext = new AsyncLocalStorage();

export const currentContext = () => requestContext.getStore();

/**
 * Read a W3C traceparent header: 00-<32 hex trace id>-<16 hex parent id>-<2 hex flags>.
 * @param {string | undefined} header
 */
export function parseTraceparent(header) {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(header ?? "");
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return null;
  return { traceId: m[1], parentSpanId: m[2], flags: m[3] };
}

/** @param {string} traceId @param {string} spanId */
export const formatTraceparent = (traceId, spanId) => `00-${traceId}-${spanId}-01`;
