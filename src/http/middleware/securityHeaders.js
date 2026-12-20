// @ts-check
// Security headers on every response, and a fresh CSP nonce per request for the page.
import { randomBytes } from "node:crypto";

/** @param {{ production: boolean }} options @returns {import("../kernel.js").Middleware} */
export function securityHeaders({ production }) {
  return async (ctx, next) => {
    const nonce = randomBytes(16).toString("base64");
    ctx.state.nonce = nonce;
    ctx.set(
      "content-security-policy",
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self'",
        "img-src 'self' data:",
        "connect-src 'self'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "object-src 'none'",
      ].join("; "),
    );
    ctx.set("x-content-type-options", "nosniff");
    ctx.set("referrer-policy", "no-referrer");
    ctx.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    ctx.set("cross-origin-opener-policy", "same-origin");
    ctx.set("cross-origin-resource-policy", "same-origin");
    ctx.set("x-frame-options", "DENY");
    if (production) ctx.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    await next();
  };
}
