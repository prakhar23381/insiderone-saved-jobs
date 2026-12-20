// @ts-check
// Start the page: load messages, start the session, wire store, API, controller,
// components, offline queue, live sync, shortcuts and the service worker.
import { createApi } from "./api.js";
import { createController } from "./controller.js";
import { createI18n, pickLocale } from "./i18n.js";
import { installShortcuts } from "./keyboard.js";
import { startLiveSync } from "./live.js";
import { openQueue } from "./offline.js";
import { createStore, initialState, reducer } from "./store.js";
import "./components/job-board.js";

const debug = new URLSearchParams(location.search).has("debug");
const readCookie = (/** @type {string} */ name) => document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const saved = (/** @type {string} */ k) => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (/** @type {string} */ k, /** @type {string} */ v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** @type {Record<string, Record<string, any>>} */
const messages = {};
/** @param {string} locale */
async function loadMessages(locale) {
  messages[locale] ??= await fetch(`/assets/i18n/${locale}.json`).then((r) => r.json());
  return createI18n(messages[locale], locale);
}

async function boot() {
  const board = /** @type {import("./components/job-board.js").JobBoard} */ (document.querySelector("job-board"));
  const locale = saved("locale") ?? pickLocale(navigator.languages ?? [navigator.language]);
  let i18n = await loadMessages(locale);
  document.documentElement.lang = locale;

  const store = createStore(reducer, { ...initialState(), locale, theme: /** @type {any} */ (saved("theme") ?? "system"), online: navigator.onLine }, { debug });
  const api = createApi({ getCsrf: () => readCookie("csrf") });
  const queue = await openQueue();
  const controller = createController({ store, api, queue, t: (k, v) => i18n.t(k, v), announce: (text) => board.announce(text) });

  const applyTheme = (/** @type {string} */ theme) => {
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  };
  applyTheme(store.getState().theme);

  board.app = {
    controller,
    store,
    setTheme(theme) {
      remember("theme", theme);
      applyTheme(theme);
      store.dispatch({ type: "theme/set", theme });
    },
    async setLocale(next) {
      i18n = await loadMessages(next);
      remember("locale", next);
      document.documentElement.lang = next;
      store.dispatch({ type: "locale/set", locale: next });
    },
  };
  const render = () => (board.data = { state: store.getState(), i18n });
  store.subscribe(render);
  render();

  window.addEventListener("online", () => {
    store.dispatch({ type: "net/online" });
    controller.flush();
  });
  window.addEventListener("offline", () => store.dispatch({ type: "net/offline" }));

  installShortcuts({
    focusSearch: () => board.focusSearch(),
    toggle: (id) => controller.toggle(id),
    remove: (id) => controller.remove(id),
    cycleTheme: () => board.onAction({ action: "theme" }),
    help: () => store.dispatch({ type: "shortcuts/toggle", open: true }),
  });

  try {
    await controller.boot();
    if (navigator.onLine) await controller.flush();
  } catch (err) {
    store.dispatch({ type: "toast/push", kind: "error", text: i18n.t("error.boot") });
    console.error(err);
  }

  const live = startLiveSync({
    sse: store.getState().features.sse,
    currentVersion: () => store.getState().saved.version,
    onStale: () => controller.reloadSaved().catch(() => {}),
  });
  store.subscribe((_s, action) => {
    if (action.type === "change/confirmed") live.notifyLocalChange();
  });

  if ("serviceWorker" in navigator && !debug) {
    navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("service worker not registered", err));
  }
  if (debug) {
    /** @type {any} */ (window).__store = store;
    console.info("debug: window.__store.history holds every action; __store.jump(i) goes back in time");
  }
}

boot();
