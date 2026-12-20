// @ts-check
// Component styles as constructable stylesheets: shared, parsed once, and allowed by a
// strict CSP (no inline <style> needed). Colours come from CSS custom properties set in
// app.css, which inherit into every shadow root, so theming works everywhere.

/** @type {Record<string, string>} */
const CSS = {
  base: `
    :host { display: block; }
    * { box-sizing: border-box; }
    button { font: inherit; color: var(--fg); background: var(--bg-raised); border: 1px solid var(--border-strong);
             border-radius: 8px; padding: 6px 12px; cursor: pointer; white-space: nowrap; min-height: 36px; }
    button:hover:not(:disabled) { border-color: var(--accent); }
    button:disabled { cursor: progress; opacity: .6; }
    button.ghost { background: transparent; border-color: transparent; }
    button.ghost:hover { border-color: var(--border-strong); }
    :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
    .empty { color: var(--muted); }
    .meta { color: var(--muted); }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    ul { list-style: none; padding: 0; margin: 0; }
    @media (prefers-reduced-motion: no-preference) { button, .card, li { transition: background-color .15s, border-color .15s, opacity .15s; } }
  `,
  JobBoard: `
    :host { max-width: 720px; margin: 0 auto; padding: 16px; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    h1 { margin: 8px 0; font-size: 1.6rem; }
    h2 { font-size: 1.15rem; margin: 24px 0 8px; }
    .toolbar { display: flex; gap: 4px; }
    input[type=search] { width: 100%; font: inherit; font-size: 16px; padding: 10px 12px; color: var(--fg);
                         background: var(--bg-raised); border: 1px solid var(--border-strong); border-radius: 8px; }
    .jobs li { margin: 8px 0; }
    .banner { background: var(--warn-bg); color: var(--warn-fg); border-radius: 8px; padding: 8px 12px; margin: 8px 0 0; }
    dialog { color: var(--fg); background: var(--bg-raised); border: 1px solid var(--border-strong); border-radius: 12px; max-width: 420px; }
    dialog::backdrop { background: rgb(0 0 0 / .4); }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; }
    dd { margin: 0; }
    kbd { font-family: ui-monospace, monospace; border: 1px solid var(--border-strong); border-bottom-width: 2px; border-radius: 4px; padding: 1px 6px; }
  `,
  JobCard: `
    .card { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-raised); }
    .card.is-saved { border-color: var(--accent); }
    .text { flex: 1; min-width: 0; }
    h3 { margin: 0; font-size: 1rem; }
    p { margin: 2px 0 0; }
    .pay { font-variant-numeric: tabular-nums; }
    @media (max-width: 480px) { .card { flex-direction: column; align-items: stretch; } }
  `,
  SaveButton: `
    button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    .icon { display: inline-block; width: 1em; }
  `,
  SavedList: `
    .saved > li { padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; margin: 8px 0; background: var(--bg-raised); }
    .saved > li.busy { opacity: .6; }
    .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .text { flex: 1; min-width: 12rem; }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
    .tags li { font-size: .85rem; background: var(--chip); border-radius: 999px; padding: 1px 8px; }
    .note { margin: 6px 0 0; white-space: pre-wrap; color: var(--muted); }
    .editor { display: grid; gap: 8px; margin-top: 8px; }
    .editor label { display: grid; gap: 4px; font-size: .9rem; }
    textarea, input { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--border-strong); border-radius: 6px; padding: 6px 8px; }
  `,
  ToastStack: `
    :host { position: fixed; inset: auto 16px 16px auto; display: grid; gap: 8px; z-index: 10; max-width: min(420px, calc(100vw - 32px)); }
    .toast { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; background: var(--toast-bg); color: var(--toast-fg); box-shadow: 0 4px 16px rgb(0 0 0 / .2); }
    .toast.error { background: var(--error-bg); color: var(--error-fg); }
    .toast span { flex: 1; }
    .toast button { color: inherit; background: transparent; border-color: currentColor; }
    .toast button.ghost { border-color: transparent; }
  `,
};

/** @type {Map<string, CSSStyleSheet>} */
const cache = new Map();

/** @param {string} name */
export function sheet(name) {
  let s = cache.get(name);
  if (!s) {
    s = new CSSStyleSheet();
    s.replaceSync(CSS[name] ?? "");
    cache.set(name, s);
  }
  return s;
}
