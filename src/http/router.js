// @ts-check
// A trie router. Literal segments beat :params, and if the literal branch has no handler for
// the method, the :param branch is tried too. Unknown path -> 404; known path, wrong method -> 405.

/**
 * @template H
 * @typedef {{ literal: Map<string, Node<H>>, param: { name: string, node: Node<H> } | null, handlers: Map<string, H> }} Node
 */

/** @template H */
export class Router {
  constructor() {
    /** @type {Node<H>} */
    this.root = newNode();
  }

  /** @param {string} method @param {string} path @param {H} handler */
  add(method, path, handler) {
    let node = this.root;
    for (const seg of split(path)) {
      if (seg.startsWith(":")) {
        const name = seg.slice(1);
        if (node.param && node.param.name !== name) {
          throw new Error(`Route ${path}: param :${name} clashes with :${node.param.name}`);
        }
        node.param ??= { name, node: newNode() };
        node = node.param.node;
      } else {
        if (!node.literal.has(seg)) node.literal.set(seg, newNode());
        node = /** @type {Node<H>} */ (node.literal.get(seg));
      }
    }
    if (node.handlers.has(method)) throw new Error(`Route ${method} ${path} is defined twice`);
    node.handlers.set(method, handler);
    return this;
  }

  /**
   * @param {string} method
   * @param {string} path  The raw (still percent-encoded) path; params are decoded here.
   * @returns {{ handler: H, params: Record<string, string> } | { allowed: string[] } | null}
   */
  find(method, path) {
    /** @type {Set<string>} */
    const allowed = new Set();
    const found = search(this.root, split(path), 0, method === "HEAD" ? "GET" : method, {}, allowed);
    if (found) return found;
    return allowed.size ? { allowed: [...allowed].sort() } : null;
  }
}

/** @template H @returns {Node<H>} */
const newNode = () => ({ literal: new Map(), param: null, handlers: new Map() });

/** @param {string} path */
const split = (path) => path.split("/").filter(Boolean);

/**
 * @template H
 * @param {Node<H>} node @param {string[]} segs @param {number} i @param {string} method
 * @param {Record<string, string>} params @param {Set<string>} allowed
 * @returns {{ handler: H, params: Record<string, string> } | null}
 */
function search(node, segs, i, method, params, allowed) {
  if (i === segs.length) {
    const handler = node.handlers.get(method);
    if (handler) return { handler, params };
    for (const m of node.handlers.keys()) allowed.add(m);
    if (node.handlers.has("GET")) allowed.add("HEAD");
    return null;
  }
  const lit = node.literal.get(segs[i]);
  if (lit) {
    const hit = search(lit, segs, i + 1, method, params, allowed);
    if (hit) return hit;
  }
  if (node.param) {
    const value = decodeURIComponent(segs[i]); // URIError is turned into a 400 by the caller
    return search(node.param.node, segs, i + 1, method, { ...params, [node.param.name]: value }, allowed);
  }
  return null;
}
