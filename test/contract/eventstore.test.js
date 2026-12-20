import { test } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FaultyEventStore } from "../../src/infrastructure/eventstore/FaultyEventStore.js";
import { FileEventStore } from "../../src/infrastructure/eventstore/FileEventStore.js";
import { InMemoryEventStore } from "../../src/infrastructure/eventstore/InMemoryEventStore.js";
import { eventStoreContract } from "../../testkit/eventstoreContract.js";

eventStoreContract(test, "InMemoryEventStore", {
  make: async () => new InMemoryEventStore(),
  reopen: async (old) => {
    const s = new InMemoryEventStore();
    s.commits = old.commits;
    s.snapshot = old.snapshot;
    return s;
  },
});

eventStoreContract(test, "FileEventStore", {
  make: async () => new FileEventStore({ dir: await mkdtemp(join(tmpdir(), "es-")), fsync: true }),
  reopen: async (old) => new FileEventStore({ dir: old.dir, fsync: true }),
});

eventStoreContract(test, "FaultyEventStore (no faults)", {
  make: async () => new FaultyEventStore(new InMemoryEventStore()),
});
