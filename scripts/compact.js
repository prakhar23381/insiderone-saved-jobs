// Offline compaction: take a fresh snapshot, then drop the log lines it covers.
// Stop the server first (two writers on one log is never safe). Back up DATA_DIR before.
//
//   DATA_DIR=./data node scripts/compact.js
import { createConfig } from "../src/config/index.js";
import { FileEventStore } from "../src/infrastructure/eventstore/FileEventStore.js";
import { SavedListProjection } from "../src/infrastructure/projections/SavedListProjection.js";

const config = createConfig({ ...process.env, NODE_ENV: "development" });
const store = new FileEventStore({ dir: config.dataDir });
const { snapshot, events } = await store.open();
const projection = snapshot ? SavedListProjection.fromJSON(snapshot) : new SavedListProjection();
projection.applyEvents(events);
await store.saveSnapshot(projection.toJSON());
const { removed } = await store.compact();
await store.close();
console.log(`compacted ${config.dataDir}: removed ${removed} commits, ${projection.users()} users, ${projection.totalSaved} saved jobs`);
