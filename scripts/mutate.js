// Light mutation testing (PLAN.md section 15). For each operator in src/domain, flip it
// (=== to !==, < to <=, && to ||, ...) one at a time, run the domain and use-case tests,
// and check that they fail. A mutant that survives points at a missing test.
// The original file is always put back, even on Ctrl-C.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = "src/domain";
const TESTS = ["test/unit/domain", "test/unit/app", "test/property"];
const SWAPS = [
  [" === ", " !== "], [" !== ", " === "],
  [" <= ", " < "], [" >= ", " > "], [" < ", " <= "], [" > ", " >= "],
  [" && ", " || "], [" || ", " && "],
  [" + 1", " - 1"], [" - 1", " + 1"],
];

let restore = () => {};
process.on("SIGINT", () => { restore(); process.exit(130); });

const survivors = [];
let killed = 0;
for (const file of readdirSync(DIR).filter((f) => f.endsWith(".js")).map((f) => join(DIR, f))) {
  const source = readFileSync(file, "utf8");
  restore = () => writeFileSync(file, source);
  const lines = source.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments
    for (const [from, to] of SWAPS) {
      if (!line.includes(from)) continue;
      const mutated = [...lines];
      mutated[i] = line.replace(from, to);
      writeFileSync(file, mutated.join("\n"));
      const run = spawnSync(process.execPath, ["scripts/test.js", ...TESTS], { encoding: "utf8" });
      if (run.status === 0) survivors.push(`${file}:${i + 1}  ${from.trim()} -> ${to.trim()}  ${line.trim()}`);
      else killed += 1;
    }
  });
  restore();
}

const total = killed + survivors.length;
console.log(`mutants: ${total}, killed: ${killed}, survived: ${survivors.length} (score ${((killed / total) * 100).toFixed(1)}%)`);
for (const s of survivors) console.log("  survived  " + s);
const MIN = Number(process.env.MUTATION_MIN ?? 80);
process.exit((killed / total) * 100 >= MIN ? 0 : 1);
