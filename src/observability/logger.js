// @ts-check
// Structured logs: one JSON object per line, with the request id added automatically.
// Anything that looks like a secret is replaced before it is written.
import { currentContext } from "./context.js";

const ORDER = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const SECRET_KEYS = /^(authorization|cookie|set-cookie|password|secret|token|session.*|csrf.*|x-csrf-token)$/i;

/**
 * @param {{ level?: keyof typeof ORDER, write?: (line: string) => void, base?: Record<string, unknown> }} [options]
 * @returns {import("../application/ports/Logger.js").Logger}
 */
export function createLogger({ level = "info", write = (line) => process.stdout.write(line + "\n"), base = {} } = {}) {
  const min = ORDER[level];
  /** @param {keyof typeof ORDER} lvl */
  const at = (lvl) => (/** @type {string} */ msg, /** @type {Record<string, unknown>} */ fields = {}) => {
    if (ORDER[lvl] < min) return;
    const ctx = currentContext();
    const record = {
      ts: new Date().toISOString(),
      level: lvl,
      msg,
      ...(ctx ? { reqId: ctx.reqId, traceId: ctx.traceId } : {}),
      ...base,
      ...redact(fields),
    };
    write(JSON.stringify(record));
  };
  return {
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: (fields) => createLogger({ level, write, base: { ...base, ...fields } }),
  };
}

/** @param {unknown} value @param {number} depth @returns {any} */
export function redact(value, depth = 0) {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[redacted]" : redact(v, depth + 1)]),
  );
}
