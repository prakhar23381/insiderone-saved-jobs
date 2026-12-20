// @ts-check
// A small keyed reconciler: makes the real DOM match a virtual tree, reusing elements where
// it can. Reuse matters: a re-render must not steal focus from the button you just pressed.

const NODE = Symbol("vnode");
const HANDLERS = Symbol("handlers");

/** @typedef {import("./h.js").VNode} VNode @typedef {import("./h.js").VElement} VElement */

/** @param {Node} parent @param {VNode[]} vnodes */
export function patch(parent, vnodes) {
  /** @type {Map<string, Node>} */
  const old = new Map();
  [...parent.childNodes].forEach((el, i) => old.set(keyOf(/** @type {any} */ (el)[NODE], i), el));

  vnodes.forEach((v, i) => {
    const k = keyOf(v, i);
    let el = old.get(k);
    if (el && sameType(/** @type {any} */ (el)[NODE], v)) {
      old.delete(k);
      update(el, v);
    } else {
      el = create(v);
    }
    const at = parent.childNodes[i];
    if (at !== el) parent.insertBefore(el, at ?? null);
  });
  for (const el of old.values()) if (el.parentNode === parent) parent.removeChild(el);
}

/** @param {VNode | undefined} v @param {number} i */
const keyOf = (v, i) => (v && "tag" in v && v.key !== undefined ? `k:${v.key}` : `i:${i}`);

/** @param {VNode | undefined} a @param {VNode} b */
const sameType = (a, b) => !!a && ("text" in a ? "text" in b : "tag" in b && a.tag === b.tag);

/** @param {VNode} v @returns {Node} */
function create(v) {
  if ("text" in v) {
    const t = document.createTextNode(v.text);
    /** @type {any} */ (t)[NODE] = v;
    return t;
  }
  const el = document.createElement(v.tag);
  /** @type {any} */ (el)[NODE] = { tag: v.tag, props: {}, children: [] };
  update(el, v);
  return el;
}

/** @param {Node} el @param {VNode} v */
function update(el, v) {
  const prev = /** @type {any} */ (el)[NODE];
  /** @type {any} */ (el)[NODE] = v;
  if ("text" in v) {
    if (prev.text !== v.text) el.nodeValue = v.text;
    return;
  }
  const node = /** @type {HTMLElement & { [HANDLERS]?: Record<string, Function> }} */ (el);
  const before = prev.props ?? {};
  for (const name of new Set([...Object.keys(before), ...Object.keys(v.props)])) {
    const value = v.props[name];
    if (name.startsWith("on:")) {
      const event = name.slice(3);
      node[HANDLERS] ??= {};
      if (!node[HANDLERS][event] && value) node.addEventListener(event, (e) => node[HANDLERS]?.[event]?.(e));
      node[HANDLERS][event] = value;
    } else if (name.startsWith(".")) {
      const prop = name.slice(1);
      // Never overwrite what the user is typing in the focused field.
      if (/** @type {any} */ (node)[prop] !== value && !(prop === "value" && node === node.getRootNode()?.activeElement)) {
        /** @type {any} */ (node)[prop] = value;
      }
    } else if (value === false || value === null || value === undefined) {
      node.removeAttribute(name);
    } else {
      const s = value === true ? "" : String(value);
      if (node.getAttribute(name) !== s) node.setAttribute(name, s);
    }
  }
  patch(node, v.children);
}
