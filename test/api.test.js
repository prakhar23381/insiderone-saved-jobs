// End to end: starts the real server on a free port, with saved jobs in a temp folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApp } from "../server.js";

let dir, savedPath;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "saved-api-"));
  savedPath = join(dir, "saved.json");
});
after(() => rm(dir, { recursive: true, force: true }));

async function start() {
  const server = createApp({ savedPath }).listen(0);
  await once(server, "listening");
  const base = `http://localhost:${server.address().port}`;
  const call = (method, path) => fetch(base + path, { method });
  return { call, close: () => new Promise((r) => server.close(r)) };
}

test("save, list and remove", async () => {
  const { call, close } = await start();
  try {
    assert.deepEqual(await (await call("GET", "/api/saved")).json(), []);

    const put = await call("PUT", "/api/saved/j2");
    assert.equal(put.status, 201);
    assert.deepEqual(await put.json(), { id: "j2", saved: true });

    const again = await call("PUT", "/api/saved/j2");
    assert.equal(again.status, 200);

    const list = await (await call("GET", "/api/saved")).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].company, "Kite Learning");

    assert.equal((await call("DELETE", "/api/saved/j2")).status, 204);
    assert.equal((await call("DELETE", "/api/saved/j2")).status, 204);
    assert.deepEqual(await (await call("GET", "/api/saved")).json(), []);
  } finally {
    await close();
  }
});

test("saving an unknown job gives 404", async () => {
  const { call, close } = await start();
  try {
    const res = await call("PUT", "/api/saved/nope");
    assert.equal(res.status, 404);
    assert.match((await res.json()).error, /nope/);
  } finally {
    await close();
  }
});

test("saved jobs are still there after a restart", async () => {
  const first = await start();
  await first.call("PUT", "/api/saved/j5");
  await first.close();

  const second = await start();
  try {
    const list = await (await second.call("GET", "/api/saved")).json();
    assert.deepEqual(list.map((j) => j.id), ["j5"]);
  } finally {
    await second.call("DELETE", "/api/saved/j5");
    await second.close();
  }
});

test("wrong methods give 405, bad ids give 400 or 404", async () => {
  const { call, close } = await start();
  try {
    const post = await call("POST", "/api/saved/j1");
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "PUT, DELETE");
    assert.equal((await call("DELETE", "/api/saved")).status, 405);
    assert.equal((await call("PUT", "/api/saved/%E0%A4")).status, 400);
    assert.equal((await call("PUT", "/api/saved/j1%2Fx")).status, 404);
  } finally {
    await close();
  }
});

test("the jobs list still works", async () => {
  const { call, close } = await start();
  try {
    const jobs = await (await call("GET", "/api/jobs?q=remote")).json();
    assert.deepEqual(jobs.map((j) => j.id), ["j1", "j3", "j6", "j8"]);
  } finally {
    await close();
  }
});
