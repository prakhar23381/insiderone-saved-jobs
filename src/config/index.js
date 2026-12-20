// @ts-check
// 12-factor config: everything comes from environment variables, is checked once at boot,
// and is frozen. Bad values stop the app with a list of every problem, not just the first.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export class ConfigError extends Error {
  /** @param {string[]} problems */
  constructor(problems) {
    super(`Bad configuration:\n  - ${problems.join("\n  - ")}`);
    this.problems = problems;
  }
}

const LEVELS = ["debug", "info", "warn", "error", "silent"];

/**
 * @typedef {ReturnType<typeof createConfig>} Config
 * @param {Record<string, string | undefined>} env
 */
export function createConfig(env = process.env) {
  /** @type {string[]} */
  const problems = [];

  /** @param {string} name @param {number} fallback @param {number} min @param {number} max */
  const int = (name, fallback, min, max) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) {
      problems.push(`${name} must be a whole number from ${min} to ${max} (got "${raw}")`);
      return fallback;
    }
    return n;
  };
  /** @param {string} name @param {boolean} fallback */
  const bool = (name, fallback) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    if (["1", "true", "yes", "on"].includes(raw.toLowerCase())) return true;
    if (["0", "false", "no", "off"].includes(raw.toLowerCase())) return false;
    problems.push(`${name} must be true or false (got "${raw}")`);
    return fallback;
  };
  /** @param {string} name @param {string[]} allowed @param {string} fallback */
  const oneOf = (name, allowed, fallback) => {
    const raw = env[name] ?? fallback;
    if (!allowed.includes(raw)) problems.push(`${name} must be one of ${allowed.join(", ")} (got "${raw}")`);
    return raw;
  };

  const nodeEnv = oneOf("NODE_ENV", ["development", "production", "test"], "development");
  const production = nodeEnv === "production";

  let sessionSecret = env.SESSION_SECRET ?? "";
  let secretGenerated = false;
  if (!sessionSecret) {
    if (production) problems.push("SESSION_SECRET is required in production (32+ characters)");
    sessionSecret = randomBytes(32).toString("hex");
    secretGenerated = true;
  } else if (sessionSecret.length < 32) {
    problems.push("SESSION_SECRET must be at least 32 characters");
  }

  const corsOrigins = (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    if (!/^https?:\/\/[^/]+$/.test(origin)) problems.push(`CORS_ORIGINS has a bad origin: "${origin}"`);
  }

  const config = {
    env: nodeEnv,
    production,
    host: env.HOST ?? "0.0.0.0",
    port: int("PORT", 3000, 0, 65535),
    dataDir: env.DATA_DIR ?? fileURLToPath(new URL("../../data", import.meta.url)),
    jobsPath: env.JOBS_PATH ?? fileURLToPath(new URL("../../jobs.json", import.meta.url)),
    watchJobs: bool("WATCH_JOBS", !production),
    logLevel: /** @type {"debug"|"info"|"warn"|"error"|"silent"} */ (oneOf("LOG_LEVEL", LEVELS, nodeEnv === "test" ? "silent" : "info")),
    sessionSecret,
    secretGenerated,
    cookieSecure: bool("COOKIE_SECURE", production),
    corsOrigins,
    trustProxy: bool("TRUST_PROXY", false),
    rateLimit: {
      capacity: int("RATE_LIMIT_CAPACITY", 120, 1, 1_000_000),
      refillPerSec: int("RATE_LIMIT_REFILL_PER_SEC", 2, 1, 1_000_000),
    },
    bodyLimitBytes: int("BODY_LIMIT_BYTES", 16 * 1024, 256, 10 * 1024 * 1024),
    snapshotEvery: int("SNAPSHOT_EVERY", 1000, 1, 10_000_000),
    fsync: bool("FSYNC", true),
    eventStore: oneOf("EVENT_STORE", ["file", "memory"], "file"),
    undoTtlMs: int("UNDO_TTL_MS", 10_000, 1000, 86_400_000),
    idempotencyTtlMs: int("IDEMPOTENCY_TTL_MS", 86_400_000, 1000, 7 * 86_400_000),
    shutdownTimeoutMs: int("SHUTDOWN_TIMEOUT_MS", 10_000, 100, 120_000),
    sseHeartbeatMs: int("SSE_HEARTBEAT_MS", 15_000, 100, 300_000),
    timeouts: {
      headersMs: int("HEADERS_TIMEOUT_MS", 10_000, 100, 600_000),
      requestMs: int("REQUEST_TIMEOUT_MS", 30_000, 100, 600_000),
      keepAliveMs: int("KEEP_ALIVE_TIMEOUT_MS", 5_000, 100, 600_000),
    },
    features: {
      notes: bool("FEATURE_NOTES", true),
      tags: bool("FEATURE_TAGS", true),
      sse: bool("FEATURE_SSE", true),
    },
  };

  if (problems.length) throw new ConfigError(problems);
  return deepFreeze(config);
}

/** @template T @param {T} obj @returns {Readonly<T>} */
function deepFreeze(obj) {
  for (const value of Object.values(/** @type {object} */ (obj))) {
    if (value && typeof value === "object") deepFreeze(value);
  }
  return Object.freeze(obj);
}
