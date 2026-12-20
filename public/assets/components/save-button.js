// @ts-check
import { saveButtonView } from "../views.js";
import { Base } from "./base.js";

export class SaveButton extends Base {
  /** @param {any} d */
  view(d) {
    return saveButtonView(d);
  }
}
customElements.define("save-button", SaveButton);
