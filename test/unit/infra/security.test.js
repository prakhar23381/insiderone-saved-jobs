import { test } from "node:test";
import assert from "node:assert/strict";
import { createSigner, safeEqual } from "../../../src/infrastructure/security/signing.js";
import { createUndoTokens } from "../../../src/infrastructure/security/undoTokens.js";

const signer = createSigner("s".repeat(32));

test("signatures verify, and fail if payload, mac or purpose change", () => {
  const token = signer.sign("session", "user-1");
  assert.equal(signer.verify("session", token), "user-1");
  assert.equal(signer.verify("undo", token), null, "purpose is bound in");
  assert.equal(signer.verify("session", token.replace("user-1", "user-2")), null);
  assert.equal(signer.verify("session", token.slice(0, -2) + "xx"), null);
  assert.equal(signer.verify("session", "no-dot"), null);
  assert.equal(createSigner("t".repeat(32)).verify("session", token), null, "other secret");
});

test("safeEqual handles different lengths", () => {
  assert.ok(safeEqual("abc", "abc"));
  assert.ok(!safeEqual("abc", "abcd"));
});

test("log hashes are stable and do not reveal the id", () => {
  assert.equal(signer.hashForLogs("u"), signer.hashForLogs("u"));
  assert.ok(!signer.hashForLogs("user-123").includes("123"));
});

test("undo tokens: redeem, expiry, other user, forgery", () => {
  const undo = createUndoTokens(signer, { ttlMs: 1000 });
  const entry = { savedAt: "2026-01-01T00:00:00.000Z", note: "n", tags: ["t"] };
  const now = new Date("2026-01-01T00:00:00Z");
  const token = undo.issue({ userId: "u1", jobId: "j1", entry, now });
  assert.deepEqual(undo.redeem(token, { userId: "u1", now }), { ok: true, jobId: "j1", entry });
  assert.deepEqual(undo.redeem(token, { userId: "u2", now }), { ok: false, reason: "other_user" });
  assert.deepEqual(undo.redeem(token, { userId: "u1", now: new Date(now.getTime() + 1001) }), { ok: false, reason: "expired" });
  assert.deepEqual(undo.redeem(token + "x", { userId: "u1", now }), { ok: false, reason: "invalid" });
  const garbage = signer.sign("undo", "%%%");
  assert.deepEqual(undo.redeem(garbage, { userId: "u1", now }), { ok: false, reason: "invalid" });
});
