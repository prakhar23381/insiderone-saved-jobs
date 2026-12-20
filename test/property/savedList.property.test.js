// Model-based property test: run random command sequences through the real aggregate and
// through a simple Map model, and check they always agree.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAll, decide, emptyState } from "../../src/domain/savedList.js";
import { SavedListProjection } from "../../src/infrastructure/projections/SavedListProjection.js";
import { array, check, oneOf, record } from "../../testkit/property.js";

const JOBS = ["j1", "j2", "j3", "j4", "nope"];
const command = record({
  type: oneOf(["SaveJob", "UnsaveJob", "EditNote", "SetTags"]),
  jobId: oneOf(JOBS),
  note: oneOf(["", "a", "apply soon"]),
  tags: oneOf([[], ["x"], ["x", "y"], ["Y", "x "]]),
});
const ctx = { jobExists: (id) => id !== "nope", now: new Date("2026-01-01T00:00:00Z") };

/** The model: what a saved list should be, written as plainly as possible. */
function model(commands) {
  const m = new Map();
  for (const c of commands) {
    const exists = c.jobId !== "nope";
    if (c.type === "SaveJob" && exists) {
      if (!m.has(c.jobId)) m.set(c.jobId, { note: c.note, tags: [...new Set(c.tags.map((t) => t.trim().toLowerCase()))] });
      else m.set(c.jobId, { note: c.note, tags: [...new Set(c.tags.map((t) => t.trim().toLowerCase()))] });
    }
    if (c.type === "UnsaveJob") m.delete(c.jobId);
    if (c.type === "EditNote" && m.has(c.jobId)) m.get(c.jobId).note = c.note;
    if (c.type === "SetTags" && m.has(c.jobId)) m.get(c.jobId).tags = [...new Set(c.tags.map((t) => t.trim().toLowerCase()))];
  }
  return m;
}

function real(commands) {
  let state = emptyState();
  const allEvents = [];
  for (const c of commands) {
    try {
      const events = decide(state, c, ctx);
      state = applyAll(state, events);
      allEvents.push(...events);
    } catch {
      // rejected commands change nothing
    }
  }
  return { state, allEvents };
}

test("the aggregate agrees with the model for any command sequence", () => {
  check(array(command, { maxLength: 40 }), (commands) => {
    const expected = model(commands);
    const { state } = real(commands);
    assert.deepEqual([...state.items.keys()].sort(), [...expected.keys()].sort());
    for (const [id, want] of expected) {
      const got = state.items.get(id);
      assert.equal(got.note, want.note, `note of ${id}`);
      assert.deepEqual(got.tags, want.tags, `tags of ${id}`);
    }
  }, { runs: 500 });
});

test("version always equals the number of events, and repeats add none", () => {
  check(array(command, { maxLength: 40 }), (commands) => {
    const { state, allEvents } = real(commands);
    assert.equal(state.version, allEvents.length);
    const again = real([...commands, ...commands.slice(-1)]);
    // Repeating the last command never changes the result.
    assert.deepEqual([...again.state.items], [...state.items]);
  }, { runs: 300 });
});

test("replaying events (with a snapshot round trip at any point) rebuilds the same state", () => {
  check(array(command, { maxLength: 40 }), (commands) => {
    const { state, allEvents } = real(commands);
    const stored = allEvents.map((e, i) => ({ ...e, seq: i + 1, stream: "u", sv: i + 1 }));
    const cut = Math.floor(stored.length / 2);
    const p1 = new SavedListProjection();
    p1.applyEvents(stored.slice(0, cut));
    const p2 = SavedListProjection.fromJSON(JSON.parse(JSON.stringify(p1.toJSON())));
    p2.applyEvents(stored.slice(cut));
    assert.deepEqual([...p2.get("u").items], [...state.items]);
    assert.equal(p2.get("u").version, state.version);
    assert.equal(p2.totalSaved, state.items.size);
  }, { runs: 300 });
});

test("the property harness finds and shrinks a failure", () => {
  // A deliberately false property: "no list has two saved jobs". The shrunk example should be tiny.
  assert.throws(
    () =>
      check(array(command, { maxLength: 40 }), (commands) => real(commands).state.items.size < 2, { runs: 500, seed: 42 }),
    (err) => {
      const json = err.message.slice(err.message.indexOf("["), err.message.lastIndexOf("]") + 1);
      const smallest = JSON.parse(json);
      assert.equal(smallest.length, 2, "shrinks to exactly two saves");
      assert.ok(smallest.every((c) => c.type === "SaveJob"));
      return true;
    },
  );
});
