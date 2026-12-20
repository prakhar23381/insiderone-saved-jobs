// @ts-check
// HMAC-SHA256 signing for cookies and tokens. Compares in constant time.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** @param {string} secret */
export function createSigner(secret) {
  /** @param {string} purpose @param {string} payload */
  const mac = (purpose, payload) => createHmac("sha256", secret).update(`${purpose}\n${payload}`).digest("base64url");
  return {
    /** "<payload>.<mac>". The purpose stops a token made for one use being replayed in another. @param {string} purpose @param {string} payload */
    sign: (purpose, payload) => `${payload}.${mac(purpose, payload)}`,
    /** @param {string} purpose @param {string} token @returns {string | null} the payload, or null if forged */
    verify(purpose, token) {
      const dot = token.lastIndexOf(".");
      if (dot <= 0) return null;
      const payload = token.slice(0, dot);
      return safeEqual(token.slice(dot + 1), mac(purpose, payload)) ? payload : null;
    },
    /** A stable, non-reversible id for logs. @param {string} value */
    hashForLogs: (value) => createHash("sha256").update(`${secret}:${value}`).digest("hex").slice(0, 12),
  };
}

/** @param {string} a @param {string} b */
export function safeEqual(a, b) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** @typedef {ReturnType<typeof createSigner>} Signer */
