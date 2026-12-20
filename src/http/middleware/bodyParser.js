// @ts-check
// Read a JSON request body into ctx.input, with a size limit. Stops reading as soon as the
// limit is passed, so a huge upload cannot fill memory.
import { HttpError } from "../problem.js";

const JSON_TYPES = /^application\/(json|merge-patch\+json)\s*(;|$)/i;

/** @param {{ limit: number }} options @returns {import("../kernel.js").Middleware} */
export function bodyParser({ limit }) {
  return async (ctx, next) => {
    const hasBody = Number(ctx.req.headers["content-length"] ?? 0) > 0 || ctx.req.headers["transfer-encoding"] !== undefined;
    if (!hasBody || ctx.method === "GET" || ctx.method === "HEAD") return next();

    const declared = Number(ctx.req.headers["content-length"] ?? 0);
    if (declared > limit) throw tooLarge(limit);
    if (!JSON_TYPES.test(String(ctx.req.headers["content-type"] ?? ""))) {
      throw new HttpError(415, "unsupported_media_type", "Send the body as application/json.");
    }

    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    for await (const chunk of ctx.req) {
      size += chunk.length;
      if (size > limit) throw tooLarge(limit);
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    try {
      ctx.input = text ? JSON.parse(text) : undefined;
    } catch {
      throw new HttpError(400, "bad_request", "The body is not valid JSON.");
    }
    ctx.state.rawBody = text;
    await next();
  };
}

/** @param {number} limit */
const tooLarge = (limit) => {
  const err = new HttpError(413, "payload_too_large", `The body is over ${limit} bytes.`, { headers: { connection: "close" } });
  return err;
};
