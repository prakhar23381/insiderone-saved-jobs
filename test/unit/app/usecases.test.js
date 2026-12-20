import { test } from "node:test";
import assert from "node:assert/strict";
import { runBatch } from "../../../src/application/commands/RunBatch.js";
import { saveJob } from "../../../src/application/commands/SaveJob.js";
import { setTags } from "../../../src/application/commands/SetTags.js";
import { editNote } from "../../../src/application/commands/EditNote.js";
import { getSavedJob } from "../../../src/application/queries/GetSavedJob.js";
import { decodeCursor, encodeCursor, listSavedJobs } from "../../../src/application/queries/ListSavedJobs.js";
import { FeatureDisabled, InvalidInput, NotSaved } from "../../../src/domain/errors.js";
import { FixedClock } from "../../../src/infrastructure/clock/FixedClock.js";
import { InMemoryEventStore } from "../../../src/infrastructure/eventstore/InMemoryEventStore.js";
import { JsonJobCatalog } from "../../../src/infrastructure/catalog/JsonJobCatalog.js";
import { SavedListProjection } from "../../../src/infrastructure/projections/SavedListProjection.js";
import { array, check, int } from "../../../testkit/property.js";

async function deps(features = { notes: true, tags: true, sse: true }) {
  const store = new InMemoryEventStore();
  await store.open();
  const projection = new SavedListProjection();
  store.subscribe((e) => projection.applyEvents(e));
  const catalog = new JsonJobCatalog();
  await catalog.load();
  return { store, projection, catalog, clock: new FixedClock(), features };
}

test("save twice: created only the first time; note and tags update", async () => {
  const d = await deps();
  assert.deepEqual(await saveJob(d, { userId: "u", jobId: "j1" }), { created: true, version: 1 });
  assert.deepEqual(await saveJob(d, { userId: "u", jobId: "j1" }), { created: false, version: 1 });
  assert.deepEqual(await saveJob(d, { userId: "u", jobId: "j1", note: "n" }), { created: false, version: 2 });
  await setTags(d, { userId: "u", jobId: "j1", tags: ["x"] });
  await editNote(d, { userId: "u", jobId: "j1", note: "m" });
  assert.deepEqual(getSavedJob(d, { userId: "u", jobId: "j1" }).item.tags, ["x"]);
  assert.throws(() => getSavedJob(d, { userId: "u", jobId: "j2" }), NotSaved);
  await assert.rejects(saveJob(d, { userId: "u", jobId: "BAD" }), InvalidInput);
});

test("feature flags are enforced in the use cases, not only in HTTP", async () => {
  const d = await deps({ notes: false, tags: false, sse: false });
  await assert.rejects(saveJob(d, { userId: "u", jobId: "j1", note: "x" }), FeatureDisabled);
  await assert.rejects(setTags(d, { userId: "u", jobId: "j1", tags: [] }), FeatureDisabled);
  await assert.rejects(runBatch(d, { userId: "u", operations: [{ op: "tags", jobId: "j1", tags: [] }] }), (e) => e instanceof FeatureDisabled && e.details.index === 0);
});

test("a batch is one commit: one version step per event, one store append", async () => {
  const d = await deps();
  let appends = 0;
  d.store.subscribe(() => appends++);
  const r = await runBatch(d, { userId: "u", operations: [{ op: "save", jobId: "j1" }, { op: "save", jobId: "j2" }, { op: "unsave", jobId: "j1" }] });
  assert.deepEqual(r, { version: 3, applied: 3, events: 3 });
  assert.equal(appends, 1);
});

test("paging: any page size visits every saved job exactly once, in order", async () => {
  const d = await deps();
  for (const [i, id] of ["j1", "j2", "j3", "j4", "j5", "j6", "j7", "j8"].entries()) {
    d.clock.advance(1000 * (i + 1));
    await saveJob(d, { userId: "u", jobId: id });
  }
  check(array(int(1, 9), { maxLength: 3 }), (sizes) => {
    for (const limit of sizes.length ? sizes : [3]) {
      for (const sort of ["newest", "oldest", "stipend"]) {
        const seen = [];
        let cursor;
        do {
          const page = listSavedJobs(d, { userId: "u", sort, limit, cursor });
          seen.push(...page.items.map((x) => x.id));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        const all = listSavedJobs(d, { userId: "u", sort, limit: 100 }).items.map((x) => x.id);
        assert.deepEqual(seen, all);
        assert.equal(new Set(seen).size, 8);
      }
    }
  }, { runs: 50 });
});

test("cursors are opaque and tied to their query", () => {
  const c = encodeCursor(5, "newest||");
  assert.equal(decodeCursor(c, "newest||"), 5);
  assert.throws(() => decodeCursor(c, "oldest||"), InvalidInput);
  assert.throws(() => decodeCursor(encodeCursor(-1, "f"), "f"), InvalidInput);
  assert.throws(() => decodeCursor("not-base64-json", "f"), InvalidInput);
});
