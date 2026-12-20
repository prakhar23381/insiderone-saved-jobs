import { test } from "node:test";
import assert from "node:assert/strict";
import { createController } from "../../public/assets/controller.js";
import { memoryQueue } from "../../public/assets/offline.js";
import { createStore, initialState, isSaved, reducer } from "../../public/assets/store.js";

const jobs = [{ id: "j1", title: "One", company: "C", location: "L", stipend: 1 }, { id: "j2", title: "Two", company: "C", location: "L" }];

function setup(apiOverrides = {}, state = {}) {
  const store = createStore(reducer, { ...initialState(), ...state });
  const calls = [];
  const announced = [];
  const server = new Map();
  const api = {
    session: async () => ({ csrfToken: "x", features: { notes: true, tags: true, sse: false } }),
    jobs: async (q) => jobs.filter((j) => j.title.toLowerCase().includes(q.toLowerCase())),
    saved: async () => ({ items: [...server.values()], version: server.size }),
    save: async (id) => (calls.push(["save", id]), server.set(id, { ...jobs.find((j) => j.id === id), savedAt: "s", note: "", tags: [] }), { version: 1 }),
    unsave: async (id) => (calls.push(["unsave", id]), server.delete(id), { version: 2, undoToken: "tok" }),
    patch: async (id, p) => (calls.push(["patch", id, p]), { version: 3 }),
    undo: async (token) => (calls.push(["undo", token]), { restored: true }),
    batch: async (ops, key) => (calls.push(["batch", ops, key]), { applied: ops.length }),
    ...apiOverrides,
  };
  const queue = memoryQueue();
  const controller = createController({ store, api, queue, t: (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k), announce: (x) => announced.push(x), newKey: () => "key-0001-abcd" });
  return { store, api, calls, controller, queue, announced, server };
}

test("boot loads session, jobs and saved list", async () => {
  const { controller, store } = setup();
  await controller.boot();
  const s = store.getState();
  assert.equal(s.jobs.length, 2);
  assert.equal(s.saved.loaded, true);
  assert.equal(s.features.sse, false);
});

test("save is optimistic and announced; toggle removes; remove offers undo", async () => {
  const { controller, store, calls, announced } = setup();
  await controller.boot();
  const pending = controller.save("j1");
  assert.ok(isSaved(store.getState(), "j1"), "shown at once");
  await pending;
  assert.deepEqual(calls, [["save", "j1"]]);
  assert.match(announced[0], /announce.saved/);
  await controller.save("j1"); // already saved: toggle would remove, save is a no-op while saved? (still sends; harmless)
  await controller.toggle("j1");
  assert.ok(!isSaved(store.getState(), "j1"));
  const toast = store.getState().toasts.at(-1);
  assert.equal(toast.action.token, "tok");
  await controller.undo(toast.id);
  assert.deepEqual(calls.at(-1), ["undo", "tok"]);
  assert.equal(store.getState().toasts.length, 0);
});

test("a refused save rolls back and shows an error toast", async () => {
  const { controller, store } = setup({ save: async () => { throw Object.assign(new Error("No job"), { code: "job_not_found" }); } });
  await controller.boot();
  await controller.save("j1");
  assert.ok(!isSaved(store.getState(), "j1"));
  assert.equal(store.getState().toasts[0].kind, "error");
});

test("offline: changes are queued, kept on screen, then flushed as one idempotent batch", async () => {
  const offline = async () => { throw Object.assign(new Error("net"), { code: "network" }); };
  const { controller, store, queue, calls, api } = setup({ save: offline, unsave: offline, patch: offline });
  await controller.boot();
  store.dispatch({ type: "net/offline" });
  await controller.save("j1");
  await controller.edit("j1", { note: "n", tags: ["t"] });
  assert.ok(isSaved(store.getState(), "j1"));
  assert.equal(await queue.size(), 3);
  assert.equal(store.getState().queued, 2);
  store.dispatch({ type: "net/online" });
  await controller.flush();
  const [, ops, key] = calls.find((c) => c[0] === "batch");
  assert.deepEqual(ops, [{ op: "save", jobId: "j1" }, { op: "note", jobId: "j1", note: "n" }, { op: "tags", jobId: "j1", tags: ["t"] }]);
  assert.ok(key.length > 0);
  assert.equal(await queue.size(), 0);
  assert.equal(store.getState().queued, 0);
  await controller.flush(); // nothing left: no call
  assert.equal(calls.filter((c) => c[0] === "batch").length, 1);
  void api;
});

test("flush keeps the queue while still offline, drops it if the server refuses", async () => {
  const net = async () => { throw Object.assign(new Error("net"), { code: "network" }); };
  const { controller, queue, store } = setup({ batch: net });
  await queue.add({ op: "save", jobId: "j1", key: "k1" });
  await controller.flush();
  assert.equal(await queue.size(), 1);
  const refusing = setup({ batch: async () => { throw Object.assign(new Error("bad"), { code: "invalid_input" }); } });
  await refusing.queue.add({ op: "save", jobId: "zz", key: "k1" });
  await refusing.controller.flush();
  assert.equal(await refusing.queue.size(), 0);
  assert.equal(refusing.store.getState().toasts.at(-1).kind, "error");
  void store;
});

test("a network error while the browser says online rolls back instead of queueing", async () => {
  const { controller, store, queue } = setup({ save: async () => { throw Object.assign(new Error("net"), { code: "network" }); } });
  await controller.boot();
  await controller.save("j1");
  assert.ok(!isSaved(store.getState(), "j1"));
  assert.equal(await queue.size(), 0);
});

test("only the latest search wins; failed searches toast", async () => {
  let release;
  const slow = new Promise((r) => (release = r));
  let first = true;
  const { controller, store } = setup({
    jobs: async (q, signal) => {
      if (first) {
        first = false;
        await slow;
        if (signal.aborted) throw new Error("aborted");
      }
      return jobs.filter((j) => j.title.toLowerCase().includes(q));
    },
  });
  const a = controller.search("one");
  const b = controller.search("two");
  release();
  await Promise.all([a, b]);
  assert.deepEqual(store.getState().jobs.map((j) => j.id), ["j2"]);
  assert.equal(store.getState().toasts.length, 0, "the cancelled search is not an error");
  const failing = setup({ jobs: async () => { throw new Error("x"); } });
  await failing.controller.search("q");
  assert.equal(failing.store.getState().toasts[0].text, "error.search");
});

test("edits: optimistic, rolled back on failure, ignored for unsaved jobs; undo failures toast", async () => {
  const { controller, store, calls } = setup({ patch: async () => { throw new Error("nope"); }, undo: async () => { throw new Error("gone"); } });
  await controller.boot();
  await controller.save("j1");
  await controller.edit("j1", { note: "x" });
  assert.equal(store.getState().saved.items.j1.note, "");
  await controller.edit("j2", { note: "x" });
  assert.equal(calls.filter((c) => c[0] === "patch").length, 0);
  store.dispatch({ type: "toast/push", text: "t", action: { label: "Undo", type: "undo", token: "t", jobId: "j1" } });
  await controller.undo(store.getState().toasts.at(-1).id);
  assert.match(store.getState().toasts.at(-1).text, /error.undo/);
  await controller.undo(12345); // unknown toast: nothing happens
});
