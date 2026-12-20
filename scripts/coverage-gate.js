// Run every test with coverage and fail below the thresholds (PLAN.md section 15).
// Works on Node 20 too, which has no --test-coverage-lines flag: it reads the
// "all files" row of the coverage report instead.
import { spawnSync } from "node:child_process";

const MIN_LINES = Number(process.env.COVERAGE_LINES ?? 95);
const MIN_BRANCHES = Number(process.env.COVERAGE_BRANCHES ?? 90);

const run = spawnSync(process.execPath, ["scripts/test.js", "--coverage"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const out = run.stdout + run.stderr;
if (run.status !== 0) {
  process.stdout.write(out);
  console.error("coverage-gate: tests failed");
  process.exit(1);
}
const row = out.split("\n").find((l) => /all files/.test(l));
if (!row) {
  console.error("coverage-gate: no coverage summary found");
  process.exit(1);
}
const [lines, branches, funcs] = row.split("|").slice(1, 4).map(Number);
console.log(`coverage: lines ${lines}% (min ${MIN_LINES}), branches ${branches}% (min ${MIN_BRANCHES}), functions ${funcs}%`);
if (lines < MIN_LINES || branches < MIN_BRANCHES) {
  console.error("coverage-gate: below threshold");
  process.exit(1);
}
