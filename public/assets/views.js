// @ts-check
// The views: state in, virtual DOM out. No DOM, no side effects. Events are named strings
// ("emit:...") that the components turn into DOM events.
import { h } from "./h.js";

/** @typedef {import("./i18n.js").I18n} I18n @typedef {import("./store.js").Job} Job @typedef {import("./store.js").SavedJob} SavedJob */

/** @param {{ job: Job, saved: boolean, busy: boolean, i18n: I18n }} p */
export function saveButtonView({ job, saved, busy, i18n }) {
  const { t } = i18n;
  return h(
    "button",
    {
      type: "button",
      class: "save",
      "aria-pressed": String(saved),
      "aria-label": t(saved ? "job.unsaveLabel" : "job.saveLabel", { title: job.title }),
      "aria-busy": busy ? "true" : false,
      disabled: busy,
      "data-action": "toggle",
      "data-job-id": job.id,
    },
    h("span", { "aria-hidden": "true", class: "icon" }, saved ? "★" : "☆"),
    " ",
    t(saved ? "job.saved" : "job.save"),
  );
}

/** @param {{ job: Job, saved: boolean, busy: boolean, i18n: I18n }} p */
export function jobCardView({ job, saved, busy, i18n }) {
  return h(
    "article",
    { class: saved ? "card is-saved" : "card", "data-job-id": job.id, "aria-labelledby": `t-${job.id}` },
    h(
      "div",
      { class: "text" },
      h("h3", { id: `t-${job.id}` }, job.title),
      h("p", { class: "meta" }, `${job.company} · ${job.location}`),
      h("p", { class: "pay" }, i18n.stipend(job.stipend)),
    ),
    h("save-button", { ".data": { job, saved, busy, i18n } }),
  );
}

/**
 * @param {{ items: SavedJob[], pending: Record<string, string>, loaded: boolean, i18n: I18n,
 *           features: { notes: boolean, tags: boolean }, editing: string | null }} p
 */
export function savedListView({ items, pending, loaded, i18n, features, editing }) {
  const { t } = i18n;
  if (!loaded) return [h("p", { class: "empty" }, t("saved.loading"))];
  if (!items.length) return [h("p", { class: "empty" }, t("saved.empty"))];
  return [
    h(
      "ul",
      { class: "saved", role: "list" },
      items.map((item) =>
        h(
          "li",
          { key: item.id, "data-job-id": item.id, class: pending[item.id] ? "busy" : "" },
          h(
            "div",
            { class: "row" },
            h("div", { class: "text" }, h("strong", null, item.title), " ", h("span", { class: "meta" }, `${item.company} · ${item.location}`)),
            features.notes || features.tags
              ? h(
                  "button",
                  { type: "button", class: "ghost", "data-action": "edit", "data-job-id": item.id, "aria-expanded": String(editing === item.id), "aria-label": t("saved.editLabel", { title: item.title }) },
                  t("saved.edit"),
                )
              : null,
            h(
              "button",
              { type: "button", class: "remove", "data-action": "remove", "data-job-id": item.id, disabled: Boolean(pending[item.id]), "aria-label": t("saved.removeLabel", { title: item.title }) },
              t("saved.remove"),
            ),
          ),
          features.tags && item.tags.length ? h("ul", { class: "tags", "aria-label": t("saved.tags") }, item.tags.map((tag) => h("li", { key: tag }, `#${tag}`))) : null,
          features.notes && item.note && editing !== item.id ? h("p", { class: "note" }, item.note) : null,
          editing === item.id ? editorView({ item, i18n, features }) : null,
        ),
      ),
    ),
  ];
}

/** @param {{ item: SavedJob, i18n: I18n, features: { notes: boolean, tags: boolean } }} p */
export function editorView({ item, i18n, features }) {
  const { t } = i18n;
  return h(
    "form",
    { class: "editor", "data-action": "edit-submit", "data-job-id": item.id },
    features.notes
      ? h("label", null, t("saved.note"), h("textarea", { name: "note", maxlength: "500", rows: "2", ".value": item.note }))
      : null,
    features.tags
      ? h("label", null, t("saved.tagsInput"), h("input", { name: "tags", ".value": item.tags.join(" "), placeholder: "remote apply-soon", autocomplete: "off" }))
      : null,
    h("div", { class: "row" }, h("button", { type: "submit" }, t("saved.saveEdit")), h("button", { type: "button", class: "ghost", "data-action": "edit-cancel" }, t("saved.cancel"))),
  );
}

/** @param {{ toasts: import("./store.js").Toast[], i18n: I18n }} p */
export function toastStackView({ toasts, i18n }) {
  return toasts.map((toast) =>
    h(
      "div",
      { key: String(toast.id), class: `toast ${toast.kind}`, role: toast.kind === "error" ? "alert" : "status" },
      h("span", null, toast.text),
      toast.action ? h("button", { type: "button", "data-action": "undo", "data-toast-id": String(toast.id) }, toast.action.label) : null,
      h("button", { type: "button", class: "ghost", "data-action": "dismiss", "data-toast-id": String(toast.id), "aria-label": i18n.t("toast.dismiss") }, "×"),
    ),
  );
}

/** @param {{ online: boolean, queued: number, i18n: I18n }} p */
export function bannerView({ online, queued, i18n }) {
  if (online && !queued) return null;
  return h("p", { class: "banner", role: "status" }, online ? i18n.t("banner.syncing", { count: queued }) : i18n.t("banner.offline", { count: queued }));
}

export const SHORTCUTS = [
  ["/", "shortcuts.search"],
  ["s", "shortcuts.save"],
  ["Delete", "shortcuts.remove"],
  ["t", "shortcuts.theme"],
  ["?", "shortcuts.help"],
  ["Esc", "shortcuts.close"],
];

/** @param {{ i18n: I18n }} p */
export function shortcutsView({ i18n }) {
  const { t } = i18n;
  return [
    h("h2", { id: "shortcuts-title" }, t("shortcuts.title")),
    h("dl", null, SHORTCUTS.map(([key, label]) => [h("dt", { key: `k-${key}` }, h("kbd", null, key)), h("dd", { key: `d-${key}` }, t(label))])),
    h("form", { method: "dialog" }, h("button", { type: "submit" }, t("shortcuts.close"))),
  ];
}
