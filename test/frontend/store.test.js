import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore, initialState, isSaved, reducer, savedList } from "../../public/assets/store.js";

const job = (id, extra = {}) => ({ id, title: `T${id}`, company: "C", location: "L", stipend: 1, ...extra });
const item = (id, savedAt) => ({ ...job(id), savedAt, note: "", tags: [] });
const run = (actions, state = initialState()) => actions.reduce(reducer, state);

test("optimistic save, then confirm", () => {
  let s = run([{ type: "save/optimistic", job: job("j1"), at: "2026-01-01T00:00:00Z" }]);
  assert.ok(isSaved(s, "j1"));
  assert.equal(s.pending.j1, "save");
  s = reducer(s, { type: "change/confirmed", jobId: "j1", version: 4 });
  assert.deepEqual([s.pending, s.saved.version], [{}, 4]);
});

test("a failed save rolls back", () => {
  const s = run([{ type: "save/optimistic", job: job("j1"), at: "t" }, { type: "change/failed", jobId: "j1" }]);
  assert.ok(!isSaved(s, "j1"));
  assert.deepEqual(s.pending, {});
});

test("a failed remove or edit puts the old item back", () => {
  const loaded = run([{ type: "saved/loaded", items: [{ ...item("j1", "a"), note: "old" }], version: 1 }]);
  const removed = run([{ type: "remove/optimistic", jobId: "j1" }], loaded);
  assert.ok(!isSaved(removed, "j1"));
  assert.equal(reducer(removed, { type: "change/failed", jobId: "j1" }).saved.items.j1.note, "old");
  const edited = run([{ type: "edit/optimistic", jobId: "j1", patch: { note: "new" } }], loaded);
  assert.equal(edited.saved.items.j1.note, "new");
  assert.equal(reducer(edited, { type: "change/failed", jobId: "j1" }).saved.items.j1.note, "old");
  assert.equal(reducer(loaded, { type: "remove/optimistic", jobId: "nope" }), loaded, "no-op returns the same state");
  assert.equal(reducer(loaded, { type: "edit/optimistic", jobId: "nope", patch: {} }), loaded);
});

test("a reload during a pending change keeps the optimistic view", () => {
  let s = run([{ type: "saved/loaded", items: [item("j1", "a"), item("j2", "b")], version: 2 }]);
  s = run([{ type: "remove/optimistic", jobId: "j1" }, { type: "save/optimistic", job: job("j3"), at: "c" }], s);
  s = reducer(s, { type: "saved/loaded", items: [item("j1", "a"), item("j2", "b")], version: 2 });
  assert.deepEqual(Object.keys(s.saved.items).sort(), ["j2", "j3"]);
});

test("queued offline changes stay visible and are counted", () => {
  const s = run([{ type: "save/optimistic", job: job("j1"), at: "t" }, { type: "change/queued", jobId: "j1" }]);
  assert.ok(isSaved(s, "j1"));
  assert.deepEqual([s.pending, s.queued], [{}, 1]);
  assert.equal(reducer(s, { type: "queue/size", size: 0 }).queued, 0);
});

test("stale search results are ignored", () => {
  const s = run([{ type: "query/changed", query: "new" }, { type: "jobs/loaded", query: "old", jobs: [job("x")] }]);
  assert.deepEqual(s.jobs, []);
  assert.equal(run([{ type: "jobs/loaded", query: "new", jobs: [job("y")] }], s).jobs.length, 1);
});

test("toasts keep the last four; misc UI actions", () => {
  let s = initialState();
  for (let i = 0; i < 6; i++) s = reducer(s, { type: "toast/push", text: `t${i}` });
  assert.deepEqual(s.toasts.map((t) => t.text), ["t2", "t3", "t4", "t5"]);
  s = reducer(s, { type: "toast/dismiss", id: s.toasts[0].id });
  assert.equal(s.toasts.length, 3);
  s = run([{ type: "net/offline" }, { type: "theme/set", theme: "dark" }, { type: "locale/set", locale: "hi" }, { type: "shortcuts/toggle" }, { type: "session/loaded", features: { notes: false, tags: true, sse: true } }], s);
  assert.deepEqual([s.online, s.theme, s.locale, s.shortcutsOpen, s.features.notes], [false, "dark", "hi", true, false]);
  s = run([{ type: "net/online" }, { type: "shortcuts/toggle", open: false }], s);
  assert.deepEqual([s.online, s.shortcutsOpen], [true, false]);
  assert.equal(reducer(s, { type: "unknown" }), s);
});

test("savedList sorts newest first", () => {
  const s = run([{ type: "saved/loaded", items: [item("a", "2026-01-01"), item("b", "2026-02-01"), item("c", "2026-02-01")], version: 3 }]);
  assert.deepEqual(savedList(s).map((i) => i.id), ["b", "c", "a"]);
});

test("store: subscribers, no notify on no-op, and time travel in debug", () => {
  const store = createStore(reducer, initialState(), { debug: true });
  const seen = [];
  const off = store.subscribe((_s, a) => seen.push(a.type));
  store.dispatch({ type: "theme/set", theme: "dark" });
  store.dispatch({ type: "unknown" });
  store.dispatch({ type: "theme/set", theme: "light" });
  assert.deepEqual(seen, ["theme/set", "theme/set"]);
  store.jump(1);
  assert.equal(store.getState().theme, "dark");
  assert.equal(seen.at(-1), "@@jump");
  assert.equal(store.history.length, 3);
  off();
  const plain = createStore(reducer, initialState());
  plain.jump(0);
  assert.equal(plain.history.length, 0);
});
