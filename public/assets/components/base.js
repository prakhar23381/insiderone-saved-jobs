// @ts-check
// Base for every component: a shadow root, shared styles, render-on-data, and one way out:
// a composed "app-action" event carrying { action, jobId, ... }.
import { patch } from "../dom.js";
import { normalise } from "../h.js";
import { sheet } from "../styles.js";

export class Base extends HTMLElement {
  /** @type {string} */
  static css = "";

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [sheet("base"), sheet(/** @type {any} */ (this.constructor).name)];
    /** @type {any} */
    this._data = undefined;
    root.addEventListener("click", (e) => this.onClick(/** @type {MouseEvent} */ (e)));
    root.addEventListener("submit", (e) => this.onSubmit(/** @type {SubmitEvent} */ (e)));
  }

  /** @param {any} value */
  set data(value) {
    this._data = value;
    this.update();
  }
  get data() {
    return this._data;
  }

  update() {
    if (this._data === undefined) return;
    patch(/** @type {ShadowRoot} */ (this.shadowRoot), normalise([this.view(this._data)]));
  }

  /** @param {any} _data @returns {any} */
  view(_data) {
    return null;
  }

  /** @param {MouseEvent} e */
  onClick(e) {
    const el = /** @type {HTMLElement | undefined} */ (
      e.composedPath().find((n) => n instanceof HTMLElement && n.dataset.action && n.tagName !== "FORM")
    );
    if (!el || !this.shadowRoot?.contains(el)) return;
    if (this.handleLocal(el.dataset.action ?? "", el)) return;
    this.emit({ action: el.dataset.action, jobId: el.dataset.jobId, toastId: Number(el.dataset.toastId) || undefined });
  }

  /** @param {SubmitEvent} e */
  onSubmit(e) {
    const form = /** @type {HTMLFormElement} */ (e.target);
    if (!form.dataset.action) return; // e.g. <form method="dialog">
    e.preventDefault();
    this.emit({ action: form.dataset.action, jobId: form.dataset.jobId, form: Object.fromEntries(new FormData(form)) });
  }

  /** Return true if the component handled the action itself. @param {string} _action @param {HTMLElement} _el */
  handleLocal(_action, _el) {
    return false;
  }

  /** @param {Record<string, unknown>} detail */
  emit(detail) {
    this.dispatchEvent(new CustomEvent("app-action", { detail, bubbles: true, composed: true }));
  }
}
