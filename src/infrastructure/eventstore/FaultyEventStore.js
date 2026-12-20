// @ts-check
// A test double: wraps a real store and fails or slows appends on purpose.
import { BaseEventStore } from "./BaseEventStore.js";

export class StorageUnavailable extends Error {
  /** @param {string} reason */
  constructor(reason) {
    super(`Storage unavailable: ${reason}`);
    this.code = "storage_unavailable";
  }
}

/** @typedef {"fsync" | "disk-full" | null} Fault */

export class FaultyEventStore extends BaseEventStore {
  /**
   * @param {BaseEventStore} inner
   * @param {{ failOn?: (appendNumber: number) => Fault, delayMs?: number }} [options]
   */
  constructor(inner, { failOn = () => null, delayMs = 0 } = {}) {
    super();
    this.inner = inner;
    this.failOn = failOn;
    this.delayMs = delayMs;
    this.appends = 0;
  }

  _load() {
    return this.inner._load();
  }

  /** @param {import("./BaseEventStore.js").Commit} commit */
  async _persist(commit) {
    this.appends += 1;
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const fault = this.failOn(this.appends);
    if (fault === "fsync") throw new StorageUnavailable("fsync failed (EIO)");
    if (fault === "disk-full") throw new StorageUnavailable("no space left on device (ENOSPC)");
    return this.inner._persist(commit);
  }

  /** @param {import("./BaseEventStore.js").Snapshot} s */
  _saveSnapshot(s) {
    return this.inner._saveSnapshot(s);
  }
  _compact() {
    return this.inner._compact();
  }
  _close() {
    return this.inner._close();
  }
}
