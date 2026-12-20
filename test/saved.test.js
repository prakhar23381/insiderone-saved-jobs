import { test } from "node:test";
import assert from "node:assert/strict";
import { loadJobs } from "../lib/jobs.js";
import { addSaved, isSaved, listSaved, removeSaved } from "../lib/saved.js";

const jobs = await loadJobs();
const at = (s) => new Date(`2026-01-01T00:00:${s}Z`);

test("addSaved saves a job and records when", () => {
  const { saved, status } = addSaved([], jobs, "j2", at("05"));
  assert.equal(status, "added");
  assert.deepEqual(saved, [{ id: "j2", savedAt: "2026-01-01T00:00:05.000Z" }]);
});

test("saving the same job twice keeps one entry", () => {
  const first = addSaved([], jobs, "j2", at("01")).saved;
  const second = addSaved(first, jobs, "j2", at("02"));
  assert.equal(second.status, "exists");
  assert.equal(second.saved, first);
});

test("an unknown job is not saved", () => {
  const { saved, status } = addSaved([], jobs, "nope");
  assert.equal(status, "not_found");
  assert.deepEqual(saved, []);
});

test("removeSaved removes, and removing an unsaved job changes nothing", () => {
  const saved = addSaved([], jobs, "j2", at("01")).saved;
  assert.deepEqual(removeSaved(saved, "j2"), []);
  assert.equal(removeSaved(saved, "j5"), saved);
  assert.ok(isSaved(saved, "j2"));
  assert.ok(!isSaved(saved, "j5"));
});

test("listSaved gives full jobs, newest first, and skips jobs that are gone", () => {
  const saved = [
    { id: "j1", savedAt: at("01").toISOString() },
    { id: "gone", savedAt: at("02").toISOString() },
    { id: "j6", savedAt: at("03").toISOString() },
  ];
  const list = listSaved(saved, jobs);
  assert.deepEqual(list.map((j) => j.id), ["j6", "j1"]);
  assert.equal(list[0].company, "Orbit Logistics");
  assert.equal(list[0].savedAt, "2026-01-01T00:00:03.000Z");
});

test("the input list is never changed", () => {
  const saved = Object.freeze([Object.freeze({ id: "j1", savedAt: at("01").toISOString() })]);
  addSaved(saved, jobs, "j2");
  removeSaved(saved, "j1");
  listSaved(saved, jobs);
  assert.equal(saved.length, 1);
});
