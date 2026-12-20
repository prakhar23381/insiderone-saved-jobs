// @ts-check
import { toastStackView } from "../views.js";
import { Base } from "./base.js";

const AUTO_DISMISS_MS = 10_000;

export class ToastStack extends Base {
  constructor() {
    super();
    /** @type {Map<number, number>} */
    this.timers = new Map();
  }

  /** @param {any} d */
  view(d) {
    for (const toast of d.toasts) {
      if (!this.timers.has(toast.id)) {
        this.timers.set(toast.id, window.setTimeout(() => this.emit({ action: "dismiss", toastId: toast.id }), AUTO_DISMISS_MS));
      }
    }
    for (const [id, timer] of this.timers) {
      if (!d.toasts.some((/** @type {any} */ t) => t.id === id)) {
        clearTimeout(timer);
        this.timers.delete(id);
      }
    }
    return toastStackView(d);
  }
}
customElements.define("toast-stack", ToastStack);
