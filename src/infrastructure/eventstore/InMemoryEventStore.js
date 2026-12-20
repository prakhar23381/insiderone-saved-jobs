// @ts-check
// Keeps everything in memory. For tests and for trying the app without a disk.
import { BaseEventStore } from "./BaseEventStore.js";

/** @typedef {import("./BaseEventStore.js").Commit} Commit @typedef {import("./BaseEventStore.js").Snapshot} Snapshot */

export class InMemoryEventStore extends BaseEventStore {
  constructor() {
    super();
    /** @type {Commit[]} */
    this.commits = [];
    /** @type {Snapshot | null} */
    this.snapshot = null;
  }

  async _load() {
    return { snapshot: structuredClone(this.snapshot), commits: structuredClone(this.commits) };
  }

  /** @param {Commit} commit */
  async _persist(commit) {
    this.commits.push(structuredClone(commit));
  }

  /** @param {Snapshot} snapshot */
  async _saveSnapshot(snapshot) {
    this.snapshot = structuredClone(snapshot);
  }

  async _compact() {
    const keepAfter = this.snapshot?.lastCommit ?? 0;
    const before = this.commits.length;
    this.commits = this.commits.filter((c) => c.c > keepAfter);
    return { removed: before - this.commits.length };
  }
}
