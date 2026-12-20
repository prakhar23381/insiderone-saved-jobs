import { test } from "node:test";
import assert from "node:assert/strict";
import { Router } from "../../../src/http/router.js";

const r = new Router()
  .add("GET", "/api/v1/saved", "list")
  .add("GET", "/api/v1/saved/:jobId", "get")
  .add("PUT", "/api/v1/saved/:jobId", "put")
  .add("GET", "/api/v1/saved/stream", "stream")
  .add("POST", "/api/v1/saved/undo", "undo")
  .add("POST", "/api/v1/saved:batch", "batch");

test("literal segments win; params are decoded", () => {
  assert.deepEqual(r.find("GET", "/api/v1/saved/stream"), { handler: "stream", params: {} });
  assert.deepEqual(r.find("GET", "/api/v1/saved/j%2D1"), { handler: "get", params: { jobId: "j-1" } });
  assert.deepEqual(r.find("POST", "/api/v1/saved:batch"), { handler: "batch", params: {} });
});

test("a literal without the method falls back to the param route", () => {
  assert.deepEqual(r.find("PUT", "/api/v1/saved/undo"), { handler: "put", params: { jobId: "undo" } });
  assert.deepEqual(r.find("GET", "/api/v1/saved/undo"), { handler: "get", params: { jobId: "undo" } });
});

test("HEAD uses GET; unknown paths are null; wrong methods list what is allowed", () => {
  assert.equal(r.find("HEAD", "/api/v1/saved").handler, "list");
  assert.equal(r.find("GET", "/nope"), null);
  assert.equal(r.find("GET", "/api/v1/saved/a/b"), null);
  assert.deepEqual(r.find("DELETE", "/api/v1/saved"), { allowed: ["GET", "HEAD"] });
  assert.deepEqual(r.find("DELETE", "/api/v1/saved/j1"), { allowed: ["GET", "HEAD", "PUT"] });
  assert.deepEqual(r.find("PATCH", "/api/v1/saved/stream"), { allowed: ["GET", "HEAD", "PUT"] });
});

test("broken percent-encoding throws URIError; trailing slashes are ignored", () => {
  assert.throws(() => r.find("GET", "/api/v1/saved/%E0%A4"), URIError);
  assert.equal(r.find("GET", "/api/v1/saved/").handler, "list");
});

test("clashing or duplicate routes are refused at start-up", () => {
  assert.throws(() => new Router().add("GET", "/a/:x", 1).add("GET", "/a/:y/z", 2), /clashes/);
  assert.throws(() => new Router().add("GET", "/a", 1).add("GET", "/a", 2), /twice/);
});
