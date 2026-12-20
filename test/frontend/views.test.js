import { test } from "node:test";
import assert from "node:assert/strict";
import { findAll, h, textOf } from "../../public/assets/h.js";
import { createI18n, pickLocale } from "../../public/assets/i18n.js";
import { bannerView, editorView, jobCardView, saveButtonView, savedListView, shortcutsView, toastStackView } from "../../public/assets/views.js";
import en from "../../public/assets/i18n/en.json" with { type: "json" };
import hi from "../../public/assets/i18n/hi.json" with { type: "json" };

const i18n = createI18n(en, "en");
const job = { id: "j1", title: "Data Analyst Intern", company: "Brightlane", location: "Remote", stipend: 12000 };

test("h() drops empty children, flattens arrays and keeps keys", () => {
  const v = h("ul", { key: 1, class: "x" }, [h("li", null, "a"), null, false, ""], 7);
  assert.equal(v.key, "1");
  assert.deepEqual(v.children.map((c) => c.text ?? c.tag), ["li", "7"]);
  assert.equal(textOf(v), "a7");
});

test("save button: pressed state, accessible name, busy", () => {
  const off = saveButtonView({ job, saved: false, busy: false, i18n });
  assert.equal(off.props["aria-pressed"], "false");
  assert.equal(off.props["aria-label"], "Save Data Analyst Intern");
  assert.equal(textOf(off).trim(), "☆ Save");
  const on = saveButtonView({ job, saved: true, busy: true, i18n });
  assert.deepEqual([on.props["aria-pressed"], on.props.disabled, on.props["aria-busy"]], ["true", true, "true"]);
});

test("job card shows details and the stipend in Indian format", () => {
  const card = jobCardView({ job, saved: true, busy: false, i18n });
  assert.match(textOf(card), /Data Analyst Intern.*Brightlane · Remote.*Rs 12,000 a month/);
  assert.equal(card.props.class, "card is-saved");
  assert.equal(textOf(jobCardView({ job: { ...job, stipend: undefined, id: "j2" }, saved: false, busy: false, i18n })).includes("Stipend not listed"), true);
});

test("saved list: loading, empty, items with tags, notes, editor and feature flags", () => {
  const base = { pending: {}, i18n, features: { notes: true, tags: true }, editing: null };
  assert.match(textOf(savedListView({ ...base, items: [], loaded: false })), /Loading/);
  assert.match(textOf(savedListView({ ...base, items: [], loaded: true })), /No saved jobs yet/);
  const items = [{ ...job, savedAt: "t", note: "call them", tags: ["remote", "urgent"] }];
  const list = savedListView({ ...base, items, loaded: true });
  assert.match(textOf(list), /#remote#urgent/);
  assert.match(textOf(list), /call them/);
  assert.equal(findAll(list, (n) => n.props["data-action"] === "remove")[0].props["aria-label"], "Remove Data Analyst Intern from saved jobs");
  const editing = savedListView({ ...base, items, loaded: true, editing: "j1" });
  assert.equal(findAll(editing, (n) => n.tag === "textarea")[0].props[".value"], "call them");
  assert.equal(findAll(editing, (n) => n.tag === "input")[0].props[".value"], "remote urgent");
  const off = savedListView({ ...base, items, loaded: true, features: { notes: false, tags: false } });
  assert.doesNotMatch(textOf(off), /#remote|call them|Note & tags/);
  const busy = savedListView({ ...base, items, loaded: true, pending: { j1: "remove" } });
  assert.equal(findAll(busy, (n) => n.tag === "li")[0].props.class, "busy");
  assert.equal(findAll(editorView({ item: items[0], i18n, features: { notes: false, tags: true } }), (n) => n.tag === "textarea").length, 0);
});

test("toasts: role by kind, undo and dismiss buttons", () => {
  const v = toastStackView({ i18n, toasts: [{ id: 1, kind: "error", text: "bad" }, { id: 2, kind: "info", text: "ok", action: { label: "Undo", type: "undo", token: "t", jobId: "j1" } }] });
  assert.deepEqual(v.map((x) => x.props.role), ["alert", "status"]);
  assert.equal(findAll(v, (n) => n.props["data-action"] === "undo").length, 1);
  assert.equal(findAll(v, (n) => n.props["data-action"] === "dismiss").length, 2);
});

test("offline banner and shortcuts dialog", () => {
  assert.equal(bannerView({ online: true, queued: 0, i18n }), null);
  assert.match(textOf(bannerView({ online: false, queued: 1, i18n })), /Offline: 1 change will sync later/);
  assert.match(textOf(bannerView({ online: true, queued: 3, i18n })), /Syncing 3 changes/);
  assert.equal(findAll(shortcutsView({ i18n }), (n) => n.tag === "kbd").length, 6);
});

test("i18n: placeholders, plurals, Indian number format, missing keys, locale choice", () => {
  assert.equal(i18n.t("job.stipend", { amount: 1250000 }), "Rs 12,50,000 a month");
  assert.equal(i18n.t("toast.synced", { count: 1 }), "Synced 1 change made offline.");
  assert.equal(i18n.t("toast.synced", { count: 2 }), "Synced 2 changes made offline.");
  assert.equal(i18n.t("no.such.key"), "no.such.key");
  assert.equal(i18n.t("job.saveLabel"), "Save {title}");
  assert.equal(createI18n(hi, "hi").stipend(12000), "₹12,000 प्रति माह");
  assert.equal(pickLocale(["hi-IN", "en"]), "hi");
  assert.equal(pickLocale(["fr"]), "en");
});

test("every English message has a Hindi translation with the same placeholders", () => {
  const vars = (m) => JSON.stringify(m).match(/\{\w+\}/g)?.sort() ?? [];
  for (const [key, msg] of Object.entries(en)) {
    assert.ok(key in hi, `hi.json is missing ${key}`);
    assert.deepEqual([...new Set(vars(hi[key]))], [...new Set(vars(msg))], `placeholders differ for ${key}`);
  }
  assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort());
});
