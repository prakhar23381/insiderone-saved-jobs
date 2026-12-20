// @ts-check
// Undo tokens: everything needed to put a removed job back, signed so it cannot be forged,
// with an expiry. Nothing is stored on the server.

/**
 * @typedef {{ u: string, j: string, e: import("../../domain/events.js").Entry, x: number }} UndoPayload
 * @param {import("./signing.js").Signer} signer
 * @param {{ ttlMs: number }} options
 */
export function createUndoTokens(signer, { ttlMs }) {
  return {
    /** @param {{ userId: string, jobId: string, entry: UndoPayload["e"], now: Date }} input */
    issue({ userId, jobId, entry, now }) {
      /** @type {UndoPayload} */
      const payload = { u: userId, j: jobId, e: entry, x: now.getTime() + ttlMs };
      return signer.sign("undo", Buffer.from(JSON.stringify(payload)).toString("base64url"));
    },
    /**
     * @param {string} token @param {{ userId: string, now: Date }} ctx
     * @returns {{ ok: true, jobId: string, entry: UndoPayload["e"] } | { ok: false, reason: "invalid" | "expired" | "other_user" }}
     */
    redeem(token, { userId, now }) {
      const raw = signer.verify("undo", token);
      if (!raw) return { ok: false, reason: "invalid" };
      /** @type {UndoPayload} */
      let p;
      try {
        p = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
      } catch {
        return { ok: false, reason: "invalid" };
      }
      if (p.u !== userId) return { ok: false, reason: "other_user" };
      if (now.getTime() > p.x) return { ok: false, reason: "expired" };
      return { ok: true, jobId: p.j, entry: p.e };
    },
  };
}
