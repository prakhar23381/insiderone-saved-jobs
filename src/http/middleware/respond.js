// @ts-check
// The last step out: turn ctx.body into bytes, add a strong ETag (and answer 304 when the
// client has it), compress when it pays off, and write the response.
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);
const COMPRESSIBLE = /^(text\/|application\/(json|problem\+json|javascript|manifest\+json)|image\/svg)/;
const MIN_COMPRESS_BYTES = 1024;

/** @type {import("../kernel.js").Middleware} */
export async function respond(ctx, next) {
  await next();
  if (ctx.raw || ctx.res.headersSent) return;

  let body = ctx.body;
  /** @type {Buffer | null} */
  let bytes = null;
  if (body === undefined || body === null || ctx.status === 204 || ctx.status === 304) {
    bytes = null;
  } else if (Buffer.isBuffer(body)) {
    bytes = body;
  } else if (typeof body === "string") {
    bytes = Buffer.from(body);
    if (!ctx.headers.has("content-type")) ctx.set("content-type", "text/plain; charset=utf-8");
  } else {
    bytes = Buffer.from(JSON.stringify(body));
    if (!ctx.headers.has("content-type")) ctx.set("content-type", "application/json; charset=utf-8");
  }

  // Strong ETag over the uncompressed bytes, for GET and HEAD successes.
  if (bytes && (ctx.method === "GET" || ctx.method === "HEAD") && ctx.status === 200) {
    if (!ctx.headers.has("etag")) {
      const m = memo(body);
      const etag = m?.etag ?? `"${createHash("sha256").update(bytes).digest("base64url").slice(0, 27)}"`;
      if (m) m.etag = etag;
      ctx.set("etag", etag);
    }
    const inm = ctx.req.headers["if-none-match"];
    if (inm && matchesEtag(inm, /** @type {string} */ (ctx.headers.get("etag")))) {
      ctx.status = 304;
      bytes = null;
    }
  }

  if (bytes && bytes.length >= MIN_COMPRESS_BYTES && COMPRESSIBLE.test(String(ctx.headers.get("content-type") ?? ""))) {
    ctx.append("vary", "Accept-Encoding");
    const accept = String(ctx.req.headers["accept-encoding"] ?? "");
    const m = memo(body);
    if (/\bbr\b/.test(accept)) {
      bytes = m?.br ?? (await brotli(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }));
      if (m) m.br = bytes;
      ctx.set("content-encoding", "br");
    } else if (/\bgzip\b/.test(accept)) {
      bytes = m?.gzip ?? (await gz(bytes));
      if (m) m.gzip = bytes;
      ctx.set("content-encoding", "gzip");
    }
  }

  if (bytes) ctx.set("content-length", String(bytes.length));
  else if (ctx.status !== 204 && ctx.status !== 304) ctx.set("content-length", "0");
  for (const [k, v] of ctx.headers) ctx.res.setHeader(k, v);
  ctx.res.statusCode = ctx.status;
  ctx.res.end(ctx.method === "HEAD" ? undefined : bytes ?? undefined);
}

/**
 * ETags and compressed copies of Buffer bodies that are sent again and again (static assets
 * live in memory as the same Buffer), so each is hashed and compressed once. Weak, so one-off
 * bodies are dropped with their Buffer.
 * @type {WeakMap<Buffer, { etag?: string, br?: Buffer, gzip?: Buffer }>}
 */
const reused = new WeakMap();
/** @param {unknown} body */
const memo = (body) => {
  if (!Buffer.isBuffer(body)) return null;
  let m = reused.get(body);
  if (!m) reused.set(body, (m = {}));
  return m;
};

/** @param {string} header @param {string} etag */
export function matchesEtag(header, etag) {
  if (header.trim() === "*") return true;
  const weakless = (/** @type {string} */ t) => t.trim().replace(/^W\//, "");
  return header.split(",").some((t) => weakless(t) === weakless(etag));
}
