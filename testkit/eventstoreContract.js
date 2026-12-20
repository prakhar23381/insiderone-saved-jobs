// The contract every event store adapter must meet. Run by test/contract/eventstore.test.js
// against each adapter, so a new adapter only needs a factory to be tested fully.
import assert from "node:assert/strict";
import { VersionConflict } from "../src/domain/errors.js";
import { jobSaved, jobUnsaved } from "../src/domain/events.js";

const at = new Date("2026-01-01T00:00:00Z");
const saved = (id) => jobSaved(id, at);

/**
 * @param {import("node:test").test} test
 * @param {string} name
 * @param {{ make: () => Promise<any>, reopen?: (store: any) => Promise<any> }} factory
 *   reopen: for durable stores, make a fresh store over the same storage.
 */
export function eventStoreContract(test, name, { make, reopen }) {
  test(`${name}: append gives sequence numbers and stream versions`, async () => {
    const s = await make();
    await s.open();
    const a = await s.append("u1", [saved("j1"), saved("j2")], { expectedVersion: 0 });
    const b = await s.append("u2", [saved("j1")], { expectedVersion: 0 });
    assert.deepEqual(a.map((e) => [e.seq, e.stream, e.sv]), [[1, "u1", 1], [2, "u1", 2]]);
    assert.deepEqual(b.map((e) => [e.seq, e.sv]), [[3, 1]]);
    assert.equal(s.versionOf("u1"), 2);
    assert.equal(s.versionOf("nobody"), 0);
    assert.deepEqual(s.stats(), { lastSeq: 3, streams: 2, appendsSinceSnapshot: 2 });
    await s.close();
  });

  test(`${name}: a wrong expectedVersion is refused and changes nothing`, async () => {
    const s = await make();
    await s.open();
    await s.append("u1", [saved("j1")], { expectedVersion: 0 });
    await assert.rejects(s.append("u1", [saved("j2")], { expectedVersion: 0 }), VersionConflict);
    assert.equal(s.versionOf("u1"), 1);
    assert.deepEqual(await s.append("u1", [], { expectedVersion: 1 }), []);
    await s.close();
  });

  test(`${name}: subscribers see each commit once, in order`, async () => {
    const s = await make();
    await s.open();
    const seen = [];
    const off = s.subscribe((events) => seen.push(events.map((e) => e.seq)));
    await s.append("u1", [saved("j1"), saved("j2")], { expectedVersion: 0 });
    await s.append("u1", [jobUnsaved("j1", at, { savedAt: at.toISOString(), note: "", tags: [] })], { expectedVersion: 2 });
    off();
    await s.append("u1", [saved("j3")], { expectedVersion: 3 });
    assert.deepEqual(seen, [[1, 2], [3]]);
    await s.close();
  });

  test(`${name}: appends at the same time are serialised, never lost`, async () => {
    const s = await make();
    await s.open();
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => s.append(`u${i % 4}`, [saved("j1")], { expectedVersion: 0 })));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 4, "one per stream wins");
    assert.ok(results.filter((r) => r.status === "rejected").every((r) => r.reason instanceof VersionConflict));
    assert.equal(s.stats().lastSeq, 4);
    await s.close();
  });

  test(`${name}: refuses appends before open`, async () => {
    const s = await make();
    await assert.rejects(s.append("u1", [saved("j1")], { expectedVersion: 0 }), /not open/);
  });

  if (!reopen) return;

  test(`${name}: everything survives a reopen`, async () => {
    const s = await make();
    await s.open();
    await s.append("u1", [saved("j1"), saved("j2")], { expectedVersion: 0 });
    await s.append("u2", [saved("j3")], { expectedVersion: 0 });
    await s.close();
    const again = await reopen(s);
    const { snapshot, events } = await again.open();
    assert.equal(snapshot, null);
    assert.deepEqual(events.map((e) => [e.seq, e.stream, e.jobId]), [[1, "u1", "j1"], [2, "u1", "j2"], [3, "u2", "j3"]]);
    assert.equal(again.versionOf("u1"), 2);
    await again.append("u1", [saved("j4")], { expectedVersion: 2 });
    assert.equal(again.stats().lastSeq, 4);
    await again.close();
  });

  test(`${name}: snapshot + compaction keep the same history`, async () => {
    const s = await make();
    await s.open();
    await s.append("u1", [saved("j1")], { expectedVersion: 0 });
    await s.append("u1", [saved("j2")], { expectedVersion: 1 });
    await s.saveSnapshot({ marker: "state-at-2" });
    await s.append("u1", [saved("j3")], { expectedVersion: 2 });
    assert.deepEqual(await s.compact(), { removed: 2 });
    await s.close();
    const again = await reopen(s);
    const { snapshot, events } = await again.open();
    assert.deepEqual(snapshot, { marker: "state-at-2" });
    assert.deepEqual(events.map((e) => e.jobId), ["j3"]);
    assert.equal(again.versionOf("u1"), 3);
    assert.equal(again.stats().lastSeq, 3);
    await again.close();
  });
}
