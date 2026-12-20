// @ts-check
import { jobCardView } from "../views.js";
import { Base } from "./base.js";
import "./save-button.js";

export class JobCard extends Base {
  /** @param {any} d */
  view(d) {
    return jobCardView(d);
  }
}
customElements.define("job-card", JobCard);
