// @ts-check
// Anonymous users without accounts. The first visit gets a random user id in a signed,
// HttpOnly cookie; a tampered cookie is thrown away and a new user is made.
// Also hands out the CSRF cookie (double-submit pattern, see csrf.js).
import { parseCookies, serializeCookie } from "../cookies.js";

const YEAR = 365 * 24 * 3600;
export const SESSION_COOKIE = "sid";
export const CSRF_COOKIE = "csrf";

/**
 * @param {{ signer: import("../../infrastructure/security/signing.js").Signer,
 *           ids: import("../../application/ports/IdGenerator.js").IdGenerator, secure: boolean }} deps
 * @returns {import("../kernel.js").Middleware}
 */
export function session({ signer, ids, secure }) {
  return async (ctx, next) => {
    const cookies = parseCookies(ctx.req.headers.cookie);
    let userId = cookies[SESSION_COOKIE] ? signer.verify("session", cookies[SESSION_COOKIE]) : null;
    if (!userId || !/^[0-9a-f-]{36}$/.test(userId)) {
      if (cookies[SESSION_COOKIE]) ctx.log.warn("session cookie rejected", { reason: "bad signature or shape" });
      userId = ids.uuid();
      ctx.append("set-cookie", serializeCookie(SESSION_COOKIE, signer.sign("session", userId), { httpOnly: true, secure, sameSite: "Lax", maxAgeSec: YEAR }));
    }
    let csrf = cookies[CSRF_COOKIE];
    if (!csrf || !/^[0-9a-f]{64}$/.test(csrf)) {
      csrf = ids.hex(32);
      ctx.append("set-cookie", serializeCookie(CSRF_COOKIE, csrf, { secure, sameSite: "Strict", maxAgeSec: YEAR }));
      ctx.state.csrfIssued = true;
    }
    ctx.state.userId = userId;
    ctx.state.userHash = signer.hashForLogs(userId);
    ctx.state.csrfToken = csrf;
    await next();
  };
}
