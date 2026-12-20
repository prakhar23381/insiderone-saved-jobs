import { test } from "node:test";
import assert from "node:assert/strict";
import { schemas } from "../../../src/http/schemas.js";
import { validate } from "../../../src/http/validate.js";

const root = { components: { schemas } };
const paths = (errors) => errors.map((e) => e.path);

test("types, including integer, null and unions", () => {
  assert.deepEqual(validate({ type: "integer" }, 1.5).length, 1);
  assert.deepEqual(validate({ type: "number" }, NaN).length, 1);
  assert.deepEqual(validate({ type: ["string", "null"] }, null), []);
  assert.deepEqual(validate({ type: "boolean" }, "true")[0].message, "must be boolean");
  assert.deepEqual(validate({ type: "array" }, {})[0].message, "must be array");
  assert.deepEqual(validate({ type: "object" }, [])[0].message, "must be object");
  assert.throws(() => validate({ type: "date" }, 1), /Unknown schema type/);
});

test("strings: length counts characters, pattern, format", () => {
  assert.deepEqual(validate({ type: "string", maxLength: 2 }, "नौ"), []); // 2 code points, 2 chars
  assert.equal(validate({ type: "string", maxLength: 1 }, "😀😀").length, 1);
  assert.equal(validate({ type: "string", minLength: 2 }, "a").length, 1);
  assert.equal(validate({ type: "string", pattern: "^a+$" }, "ab").length, 1);
  assert.deepEqual(validate({ type: "string", format: "date-time" }, "2026-01-01T00:00:00.000Z"), []);
  assert.equal(validate({ type: "string", format: "date-time" }, "2026-13-45T00:00:00Z").length, 1);
});

test("numbers, enums and const", () => {
  assert.equal(validate({ minimum: 1 }, 0).length, 1);
  assert.equal(validate({ maximum: 1 }, 2).length, 1);
  assert.equal(validate({ enum: ["a", "b"] }, "c").length, 1);
  assert.equal(validate({ const: true }, false).length, 1);
});

test("arrays: size, uniqueness and items with paths", () => {
  const s = { type: "array", minItems: 1, maxItems: 2, uniqueItems: true, items: { type: "string" } };
  assert.equal(validate(s, []).length, 1);
  assert.equal(validate(s, ["a", "b", "c"]).length, 1);
  assert.equal(validate(s, ["a", "a"]).length, 1);
  assert.deepEqual(paths(validate(s, ["a", 2])), ["/1"]);
});

test("objects: required, unknown fields, minProperties, additionalProperties schema", () => {
  const s = { type: "object", required: ["a"], minProperties: 1, properties: { a: { type: "string" } }, additionalProperties: false };
  assert.deepEqual(paths(validate(s, {})).sort(), ["(root)", "/a"]);
  assert.deepEqual(paths(validate(s, { a: "x", b: 1 })), ["/b"]);
  assert.deepEqual(paths(validate({ type: "object", additionalProperties: { type: "number" } }, { x: "no" })), ["/x"]);
});

test("oneOf, anyOf, booleans and $ref", () => {
  assert.equal(validate({ oneOf: [{ type: "string" }, { type: "string" }] }, "a")[0].message, "matches more than one allowed shape");
  assert.equal(validate({ oneOf: [{ type: "string" }] }, 1)[0].message, "does not match any allowed shape");
  assert.equal(validate({ anyOf: [{ type: "string" }, { type: "number" }] }, true).length, 1);
  assert.deepEqual(validate(true, 1), []);
  assert.equal(validate(false, 1).length, 1);
  assert.deepEqual(validate({ $ref: "#/components/schemas/JobId" }, "j1", { root }), []);
  assert.throws(() => validate({ $ref: "#/nope" }, 1, { root }), /Unresolved/);
  assert.throws(() => validate({ $ref: "http://x" }, 1), /Only local/);
});

test("the real request schemas", () => {
  assert.deepEqual(validate(schemas.SaveRequest, { note: "n", tags: ["Remote", " x "] }, { root }), []);
  assert.deepEqual(paths(validate(schemas.SaveRequest, { tags: ["bad tag!"] }, { root })), ["/tags/0"]);
  assert.deepEqual(validate(schemas.BatchRequest, { operations: [{ op: "save", jobId: "j1" }, { op: "unsave", jobId: "j2" }] }, { root }), []);
  assert.equal(validate(schemas.BatchRequest, { operations: [{ op: "note", jobId: "j1" }] }, { root }).length, 1);
  assert.equal(validate(schemas.BatchRequest, { operations: [] }, { root }).length, 1);
  assert.equal(validate(schemas.PatchRequest, {}, { root }).length, 1);
});
