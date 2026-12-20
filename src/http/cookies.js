// @ts-check
// Read the Cookie header and write Set-Cookie headers.

/** @param {string | undefined} header @returns {Record<string, string>} */
export function parseCookies(header) {
  /** @type {Record<string, string>} */
  const out = Object.create(null); // no prototype: a cookie named "constructor" is just a cookie
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // skip a cookie we cannot decode
    }
  }
  return out;
}

/**
 * @param {string} name @param {string} value
 * @param {{ httpOnly?: boolean, secure?: boolean, sameSite?: "Strict" | "Lax", maxAgeSec?: number, path?: string }} [o]
 */
export function serializeCookie(name, value, o = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? "/"}`];
  if (o.maxAgeSec !== undefined) parts.push(`Max-Age=${o.maxAgeSec}`);
  if (o.httpOnly) parts.push("HttpOnly");
  if (o.secure) parts.push("Secure");
  parts.push(`SameSite=${o.sameSite ?? "Lax"}`);
  return parts.join("; ");
}
