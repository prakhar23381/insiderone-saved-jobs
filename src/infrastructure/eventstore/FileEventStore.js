// @ts-check
// An append-only log on disk.
//
//   <dir>/events.ndjson   one commit per line: {"c":7,"stream":"<user>","events":[...]}
//   <dir>/snapshot.json   projection state + where in the log it was taken
//
// A commit is one line, written and fsync'd in one go, so a batch is all-or-nothing.
// A line only counts once its newline is on disk. On open, a torn last line (from a crash
// mid-write) is cut off, so the next append starts on a clean line.
import { mkdir, open, readFile, rename, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BaseEventStore } from "./BaseEventStore.js";

/** @typedef {import("./BaseEventStore.js").Commit} Commit @typedef {import("./BaseEventStore.js").Snapshot} Snapshot */

export class FileEventStore extends BaseEventStore {
  /**
   * @param {{ dir: string, fsync?: boolean, logger?: import("../../application/ports/Logger.js").Logger }} options
   */
  constructor({ dir, fsync = true, logger }) {
    super();
    this.dir = dir;
    this.fsync = fsync;
    this.logger = logger;
    this.logPath = join(dir, "events.ndjson");
    this.snapshotPath = join(dir, "snapshot.json");
    /** @type {import("node:fs/promises").FileHandle | null} */
    this.handle = null;
    /** Bytes of the log known to be good. A failed write is cut back to this. */
    this.size = 0;
  }

  async _load() {
    await mkdir(this.dir, { recursive: true });
    /** @type {Snapshot | null} */
    let snapshot = null;
    try {
      snapshot = JSON.parse(await readFile(this.snapshotPath, "utf8"));
    } catch (err) {
      if (/** @type {any} */ (err).code !== "ENOENT") {
        this.logger?.warn("snapshot unreadable, replaying the whole log", { error: String(err) });
      }
    }

    let raw = "";
    try {
      raw = await readFile(this.logPath, "utf8");
    } catch (err) {
      if (/** @type {any} */ (err).code !== "ENOENT") throw err;
    }

    // Everything after the last newline is a torn write: drop it.
    const end = raw.lastIndexOf("\n") + 1;
    if (end < raw.length) {
      this.logger?.warn("cut a torn line off the end of the event log", { bytes: raw.length - end });
      await truncate(this.logPath, Buffer.byteLength(raw.slice(0, end)));
    }
    /** @type {Commit[]} */
    const commits = [];
    for (const line of raw.slice(0, end).split("\n")) {
      if (line) commits.push(JSON.parse(line));
    }

    // A snapshot newer than the log means the log was lost or replaced; trust the log.
    if (snapshot && commits.length && commits[commits.length - 1].c < snapshot.lastCommit) snapshot = null;

    this.size = Buffer.byteLength(raw.slice(0, end));
    this.handle = await open(this.logPath, "a");
    return { snapshot, commits };
  }

  /** @param {Commit} commit */
  async _persist(commit) {
    if (!this.handle) throw new Error("Event store is not open");
    const line = JSON.stringify(commit) + "\n";
    try {
      await this.handle.write(line);
      if (this.fsync) await this.handle.datasync();
    } catch (err) {
      // Undo a partial write, so a failed commit can never come back on the next open.
      await truncate(this.logPath, this.size).catch(() => {});
      throw err;
    }
    this.size += Buffer.byteLength(line);
  }

  /** @param {Snapshot} snapshot */
  async _saveSnapshot(snapshot) {
    await atomicWrite(this.snapshotPath, JSON.stringify(snapshot));
  }

  /** Rewrite the log without the commits the snapshot already covers. */
  async _compact() {
    let snapshot;
    try {
      snapshot = JSON.parse(await readFile(this.snapshotPath, "utf8"));
    } catch {
      return { removed: 0 }; // no snapshot, nothing is safe to drop
    }
    const lines = (await readFile(this.logPath, "utf8")).split("\n").filter(Boolean);
    const keep = lines.filter((l) => JSON.parse(l).c > snapshot.lastCommit);
    await this.handle?.close();
    const data = keep.map((l) => l + "\n").join("");
    await atomicWrite(this.logPath, data);
    this.size = Buffer.byteLength(data);
    this.handle = await open(this.logPath, "a");
    return { removed: lines.length - keep.length };
  }

  async _close() {
    await this.handle?.close();
    this.handle = null;
  }
}

/** Write to a temp file, fsync it, then rename over the target. @param {string} path @param {string} data */
async function atomicWrite(path, data) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  const fh = await open(tmp, "r+");
  try {
    await fh.datasync();
  } finally {
    await fh.close();
  }
  await rename(tmp, path);
}
