// @ts-check
// Find the route, check the query and body against its schemas, then run its handler.
import { HttpError } from "../problem.js";
import { coerceQuery, schemas } from "../schemas.js";
import { validate } from "../validate.js";

const ROOT = { components: { schemas } };

/** @param {import("../router.js").Router<import("../routes/spec.js").RouteSpec>} router @returns {import("../kernel.js").Middleware} */
export function dispatch(router) {
  return async (ctx) => {
    let found;
    try {
      found = router.find(ctx.method, ctx.path);
    } catch (err) {
      if (err instanceof URIError) throw new HttpError(400, "bad_request", "The address has broken percent-encoding.");
      throw err;
    }
    if (!found) throw new HttpError(404, "not_found", `Nothing at ${ctx.path}.`);
    if (!("handler" in found)) {
      throw new HttpError(405, "method_not_allowed", `${ctx.method} is not allowed here.`, { headers: { allow: found.allowed.join(", ") } });
    }
    const spec = found.handler;
    ctx.route = spec.path;
    ctx.params = found.params;

    if (spec.query) {
      const query = coerceQuery(spec.query, ctx.url.searchParams);
      const errors = validate(spec.query, query, { root: ROOT });
      if (errors.length) throw invalid(errors, "query");
      ctx.state.query = query;
    }

    if (spec.body) {
      if (ctx.input === undefined) {
        if (spec.bodyRequired) throw new HttpError(422, "invalid_input", "A JSON body is required.", { extra: { errors: [{ path: "(body)", message: "is required" }] } });
      } else {
        const errors = validate(schemas[/** @type {keyof typeof schemas} */ (spec.body)], ctx.input, { root: ROOT });
        if (errors.length) throw invalid(errors, "body");
      }
    } else if (ctx.input !== undefined) {
      throw new HttpError(422, "invalid_input", "This request takes no body.", { extra: { errors: [{ path: "(body)", message: "is not allowed" }] } });
    }

    await spec.handler(ctx);
  };
}

/** @param {Array<{ path: string, message: string }>} errors @param {string} where */
const invalid = (errors, where) =>
  new HttpError(422, "invalid_input", `The ${where} has invalid fields.`, {
    extra: { errors: errors.map((e) => ({ path: `${where}${e.path === "(root)" ? "" : e.path}`, message: e.message })) },
  });
