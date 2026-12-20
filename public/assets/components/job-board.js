// @ts-check
// The page. Renders from the store, sends every app-action to the controller.
import { h } from "../h.js";
import { savedList } from "../store.js";
import { bannerView, shortcutsView } from "../views.js";
import { Base } from "./base.js";
import "./job-card.js";
import "./saved-list.js";
import "./toast-stack.js";

const SEARCH_DEBOUNCE_MS = 200;

export class JobBoard extends Base {
  constructor() {
    super();
    /** @type {{ controller: import("../controller.js").Controller, store: import("../store.js").Store, setTheme: (t: string) => void, setLocale: (l: string) => void } | null} */
    this.app = null;
    /** @type {number | undefined} */
    this.debounce = undefined;
    this.addEventListener("app-action", (e) => this.onAction(/** @type {CustomEvent} */ (e).detail));
  }

  /** @param {{ state: import("../store.js").State, i18n: import("../i18n.js").I18n }} d */
  view({ state, i18n }) {
    const { t } = i18n;
    const items = savedList(state);
    const savedIds = new Set(Object.keys(state.saved.items));
    return [
      h(
        "header",
        null,
        h("h1", null, t("app.title")),
        h(
          "div",
          { class: "toolbar" },
          h(
            "button",
            { type: "button", class: "ghost", "data-action": "theme", "aria-label": t("theme.label", { theme: t(`theme.${state.theme}`) }) },
            state.theme === "dark" ? "☾" : state.theme === "light" ? "☀" : "◐",
          ),
          h(
            "button",
            { type: "button", class: "ghost", "data-action": "locale", lang: state.locale === "en" ? "hi" : "en", "aria-label": t("locale.switch") },
            state.locale === "en" ? "हिन्दी" : "English",
          ),
          h("button", { type: "button", class: "ghost", "data-action": "shortcuts", "aria-label": t("shortcuts.title") }, "?"),
        ),
      ),
      bannerView({ online: state.online, queued: state.queued, i18n }),
      h(
        "section",
        { "aria-labelledby": "saved-h" },
        h("h2", { id: "saved-h" }, t("saved.heading", { count: items.length })),
        h("saved-list", { ".data": { items, pending: state.pending, loaded: state.saved.loaded, i18n, features: state.features } }),
      ),
      h(
        "section",
        { "aria-labelledby": "jobs-h" },
        h("h2", { id: "jobs-h" }, t("jobs.heading")),
        h("input", {
          id: "search",
          type: "search",
          placeholder: t("jobs.search"),
          "aria-label": t("jobs.search"),
          "aria-keyshortcuts": "/",
          autocomplete: "off",
          ".value": state.query,
          "on:input": (/** @type {InputEvent} */ e) => this.onSearch(/** @type {HTMLInputElement} */ (e.target).value),
        }),
        state.jobs.length
          ? h(
              "ul",
              { class: "jobs", role: "list" },
              state.jobs.map((job) =>
                h("li", { key: job.id }, h("job-card", { ".data": { job, saved: savedIds.has(job.id), busy: Boolean(state.pending[job.id]), i18n } })),
              ),
            )
          : h("p", { class: "empty" }, t("jobs.none")),
      ),
      h("toast-stack", { ".data": { toasts: state.toasts, i18n } }),
      h(
        "dialog",
        { id: "shortcuts", "aria-labelledby": "shortcuts-title", "on:close": () => this.app?.store.dispatch({ type: "shortcuts/toggle", open: false }) },
        shortcutsView({ i18n }),
      ),
      h("div", { id: "live", class: "visually-hidden", "aria-live": "polite", "aria-atomic": "true" }),
    ];
  }

  update() {
    super.update();
    const dialog = /** @type {HTMLDialogElement | null} */ (this.shadowRoot?.getElementById("shortcuts"));
    const open = Boolean(this._data?.state.shortcutsOpen);
    if (dialog && open && !dialog.open) dialog.showModal();
    if (dialog && !open && dialog.open) dialog.close();
  }

  /** Screen-reader announcement. @param {string} text */
  announce(text) {
    const live = this.shadowRoot?.getElementById("live");
    if (!live) return;
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = text));
  }

  focusSearch() {
    /** @type {HTMLInputElement | null | undefined} */ (this.shadowRoot?.getElementById("search"))?.focus();
  }

  /** @param {string} value */
  onSearch(value) {
    clearTimeout(this.debounce);
    this.debounce = window.setTimeout(() => this.app?.controller.search(value), SEARCH_DEBOUNCE_MS);
  }

  /** @param {any} d */
  onAction(d) {
    if (!this.app) return;
    const { controller, store } = this.app;
    const state = store.getState();
    switch (d.action) {
      case "toggle":
        return void controller.toggle(d.jobId);
      case "remove":
        return void controller.remove(d.jobId);
      case "edit-submit": {
        /** @type {{ note?: string, tags?: string[] }} */
        const patch = {};
        if (state.features.notes && typeof d.form.note === "string") patch.note = d.form.note.trim();
        if (state.features.tags && typeof d.form.tags === "string") patch.tags = d.form.tags.split(/[\s,]+/).filter(Boolean);
        return void controller.edit(d.jobId, patch);
      }
      case "undo":
        return void controller.undo(d.toastId);
      case "dismiss":
        return store.dispatch({ type: "toast/dismiss", id: d.toastId });
      case "theme":
        return this.app.setTheme(state.theme === "system" ? "dark" : state.theme === "dark" ? "light" : "system");
      case "locale":
        return this.app.setLocale(state.locale === "en" ? "hi" : "en");
      case "shortcuts":
        return store.dispatch({ type: "shortcuts/toggle", open: true });
    }
  }
}
customElements.define("job-board", JobBoard);
