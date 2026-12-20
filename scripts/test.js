// Run test files under the given folders (default: test/), on any Node from 20 up.
// Node 22 dropped directory arguments for --test and Node 20 has no glob support,
// so this finds the files itself and hands them to `node --test`.
//
//   node scripts/test.js                         all tests
//   node scripts/test.js test/unit test/property only these folders
//   node scripts/test.js --coverage              with coverage
import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith("--"));
const roots = args.filter((a) => !a.startsWith("--"));

/** @param {string} p @returns {string[]} */
const find = (p) =>
  statSync(p).isDirectory()
    ? readdirSync(p).sort().flatMap((name) => (name === "__snapshots__" ? [] : find(join(p, name))))
    : p.endsWith(".test.js")
      ? [p]
      : [];

const files = (roots.length ? roots : ["test"]).flatMap(find);
const nodeFlags = flags.map((f) => (f === "--coverage" ? "--experimental-test-coverage" : f));
const child = spawn(process.execPath, ["--test", ...nodeFlags, ...files], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
