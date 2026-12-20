// @ts-check
// Virtual DOM nodes. Pure data, so views can be tested without a browser.
//
//   h("button", { class: "x", "on:click": fn, ".value": v, key: "a" }, "text", child)
//
//   plain props   -> attributes (false/null/undefined removes it, true sets it empty)
//   "on:event"    -> event listener
//   ".prop"       -> DOM property (for value, checked, data on custom elements)
//   key           -> keeps the same element across renders (and so keeps focus)

/**
 * @typedef {{ text: string }} VText
 * @typedef {{ tag: string, props: Record<string, any>, children: VNode[], key?: string }} VElement
 * @typedef {VText | VElement} VNode
 * @typedef {VNode | string | number | null | undefined | false | VNodeChild[]} VNodeChild
 */

/**
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...VNodeChild} children
 * @returns {VElement}
 */
export function h(tag, props, ...children) {
  const { key, ...rest } = props ?? {};
  return { tag, props: rest, children: normalise(children), ...(key !== undefined ? { key: String(key) } : {}) };
}

/** @param {VNodeChild[]} children @returns {VNode[]} */
export function normalise(children) {
  /** @type {VNode[]} */
  const out = [];
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === "") continue;
    out.push(typeof c === "string" || typeof c === "number" ? { text: String(c) } : /** @type {VNode} */ (c));
  }
  return out;
}

/** All the text in a tree, for tests. @param {VNode | VNode[]} node @returns {string} */
export function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if ("text" in node) return node.text;
  return node.children.map(textOf).join("");
}

/** Every element matching a test, depth first, for tests. @param {VNode | VNode[]} node @param {(n: VElement) => boolean} test @returns {VElement[]} */
export function findAll(node, test) {
  if (Array.isArray(node)) return node.flatMap((n) => findAll(n, test));
  if ("text" in node) return [];
  return [...(test(node) ? [node] : []), ...findAll(node.children, test)];
}
