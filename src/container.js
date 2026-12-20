// @ts-check
// The composition root: the one place that picks adapters and wires them into the use cases.
// Tests pass overrides (an in-memory store, a fixed clock) instead of patching modules.
import { JsonJobCatalog } from "./infrastructure/catalog/JsonJobCatalog.js";
import { SystemClock } from "./infrastructure/clock/SystemClock.js";
import { FileEventStore } from "./infrastructure/eventstore/FileEventStore.js";
import { InMemoryEventStore } from "./infrastructure/eventstore/InMemoryEventStore.js";
import { cryptoIds } from "./infrastructure/ids.js";
import { SavedListProjection } from "./infrastructure/projections/SavedListProjection.js";
import { createSigner } from "./infrastructure/security/signing.js";
import { createUndoTokens } from "./infrastructure/security/undoTokens.js";
import { createLogger } from "./observability/logger.js";
import { createAppMetrics } from "./observability/metrics.js";

/**
 * @typedef {object} Overrides
 * @property {import("./infrastructure/eventstore/BaseEventStore.js").BaseEventStore} [store]
 * @property {import("./application/ports/Clock.js").Clock} [clock]
 * @property {import("./application/ports/IdGenerator.js").IdGenerator} [ids]
 * @property {import("./application/ports/Logger.js").Logger} [logger]
 * @property {import("./application/ports/JobCatalog.js").JobCatalog} [catalog]
 */

/** @param {import("./config/index.js").Config} config @param {Overrides} [overrides] */
export function createContainer(config, overrides = {}) {
  const logger = overrides.logger ?? createLogger({ level: config.logLevel });
  const metrics = createAppMetrics();
  const clock = overrides.clock ?? SystemClock;
  const ids = overrides.ids ?? cryptoIds;
  const store =
    overrides.store ??
    (config.eventStore === "memory"
      ? new InMemoryEventStore()
      : new FileEventStore({ dir: config.dataDir, fsync: config.fsync, logger: logger.child({ component: "eventstore" }) }));
  const catalog = overrides.catalog ?? new JsonJobCatalog({ path: config.jobsPath, watch: config.watchJobs, logger });
  const signer = createSigner(config.sessionSecret);
  const undo = createUndoTokens(signer, { ttlMs: config.undoTtlMs });

  // The projection is replaced on start(), so deps reads it through a getter.
  let projection = new SavedListProjection();
  metrics.savedJobs = metrics.registry.gauge("saved_jobs_total", "Saved jobs across all users", () => projection.totalSaved);
  metrics.registry.gauge("saved_list_users", "Users with a saved list", () => projection.users());
  metrics.registry.gauge("eventstore_last_seq", "Sequence number of the last event", () => store.stats().lastSeq);

  /** The port the use cases see: the store, with every append timed. */
  /** @type {import("./application/ports/EventStore.js").EventStore} */
  const timedStore = {
    open: () => store.open(),
    append: async (stream, events, opts) => {
      const stop = metrics.appendDuration.startTimer();
      try {
        return await store.append(stream, events, opts);
      } finally {
        stop();
      }
    },
    versionOf: (stream) => store.versionOf(stream),
    subscribe: (fn) => store.subscribe(fn),
    saveSnapshot: (s) => store.saveSnapshot(s),
    compact: () => store.compact(),
    stats: () => store.stats(),
    close: () => store.close(),
  };

  /** @type {import("./application/deps.js").Deps} */
  const deps = {
    store: timedStore,
    get projection() {
      return projection;
    },
    catalog,
    clock,
    features: config.features,
  };

  return {
    config,
    logger,
    metrics,
    ids,
    store,
    catalog,
    signer,
    undo,
    deps,
    get projection() {
      return projection;
    },

    /** Load the jobs, replay the log, and start following new events. */
    async start() {
      const t0 = performance.now();
      await catalog.load();
      const { snapshot, events } = await store.open();
      projection = snapshot ? SavedListProjection.fromJSON(snapshot) : new SavedListProjection();
      projection.applyEvents(events);
      store.subscribe((stored) => {
        projection.applyEvents(stored);
        for (const e of stored) metrics.eventsTotal.inc({ type: e.type });
        if (store.stats().appendsSinceSnapshot >= config.snapshotEvery) {
          store.saveSnapshot(projection.toJSON()).catch((err) => logger.error("snapshot failed", { error: String(err) }));
        }
      });
      logger.info("event log replayed", {
        fromSnapshot: Boolean(snapshot),
        events: events.length,
        users: projection.users(),
        ms: Math.round(performance.now() - t0),
      });
    },

    async stop() {
      try {
        if (store.opened) await store.saveSnapshot(projection.toJSON());
      } catch (err) {
        logger.error("final snapshot failed", { error: String(err) });
      }
      await store.close();
      catalog.close();
    },
  };
}

/** @typedef {ReturnType<typeof createContainer>} Container */
