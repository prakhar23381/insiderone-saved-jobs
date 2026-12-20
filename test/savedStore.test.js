import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadJobs } from "../lib/jobs.js";
import { addSaved } from "../lib/saved.js";
import { createSavedStore, readSaved, writeSaved } from "../lib/savedStore.js";

let dir;
before(async () => (dir = await mkdtemp(join(tmpdir(), "saved-store-"))));
after(() => rm(dir, { recursive: true, force: true }));

test("a missing file reads as an empty list", async () => {
  assert.deepEqual(await readSaved(join(dir, "missing.json")), []);
});

test("what is written is read back, with no temp file left over", async () => {
  const path = join(dir, "round.json");
  const data = [{ id: "j1", savedAt: "2026-01-01T00:00:00.000Z" }];
  await writeSaved(path, data);
  assert.deepEqual(await readSaved(path), data);
  assert.deepEqual(await readdir(dir).then((f) => f.filter((n) => n.endsWith(".tmp"))), []);
});

test("a file URL works as a path, like the server default", async () => {
  const url = pathToFileURL(join(dir, "url.json"));
  await writeSaved(url, []);
  assert.deepEqual(await readSaved(url), []);
});

test("a broken file reads as an empty list", async (t) => {
  t.mock.method(console, "error", () => {});
  const path = join(dir, "broken.json");
  await writeFile(path, "{ not json");
  assert.deepEqual(await readSaved(path), []);
});

test("changes made at the same time are all kept", async () => {
  const jobs = await loadJobs();
  const store = createSavedStore(join(dir, "busy.json"));
  await Promise.all(jobs.map((j) => store.update((saved) => addSaved(saved, jobs, j.id))));
  const ids = (await store.read()).map((s) => s.id).sort();
  assert.deepEqual(ids, jobs.map((j) => j.id).sort());
});

test("one failed change does not block the next", async () => {
  const store = createSavedStore(join(dir, "fail.json"));
  await assert.rejects(store.update(() => { throw new Error("boom"); }));
  const jobs = await loadJobs();
  const { status } = await store.update((saved) => addSaved(saved, jobs, "j1"));
  assert.equal(status, "added");
});
