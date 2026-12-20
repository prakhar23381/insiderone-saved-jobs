// Snapshot testing: compare a value with the one saved in test/__snapshots__/<name>.json.
// A missing snapshot is written; UPDATE_SNAPSHOTS=1 rewrites them all.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const DIR = new URL("../test/__snapshots__/", import.meta.url);

/** @param {string} name @param {unknown} value */
export function matchSnapshot(name, value) {
  mkdirSync(DIR, { recursive: true });
  const file = new URL(`${name}.json`, DIR);
  const actual = JSON.parse(JSON.stringify(value));
  if (process.env.UPDATE_SNAPSHOTS === "1" || !existsSync(file)) {
    writeFileSync(file, JSON.stringify(actual, null, 2) + "\n");
    return;
  }
  const expected = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(actual, expected, `Snapshot ${name} changed. If that is intended, run UPDATE_SNAPSHOTS=1 npm test.`);
}
