// Crash safety, faults and concurrency for the file event store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jobSaved } from "../../src/domain/events.js";
import { FaultyEventStore } from "../../src/infrastructure/eventstore/FaultyEventStore.js";
import { FileEventStore } from "../../src/infrastructure/eventstore/FileEventStore.js";

const at = new Date("2026-01-01T00:00:00Z");
const tmp = () => mkdtemp(join(tmpdir(), "dur-"));

test("crash consistency: a log cut at ANY byte of its last line opens cleanly with the earlier commits", async () => {
  const dir = await tmp();
  const s = new FileEventStore({ dir, fsync: false });
  await s.open();
  await s.append("u1", [jobSaved("j1", at)], { expectedVersion: 0 });
  await s.append("u1", [jobSaved("j2", at), jobSaved("j3", at)], { expectedVersion: 1 }); // a batch in one line
  await s.close();
  const full = await readFile(join(dir, "events.ndjson"), "utf8");
  const lastLineStart = full.lastIndexOf("\n", full.length - 2) + 1;

  for (let cut = lastLineStart; cut < full.length; cut++) {
    const d = await tmp();
    await writeFile(join(d, "events.ndjson"), full.slice(0, cut));
    const r = new FileEventStore({ dir: d, fsync: false });
    const { events } = await r.open();
    assert.deepEqual(events.map((e) => e.jobId), ["j1"], `cut at byte ${cut}: the torn batch is all gone`);
    // The torn tail is removed, so the next append starts on a clean line.
    await r.append("u1", [jobSaved("j9", at)], { expectedVersion: 1 });
    await r.close();
    const reread = new FileEventStore({ dir: d, fsync: false });
    assert.deepEqual((await reread.open()).events.map((e) => e.jobId), ["j1", "j9"], `cut at byte ${cut}: append after recovery`);
    await reread.close();
  }
});

test("a failed fsync rolls the log back: the failed commit never comes back, and the next append works", async () => {
  const dir = await tmp();
  const s = new FileEventStore({ dir, fsync: true });
  await s.open();
  await s.append("u1", [jobSaved("j1", at)], { expectedVersion: 0 });
  const realDatasync = s.handle.datasync.bind(s.handle);
  s.handle.datasync = async () => {
    throw Object.assign(new Error("EIO: fsync failed"), { code: "EIO" });
  };
  await assert.rejects(s.append("u1", [jobSaved("j2", at)], { expectedVersion: 1 }), /EIO/);
  s.handle.datasync = realDatasync;
  assert.equal(s.versionOf("u1"), 1, "memory unchanged");
  await s.append("u1", [jobSaved("j3", at)], { expectedVersion: 1 });
  await s.close();
  const again = new FileEventStore({ dir });
  assert.deepEqual((await again.open()).events.map((e) => e.jobId), ["j1", "j3"], "the failed commit never comes back");
  await again.close();
});

test("FaultyEventStore: injected disk-full and fsync faults surface as storage_unavailable", async () => {
  const inner = new FileEventStore({ dir: await tmp(), fsync: false });
  const s = new FaultyEventStore(inner, { failOn: (n) => (n === 2 ? "disk-full" : n === 3 ? "fsync" : null), delayMs: 1 });
  await s.open();
  await s.append("u1", [jobSaved("j1", at)], { expectedVersion: 0 });
  await assert.rejects(s.append("u1", [jobSaved("j2", at)], { expectedVersion: 1 }), (e) => e.code === "storage_unavailable" && /ENOSPC/.test(e.message));
  await assert.rejects(s.append("u1", [jobSaved("j2", at)], { expectedVersion: 1 }), /EIO/);
  await s.append("u1", [jobSaved("j2", at)], { expectedVersion: 1 });
  assert.equal(s.versionOf("u1"), 2);
  await s.close();
});

test("concurrency: 500 appends from 20 users at once, no lost updates, versions in order", async () => {
  const s = new FileEventStore({ dir: await tmp(), fsync: false });
  await s.open();
  const users = Array.from({ length: 20 }, (_, i) => `u${i}`);
  // Each user appends 25 times, each append expecting the version its previous one made.
  await Promise.all(
    users.map(async (u) => {
      for (let i = 0; i < 25; i++) await s.append(u, [jobSaved(`j${i}`, at)], { expectedVersion: i });
    }),
  );
  assert.equal(s.stats().lastSeq, 500);
  for (const u of users) assert.equal(s.versionOf(u), 25);
  await s.close();
  const again = new FileEventStore({ dir: s.dir });
  const { events } = await again.open();
  assert.equal(events.length, 500);
  assert.deepEqual(events.map((e) => e.seq), Array.from({ length: 500 }, (_, i) => i + 1));
  for (const u of users) assert.deepEqual(events.filter((e) => e.stream === u).map((e) => e.sv), Array.from({ length: 25 }, (_, i) => i + 1));
  await again.close();
});

test("a broken snapshot is ignored and the full log is replayed; a stale one is dropped", async () => {
  const dir = await tmp();
  const s = new FileEventStore({ dir, fsync: false });
  await s.open();
  await s.append("u1", [jobSaved("j1", at)], { expectedVersion: 0 });
  await s.close();
  await writeFile(join(dir, "snapshot.json"), "{ broken");
  const warnings = [];
  const logger = { warn: (m) => warnings.push(m), info() {}, error() {}, debug() {}, child() { return this; } };
  const r = new FileEventStore({ dir, logger });
  const { snapshot, events } = await r.open();
  assert.equal(snapshot, null);
  assert.equal(events.length, 1);
  assert.match(warnings[0], /snapshot unreadable/);
  await r.close();

  // A snapshot that claims more than the log holds means the log was replaced: trust the log.
  await writeFile(join(dir, "snapshot.json"), JSON.stringify({ lastSeq: 99, lastCommit: 99, versions: { u1: 99 }, state: { stale: true } }));
  const r2 = new FileEventStore({ dir });
  const opened = await r2.open();
  assert.equal(opened.snapshot, null);
  assert.equal(r2.versionOf("u1"), 1);
  await r2.close();
});

test("compaction without a snapshot removes nothing", async () => {
  const s = new FileEventStore({ dir: await tmp(), fsync: false });
  await s.open();
  await s.append("u1", [jobSaved("j1", at)], { expectedVersion: 0 });
  assert.deepEqual(await s.compact(), { removed: 0 });
  await s.close();
});

