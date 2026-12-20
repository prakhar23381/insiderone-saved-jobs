// @ts-check
// App state: one reducer, one store. Pure, so it runs in Node tests as well as the browser.
// With debug on (?debug=1), every action is kept and store.jump(i) travels back in time.

/**
 * @typedef {{ id: string, title: string, company: string, location: string, stipend?: number }} Job
 * @typedef {Job & { savedAt: string, note: string, tags: string[] }} SavedJob
 * @typedef {{ id: number, kind: "info" | "error", text: string, action?: { label: string, type: "undo", token: string, jobId: string } }} Toast
 * @typedef {object} State
 * @property {Job[]} jobs
 * @property {string} query
 * @property {{ items: Record<string, SavedJob>, version: number, loaded: boolean }} saved
 * @property {Record<string, "save" | "remove" | "edit">} pending
 * @property {Record<string, SavedJob>} rollback
 * @property {Toast[]} toasts
 * @property {boolean} online
 * @property {number} queued        Changes waiting to sync
 * @property {"system" | "light" | "dark"} theme
 * @property {string} locale
 * @property {{ notes: boolean, tags: boolean, sse: boolean }} features
 * @property {boolean} shortcutsOpen
 */

/** @returns {State} */
export const initialState = () => ({
  jobs: [],
  query: "",
  saved: { items: {}, version: 0, loaded: false },
  pending: {},
  rollback: {},
  toasts: [],
  online: true,
  queued: 0,
  theme: "system",
  locale: "en",
  features: { notes: true, tags: true, sse: true },
  shortcutsOpen: false,
});

let toastSeq = 0;

/** @param {State} state @param {any} action @returns {State} */
export function reducer(state, action) {
  switch (action.type) {
    case "session/loaded":
      return { ...state, features: action.features };
    case "jobs/loaded":
      return action.query === state.query || action.force ? { ...state, jobs: action.jobs } : state;
    case "query/changed":
      return { ...state, query: action.query };
    case "saved/loaded": {
      /** @type {Record<string, SavedJob>} */
      const items = Object.fromEntries(action.items.map((/** @type {SavedJob} */ i) => [i.id, i]));
      // Changes still in flight keep their optimistic look until they settle.
      for (const [id, kind] of Object.entries(state.pending)) {
        if (kind === "remove") delete items[id];
        else if (state.saved.items[id]) items[id] = state.saved.items[id];
      }
      return { ...state, saved: { items, version: action.version, loaded: true } };
    }
    case "save/optimistic": {
      const item = { ...action.job, savedAt: action.at, note: "", tags: [] };
      return {
        ...state,
        saved: { ...state.saved, items: { ...state.saved.items, [item.id]: item } },
        pending: { ...state.pending, [item.id]: "save" },
      };
    }
    case "remove/optimistic": {
      const item = state.saved.items[action.jobId];
      if (!item) return state;
      const { [action.jobId]: _gone, ...items } = state.saved.items;
      return {
        ...state,
        saved: { ...state.saved, items },
        pending: { ...state.pending, [action.jobId]: "remove" },
        rollback: { ...state.rollback, [action.jobId]: item },
      };
    }
    case "edit/optimistic": {
      const item = state.saved.items[action.jobId];
      if (!item) return state;
      return {
        ...state,
        saved: { ...state.saved, items: { ...state.saved.items, [action.jobId]: { ...item, ...action.patch } } },
        pending: { ...state.pending, [action.jobId]: "edit" },
        rollback: { ...state.rollback, [action.jobId]: item },
      };
    }
    case "change/confirmed":
      return {
        ...state,
        saved: { ...state.saved, version: Math.max(state.saved.version, action.version ?? 0) },
        pending: without(state.pending, action.jobId),
        rollback: without(state.rollback, action.jobId),
      };
    case "change/failed": {
      const kind = state.pending[action.jobId];
      /** @type {Record<string, SavedJob>} */
      let items = state.saved.items;
      if (kind === "save") items = without(items, action.jobId);
      if ((kind === "remove" || kind === "edit") && state.rollback[action.jobId]) {
        items = { ...items, [action.jobId]: state.rollback[action.jobId] };
      }
      return {
        ...state,
        saved: { ...state.saved, items },
        pending: without(state.pending, action.jobId),
        rollback: without(state.rollback, action.jobId),
      };
    }
    case "change/queued":
      // Offline: keep the optimistic look, stop showing it as busy.
      return { ...state, pending: without(state.pending, action.jobId), rollback: without(state.rollback, action.jobId), queued: state.queued + 1 };
    case "queue/size":
      return { ...state, queued: action.size };

    case "toast/push":
      return { ...state, toasts: [...state.toasts.slice(-3), { id: ++toastSeq, kind: action.kind ?? "info", text: action.text, action: action.action }] };
    case "toast/dismiss":
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };

    case "net/online":
      return { ...state, online: true };
    case "net/offline":
      return { ...state, online: false };
    case "theme/set":
      return { ...state, theme: action.theme };
    case "locale/set":
      return { ...state, locale: action.locale };
    case "shortcuts/toggle":
      return { ...state, shortcutsOpen: action.open ?? !state.shortcutsOpen };
    default:
      return state;
  }
}

/** Saved jobs, newest first. @param {State} state */
export const savedList = (state) => Object.values(state.saved.items).sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id));

/** @param {State} state @param {string} jobId */
export const isSaved = (state, jobId) => jobId in state.saved.items;

/** @template T @param {Record<string, T>} obj @param {string} key @returns {Record<string, T>} */
function without(obj, key) {
  if (!(key in obj)) return obj;
  const { [key]: _drop, ...rest } = obj;
  return rest;
}

/**
 * @param {(state: State, action: any) => State} reduce
 * @param {State} initial
 * @param {{ debug?: boolean }} [options]
 */
export function createStore(reduce, initial, { debug = false } = {}) {
  let state = initial;
  /** @type {Set<(state: State, action: any) => void>} */
  const listeners = new Set();
  /** @type {Array<{ action: any, state: State }>} */
  const history = debug ? [{ action: { type: "@@init" }, state }] : [];
  const notify = (/** @type {any} */ action) => listeners.forEach((fn) => fn(state, action));
  return {
    getState: () => state,
    /** @param {any} action */
    dispatch(action) {
      const next = reduce(state, action);
      if (next === state) return;
      state = next;
      if (debug) history.push({ action, state });
      notify(action);
    },
    /** @param {(state: State, action: any) => void} fn */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    history,
    /** Time travel (debug only): show the state as it was after action i. @param {number} i */
    jump(i) {
      if (!debug || !history[i]) return;
      state = history[i].state;
      notify({ type: "@@jump", to: i });
    },
  };
}

/** @typedef {ReturnType<typeof createStore>} Store */
