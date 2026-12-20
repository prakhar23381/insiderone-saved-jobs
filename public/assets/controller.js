// @ts-check
// What the buttons do. Optimistic: the page changes at once, then the server is asked.
// If the server says no, the change is rolled back and a toast says why. Offline, the
// change is queued and sent when the network is back. No DOM here, so it runs in Node tests.
import { isSaved } from "./store.js";

/**
 * @typedef {{ add: (op: any) => Promise<void>, all: () => Promise<any[]>, remove: (id: number) => Promise<void>, size: () => Promise<number> }} Queue
 * @param {{ store: import("./store.js").Store, api: import("./api.js").Api, queue: Queue,
 *           t: (key: string, vars?: any) => string, now?: () => Date, newKey?: () => string,
 *           announce?: (text: string) => void }} deps
 */
export function createController({ store, api, queue, t, now = () => new Date(), newKey = () => crypto.randomUUID(), announce = () => {} }) {
  const { dispatch, getState } = store;
  /** @type {AbortController | null} */
  let searchAbort = null;

  /** @param {string} text @param {"info" | "error"} [kind] @param {any} [action] */
  const toast = (text, kind = "info", action) => {
    dispatch({ type: "toast/push", text, kind, action });
    announce(text);
  };

  /** @param {any} err */
  const isOffline = (err) => err?.code === "network" && !getState().online;

  const controller = {
    async boot() {
      const session = await api.session();
      dispatch({ type: "session/loaded", features: session.features });
      await Promise.all([controller.search(""), controller.reloadSaved()]);
      dispatch({ type: "queue/size", size: await queue.size() });
    },

    /** Only the latest search counts: older requests are cancelled. @param {string} query */
    async search(query) {
      dispatch({ type: "query/changed", query });
      searchAbort?.abort();
      const abort = (searchAbort = new AbortController());
      try {
        const jobs = await api.jobs(query, abort.signal);
        if (!abort.signal.aborted) dispatch({ type: "jobs/loaded", query, jobs });
      } catch (err) {
        if (!abort.signal.aborted) toast(t("error.search"), "error");
      }
    },

    async reloadSaved() {
      const page = await api.saved();
      dispatch({ type: "saved/loaded", items: page.items, version: page.version });
    },

    /** @param {string} jobId */
    async toggle(jobId) {
      return isSaved(getState(), jobId) ? controller.remove(jobId) : controller.save(jobId);
    },

    /** @param {string} jobId */
    async save(jobId) {
      const job = getState().jobs.find((j) => j.id === jobId);
      if (!job || getState().pending[jobId]) return;
      dispatch({ type: "save/optimistic", job, at: now().toISOString() });
      try {
        const r = await api.save(jobId);
        dispatch({ type: "change/confirmed", jobId, version: r.version });
        announce(t("announce.saved", { title: job.title }));
      } catch (err) {
        if (isOffline(err)) return queued(jobId, { op: "save", jobId });
        dispatch({ type: "change/failed", jobId });
        toast(t("error.save", { reason: /** @type {Error} */ (err).message }), "error");
      }
    },

    /** @param {string} jobId */
    async remove(jobId) {
      const item = getState().saved.items[jobId];
      if (!item || getState().pending[jobId]) return;
      dispatch({ type: "remove/optimistic", jobId });
      try {
        const r = await api.unsave(jobId);
        dispatch({ type: "change/confirmed", jobId, version: r.version });
        const text = t("toast.removed", { title: item.title });
        toast(text, "info", r.undoToken ? { label: t("toast.undo"), type: "undo", token: r.undoToken, jobId } : undefined);
      } catch (err) {
        if (isOffline(err)) return queued(jobId, { op: "unsave", jobId });
        dispatch({ type: "change/failed", jobId });
        toast(t("error.remove", { reason: /** @type {Error} */ (err).message }), "error");
      }
    },

    /** @param {string} jobId @param {{ note?: string, tags?: string[] }} patch */
    async edit(jobId, patch) {
      if (!getState().saved.items[jobId] || getState().pending[jobId]) return;
      dispatch({ type: "edit/optimistic", jobId, patch });
      try {
        const r = await api.patch(jobId, patch);
        dispatch({ type: "change/confirmed", jobId, version: r.version });
        announce(t("announce.edited"));
      } catch (err) {
        if (isOffline(err)) {
          if (patch.note !== undefined) await queue.add({ op: "note", jobId, note: patch.note });
          if (patch.tags !== undefined) await queue.add({ op: "tags", jobId, tags: patch.tags });
          dispatch({ type: "change/queued", jobId });
          return;
        }
        dispatch({ type: "change/failed", jobId });
        toast(t("error.edit", { reason: /** @type {Error} */ (err).message }), "error");
      }
    },

    /** @param {number} toastId */
    async undo(toastId) {
      const item = getState().toasts.find((x) => x.id === toastId);
      dispatch({ type: "toast/dismiss", id: toastId });
      if (!item?.action) return;
      try {
        await api.undo(item.action.token, newKey());
        await controller.reloadSaved();
        announce(t("announce.restored"));
      } catch (err) {
        toast(t("error.undo", { reason: /** @type {Error} */ (err).message }), "error");
      }
    },

    /** Send queued offline changes as one batch. Safe to call repeatedly. */
    async flush() {
      const ops = await queue.all();
      if (!ops.length) return;
      try {
        // One idempotency key per set of queued ops, so a retry after a lost answer is harmless.
        const key = ops.map((o) => o.key).join("-").slice(0, 120) || newKey();
        await api.batch(ops.map(({ id: _id, key: _key, ...op }) => op), key);
        for (const o of ops) await queue.remove(o.id);
        toast(t("toast.synced", { count: ops.length }));
      } catch (err) {
        if (/** @type {any} */ (err)?.code === "network") return; // still offline; try later
        // The server refused the batch: drop it and show the server's view.
        for (const o of ops) await queue.remove(o.id);
        toast(t("error.sync", { reason: /** @type {Error} */ (err).message }), "error");
      }
      dispatch({ type: "queue/size", size: await queue.size() });
      await controller.reloadSaved();
    },
  };

  /** @param {string} jobId @param {any} op */
  async function queued(jobId, op) {
    await queue.add({ ...op, key: newKey().slice(0, 8) });
    dispatch({ type: "change/queued", jobId });
    toast(t("toast.queued"));
  }

  return controller;
}

/** @typedef {ReturnType<typeof createController>} Controller */
