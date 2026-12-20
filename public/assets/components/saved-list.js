// @ts-check
import { savedListView } from "../views.js";
import { Base } from "./base.js";

export class SavedList extends Base {
  constructor() {
    super();
    /** Which saved job's editor is open. Local UI state, not app state. @type {string | null} */
    this.editing = null;
  }

  /** @param {any} d */
  view(d) {
    if (this.editing && !d.items.some((/** @type {any} */ i) => i.id === this.editing)) this.editing = null;
    return savedListView({ ...d, editing: this.editing });
  }

  /** @param {string} action @param {HTMLElement} el */
  handleLocal(action, el) {
    if (action === "edit") {
      this.editing = this.editing === el.dataset.jobId ? null : el.dataset.jobId ?? null;
      this.update();
      if (this.editing) this.shadowRoot?.querySelector("textarea, input")?.focus?.();
      return true;
    }
    if (action === "edit-cancel") {
      const id = this.editing;
      this.editing = null;
      this.update();
      /** @type {HTMLElement | null | undefined} */ (this.shadowRoot?.querySelector(`[data-action="edit"][data-job-id="${id}"]`))?.focus();
      return true;
    }
    return false;
  }

  /** @param {Record<string, unknown>} detail */
  emit(detail) {
    if (detail.action === "edit-submit") {
      this.editing = null;
      this.update();
    }
    super.emit(detail);
  }
}
customElements.define("saved-list", SavedList);
