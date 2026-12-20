// @ts-check
// The jobs, from jobs.json. Reloads when the file changes (if watch is on).
import { createHash } from "node:crypto";
import { watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** @typedef {import("../../application/ports/JobCatalog.js").Job} Job */

export class JsonJobCatalog {
  /** @param {{ path?: string | URL, watch?: boolean, logger?: import("../../application/ports/Logger.js").Logger }} [options] */
  constructor({ path = new URL("../../../jobs.json", import.meta.url), watch: shouldWatch = false, logger } = {}) {
    this.path = path instanceof URL ? fileURLToPath(path) : path;
    this.shouldWatch = shouldWatch;
    this.logger = logger;
    /** @type {Job[]} */
    this.jobs = [];
    /** @type {Map<string, Job>} */
    this.byId = new Map();
    this.rev = "";
    /** @type {import("node:fs").FSWatcher | null} */
    this.watcher = null;
  }

  async load() {
    // One read: the revision hash must describe exactly the jobs that were parsed.
    const raw = await readFile(this.path);
    /** @type {Job[]} */
    const jobs = JSON.parse(raw.toString("utf8"));
    this.jobs = jobs;
    this.byId = new Map(jobs.map((/** @type {Job} */ j) => [j.id, j]));
    this.rev = createHash("sha256").update(raw).digest("base64url").slice(0, 12);
    if (this.shouldWatch && !this.watcher) {
      /** @type {NodeJS.Timeout | undefined} */
      let timer;
      this.watcher = watch(this.path, () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.load()
            .then(() => this.logger?.info("jobs reloaded", { count: this.jobs.length, revision: this.rev }))
            .catch((err) => this.logger?.error("jobs reload failed, keeping the old list", { error: String(err) }));
        }, 100);
      });
      this.watcher.unref();
    }
  }

  /** @param {string} id */
  has(id) {
    return this.byId.has(id);
  }

  /** @param {string} id */
  get(id) {
    return this.byId.get(id) ?? null;
  }

  all() {
    return this.jobs;
  }

  revision() {
    return this.rev;
  }

  close() {
    this.watcher?.close();
    this.watcher = null;
  }
}
