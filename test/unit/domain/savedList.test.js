import { test } from "node:test";
import assert from "node:assert/strict";
import { InvalidInput, JobNotFound, NotSaved } from "../../../src/domain/errors.js";
import { upcast } from "../../../src/domain/events.js";
import { JobId } from "../../../src/domain/JobId.js";
import { apply, applyAll, decide, emptyState, normaliseTags } from "../../../src/domain/savedList.js";

const now = new Date("2026-01-01T00:00:00.000Z");
const ctx = { jobExists: (id) => ["j1", "j2", "j3"].includes(id), now };
const run = (state, command) => applyAll(state, decide(state, command, ctx));
const savedJ1 = () => run(emptyState(), { type: "SaveJob", jobId: "j1" });

test("saving makes one JobSaved event with empty note and tags", () => {
  const events = decide(emptyState(), { type: "SaveJob", jobId: "j1" }, ctx);
  assert.deepEqual(events, [{ type: "JobSaved", v: 2, jobId: "j1", at: now.toISOString(), data: { note: "", tags: [] } }]);
});

test("saving an unknown job throws JobNotFound", () => {
  assert.throws(() => decide(emptyState(), { type: "SaveJob", jobId: "zz" }, ctx), JobNotFound);
});

test("saving again makes no events, unless note or tags changed", () => {
  const s = savedJ1();
  assert.deepEqual(decide(s, { type: "SaveJob", jobId: "j1" }, ctx), []);
  assert.deepEqual(decide(s, { type: "SaveJob", jobId: "j1", note: "", tags: [] }, ctx), []);
  const events = decide(s, { type: "SaveJob", jobId: "j1", note: "hi", tags: ["a"] }, ctx);
  assert.deepEqual(events.map((e) => e.type), ["NoteEdited", "TagsChanged"]);
});

test("unsaving removes the job and remembers it; unsaving again does nothing", () => {
  const s = run(savedJ1(), { type: "EditNote", jobId: "j1", note: "keep me" });
  const [event] = decide(s, { type: "UnsaveJob", jobId: "j1" }, ctx);
  assert.equal(event.type, "JobUnsaved");
  assert.equal(event.data.previous.note, "keep me");
  const after = apply(s, event);
  assert.equal(after.items.has("j1"), false);
  assert.deepEqual(decide(after, { type: "UnsaveJob", jobId: "j1" }, ctx), []);
});

test("editing a job that is not saved throws NotSaved", () => {
  assert.throws(() => decide(emptyState(), { type: "EditNote", jobId: "j1", note: "x" }, ctx), NotSaved);
  assert.throws(() => decide(emptyState(), { type: "SetTags", jobId: "j1", tags: [] }, ctx), NotSaved);
});

test("the same note or tags make no event", () => {
  const s = run(savedJ1(), { type: "SetTags", jobId: "j1", tags: ["A", " b "] });
  assert.deepEqual(s.items.get("j1").tags, ["a", "b"]);
  assert.deepEqual(decide(s, { type: "SetTags", jobId: "j1", tags: ["a", "b"] }, ctx), []);
  assert.deepEqual(decide(s, { type: "EditNote", jobId: "j1", note: "" }, ctx), []);
});

test("restore puts the entry back as it was, and is a no-op if saved again meanwhile", () => {
  const entry = { savedAt: "2025-12-01T00:00:00.000Z", note: "n", tags: ["t"] };
  const s = run(emptyState(), { type: "RestoreJob", jobId: "j2", entry });
  assert.deepEqual(s.items.get("j2"), entry);
  assert.deepEqual(decide(s, { type: "RestoreJob", jobId: "j2", entry }, ctx), []);
  assert.throws(() => decide(emptyState(), { type: "RestoreJob", jobId: "zz", entry }, ctx), JobNotFound);
});

test("invariants: note length, tag count, tag shape", () => {
  const long = "x".repeat(501);
  assert.throws(() => decide(emptyState(), { type: "SaveJob", jobId: "j1", note: long }, ctx), InvalidInput);
  assert.throws(() => decide(emptyState(), { type: "SaveJob", jobId: "j1", tags: Array(11).fill("a") }, ctx), InvalidInput);
  try {
    decide(emptyState(), { type: "SaveJob", jobId: "j1", tags: ["ok", "not ok!", ""] }, ctx);
    assert.fail("should throw");
  } catch (err) {
    assert.deepEqual(err.details.errors.map((e) => e.path), ["tags/1", "tags/2"]);
  }
  assert.throws(() => decide(emptyState(), { type: "SaveJob", jobId: "j1", tags: "a" }, ctx), InvalidInput);
});

test("an unknown command type is a programming error", () => {
  assert.throws(() => decide(emptyState(), { type: "Nope", jobId: "j1" }, ctx), TypeError);
});

test("apply never mutates, counts versions, and skips unknown or orphan events", () => {
  const s0 = emptyState();
  const s1 = apply(s0, { type: "JobSaved", v: 2, jobId: "j1", at: now.toISOString(), data: { note: "", tags: [] } });
  assert.equal(s0.items.size, 0);
  assert.equal(s1.version, 1);
  const s2 = apply(s1, { type: "FromTheFuture", jobId: "j1" });
  assert.equal(s2.version, 2);
  assert.deepEqual([...s2.items.keys()], ["j1"]);
  const s3 = apply(s2, { type: "NoteEdited", v: 1, jobId: "j9", at: "", data: { note: "x" } });
  assert.equal(s3.items.has("j9"), false);
  const s4 = apply(s3, { type: "TagsChanged", v: 1, jobId: "j9", at: "", data: { tags: ["x"] } });
  assert.equal(s4.items.has("j9"), false);
});

test("upcast lifts JobSaved v1 (no data) to v2", () => {
  const old = { type: "JobSaved", jobId: "j1", at: "2025-01-01T00:00:00.000Z" };
  assert.deepEqual(upcast(old), { ...old, v: 2, data: { note: "", tags: [] } });
  const state = apply(emptyState(), old);
  assert.deepEqual(state.items.get("j1"), { savedAt: old.at, note: "", tags: [] });
  const current = { type: "JobUnsaved", v: 1, jobId: "j1", at: "", data: {} };
  assert.equal(upcast(current), current);
});

test("normaliseTags trims, lower-cases, drops blanks and repeats, keeps order", () => {
  assert.deepEqual(normaliseTags([" B", "a", "b", "", "A "]), ["b", "a"]);
});

test("JobId accepts good ids and rejects the rest", () => {
  const id = new JobId("j-12");
  assert.equal(String(id), "j-12");
  assert.equal(JSON.stringify({ id }), '{"id":"j-12"}');
  assert.ok(id.equals(new JobId("j-12")));
  assert.ok(!id.equals(new JobId("j-13")));
  assert.ok(Object.isFrozen(id));
  for (const bad of ["", "J1", "a/b", "x".repeat(65), 7, null, "j 1"]) assert.throws(() => new JobId(bad), InvalidInput);
});

test("limits are inclusive: the longest note, the most tags and the longest tag are accepted, one more is not", () => {
  const max = (n) => "a".repeat(n);
  const ok = (cmd) => assert.doesNotThrow(() => decide(emptyState(), { type: "SaveJob", jobId: "j1", ...cmd }, ctx));
  const bad = (cmd) => assert.throws(() => decide(emptyState(), { type: "SaveJob", jobId: "j1", ...cmd }, ctx), InvalidInput);
  ok({ note: max(500) });
  bad({ note: max(501) });
  ok({ tags: Array.from({ length: 10 }, (_, i) => `t${i}`) });
  bad({ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) });
  ok({ tags: [max(32)] });
  bad({ tags: [max(33)] });
  bad({ tags: [""] });
});
