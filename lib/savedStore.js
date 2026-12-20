// Keeps the saved list in a JSON file.
// Writes go to a temp file and are then renamed, so a crash never leaves half a file.
// Changes run one at a time, so two quick saves cannot overwrite each other.
import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export async function readSaved(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    // A broken file should not take the site down. Start again with an empty list.
    console.error(`Could not read ${path}, starting with no saved jobs`);
    return [];
  }
}

export async function writeSaved(path, saved) {
  if (path instanceof URL) path = fileURLToPath(path);
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(saved, null, 2) + "\n");
  await rename(tmp, path);
}

/** A store for one file. update(fn) reads the list, applies fn and writes the result. */
export function createSavedStore(path) {
  let queue = Promise.resolve();
  return {
    read: () => queue.then(() => readSaved(path)),
    update(fn) {
      const run = queue.then(async () => {
        const current = await readSaved(path);
        const result = fn(current);
        // fn returns { saved, ... }. Only write when it gave back a new list.
        if (result.saved !== current) await writeSaved(path, result.saved);
        return result;
      });
      queue = run.catch(() => {}); // one failed change must not block the next
      return run;
    },
  };
}
