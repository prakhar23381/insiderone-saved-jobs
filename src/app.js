// @ts-check
// Build the HTTP app: middleware order, routes, start and graceful stop.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createContainer } from "./container.js";
import { compose, createContext } from "./http/kernel.js";
import { bodyParser } from "./http/middleware/bodyParser.js";
import { cors } from "./http/middleware/cors.js";
import { csrf } from "./http/middleware/csrf.js";
import { dispatch } from "./http/middleware/dispatch.js";
import { errors } from "./http/middleware/errors.js";
import { IdempotencyCache, idempotency } from "./http/middleware/idempotency.js";
import { TokenBuckets, rateLimit } from "./http/middleware/rateLimit.js";
import { requestContextMiddleware } from "./http/middleware/requestContext.js";
import { respond } from "./http/middleware/respond.js";
import { securityHeaders } from "./http/middleware/securityHeaders.js";
import { session } from "./http/middleware/session.js";
import { buildOpenApi } from "./http/openapi.js";
import { HttpError } from "./http/problem.js";
import { Router } from "./http/router.js";
import { opsRoutes } from "./http/routes/ops.js";
import { jobRoutes } from "./http/routes/v1/jobs.js";
import { savedRoutes } from "./http/routes/v1/saved.js";
import { sessionRoutes } from "./http/routes/v1/session.js";
import { streamRoutes } from "./http/routes/v1/stream.js";
import { buildAssets, staticFiles } from "./http/static.js";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/**
 * @param {{ config: import("./config/index.js").Config, overrides?: import("./container.js").Overrides,
 *           publicDir?: string }} options
 */
export async function createApp({ config, overrides = {}, publicDir }) {
  const container = createContainer(config, overrides);
  const { logger, metrics, deps, undo, signer, ids } = container;
  const state = { ready: false, stopping: false };
  /** @type {Set<import("node:http").ServerResponse>} */
  const sseClients = new Set();
  const assets = await buildAssets(publicDir);

  /** @type {import("./http/routes/spec.js").RouteSpec[]} */
  const routes = [
    ...savedRoutes({ deps, undo }),
    ...streamRoutes({ deps, config, metrics, sseClients }),
    ...jobRoutes({ deps }),
    ...sessionRoutes({ config }),
    ...opsRoutes({
      state,
      metrics,
      openapi: () => openapi,
      checks: () => ({ eventStore: container.store.opened, jobs: container.catalog.all().length, ...container.store.stats() }),
    }),
  ];
  const openapi = buildOpenApi(routes, { version: VERSION });
  /** @type {Router<import("./http/routes/spec.js").RouteSpec>} */
  const router = new Router();
  for (const r of routes) router.add(r.method, r.path, r);

  // Order matters. Outermost first.
  const pipeline = compose([
    requestContextMiddleware({ ids, metrics }), // request id, trace, access log, metrics
    respond, //                                    bytes out: ETag/304, compression
    errors, //                                     anything thrown -> problem+json
    securityHeaders({ production: config.production }),
    cors({ origins: config.corsOrigins }),
    session({ signer, ids, secure: config.cookieSecure }),
    rateLimit({ buckets: new TokenBuckets(config.rateLimit), metrics, trustProxy: config.trustProxy }),
    staticFiles(assets),
    notReadyGuard(state),
    csrf,
    bodyParser({ limit: config.bodyLimitBytes }),
    idempotency({ cache: new IdempotencyCache({ ttlMs: config.idempotencyTtlMs }) }),
    dispatch(router),
  ]);

  const server = createServer((req, res) => {
    const ctx = createContext(req, res, logger);
    pipeline(ctx).catch((err) => {
      logger.error("pipeline crashed", { error: String(err) });
      if (!res.headersSent) res.writeHead(500).end();
      else res.destroy();
    });
  });
  server.headersTimeout = config.timeouts.headersMs;
  server.requestTimeout = config.timeouts.requestMs;
  server.keepAliveTimeout = config.timeouts.keepAliveMs;

  return {
    server,
    container,
    state,
    routes,
    openapi,
    /** @param {number} [port] @param {string} [host] */
    async listen(port = config.port, host = config.host) {
      await container.start();
      await new Promise((resolve) => server.listen(port, host, () => resolve(undefined)));
      state.ready = true;
      const addr = /** @type {import("node:net").AddressInfo} */ (server.address());
      logger.info("listening", { url: `http://${host === "0.0.0.0" ? "localhost" : host}:${addr.port}`, version: VERSION });
      return addr.port;
    },
    /** Stop taking work, finish what is running, save a snapshot, close. */
    async stop() {
      if (state.stopping) return;
      state.stopping = true;
      const closed = new Promise((resolve) => server.close(() => resolve(undefined)));
      for (const res of sseClients) res.end("event: bye\ndata: {}\n\n");
      server.closeIdleConnections();
      const force = setTimeout(() => {
        logger.warn("shutdown timed out, closing open connections");
        server.closeAllConnections();
      }, config.shutdownTimeoutMs);
      force.unref();
      await closed;
      clearTimeout(force);
      await container.stop();
      logger.info("stopped");
    },
  };
}

/**
 * While starting or stopping, API calls get 503 (health checks and static files still work).
 * @param {{ ready: boolean, stopping: boolean }} state @returns {import("./http/kernel.js").Middleware} */
function notReadyGuard(state) {
  return async (ctx, next) => {
    if (ctx.path.startsWith("/api/") && (!state.ready || state.stopping)) {
      throw new HttpError(503, "not_ready", "The server is starting or stopping.", { headers: { "retry-after": "1" } });
    }
    await next();
  };
}
