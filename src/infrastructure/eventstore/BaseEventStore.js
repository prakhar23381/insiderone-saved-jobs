// @ts-check
// Shared logic for event stores: version checks, sequence numbers, one-at-a-time appends,
// and telling subscribers. Adapters supply how commits are kept (_persist, _load, ...).
import { VersionConflict } from "../../domain/errors.js";

/**
 * @typedef {import("../../application/ports/EventStore.js").StoredEvent} StoredEvent
 * @typedef {import("../../domain/events.js").DomainEvent} DomainEvent
 * @typedef {{ c: number, stream: string, events: StoredEvent[] }} Commit
 * @typedef {{ lastSeq: number, lastCommit: number, versions: Record<string, number>, state: unknown }} Snapshot
 */

export class BaseEventStore {
  constructor() {
    /** @type {Map<string, number>} */
    this.versions = new Map();
    this.lastSeq = 0;
    this.lastCommit = 0;
    this.appendsSinceSnapshot = 0;
    /** @type {Set<(events: StoredEvent[]) => void>} */
    this.listeners = new Set();
    /** @type {Promise<unknown>} */
    this.queue = Promise.resolve();
    this.opened = false;
  }

  /** @returns {Promise<import("../../application/ports/EventStore.js").OpenResult>} */
  async open() {
    const { snapshot, commits } = await this._load();
    this.versions = new Map(Object.entries(snapshot?.versions ?? {}));
    this.lastSeq = snapshot?.lastSeq ?? 0;
    this.lastCommit = snapshot?.lastCommit ?? 0;
    /** @type {StoredEvent[]} */
    const events = [];
    for (const commit of commits) {
      if (commit.c <= this.lastCommit) continue; // already in the snapshot
      this.#track(commit);
      events.push(...commit.events);
    }
    this.opened = true;
    return { snapshot: snapshot?.state ?? null, events };
  }

  /**
   * @param {string} stream
   * @param {DomainEvent[]} events
   * @param {{ expectedVersion: number }} opts
   * @returns {Promise<StoredEvent[]>}
   */
  append(stream, events, { expectedVersion }) {
    if (!this.opened) return Promise.reject(new Error("Event store is not open"));
    const run = this.queue.then(async () => {
      const actual = this.versionOf(stream);
      if (actual !== expectedVersion) throw new VersionConflict(expectedVersion, actual);
      if (events.length === 0) return [];
      /** @type {Commit} */
      const commit = {
        c: this.lastCommit + 1,
        stream,
        events: events.map((e, i) => ({ ...e, seq: this.lastSeq + 1 + i, stream, sv: actual + 1 + i })),
      };
      await this._persist(commit); // throws: nothing below runs, so state is unchanged
      this.#track(commit);
      this.appendsSinceSnapshot += 1;
      for (const listener of this.listeners) listener(commit.events);
      return commit.events;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** @param {string} stream */
  versionOf(stream) {
    return this.versions.get(stream) ?? 0;
  }

  /** @param {(events: StoredEvent[]) => void} listener */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** @param {unknown} state */
  saveSnapshot(state) {
    const run = this.queue.then(async () => {
      /** @type {Snapshot} */
      const snapshot = {
        lastSeq: this.lastSeq,
        lastCommit: this.lastCommit,
        versions: Object.fromEntries(this.versions),
        state,
      };
      await this._saveSnapshot(snapshot);
      this.appendsSinceSnapshot = 0;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  compact() {
    const run = this.queue.then(() => this._compact());
    this.queue = run.catch(() => {});
    return run;
  }

  stats() {
    return { lastSeq: this.lastSeq, streams: this.versions.size, appendsSinceSnapshot: this.appendsSinceSnapshot };
  }

  async close() {
    await this.queue;
    this.listeners.clear();
    this.opened = false;
    await this._close();
  }

  /** @param {Commit} commit */
  #track(commit) {
    const last = commit.events.at(-1);
    if (!last) return;
    this.versions.set(commit.stream, last.sv);
    this.lastSeq = last.seq;
    this.lastCommit = commit.c;
  }

  // ----- for adapters -----
  /** @returns {Promise<{ snapshot: Snapshot | null, commits: Commit[] }>} */
  async _load() {
    throw new Error("not implemented");
  }
  /** @param {Commit} _commit @returns {Promise<void>} */
  async _persist(_commit) {
    throw new Error("not implemented");
  }
  /** @param {Snapshot} _snapshot @returns {Promise<void>} */
  async _saveSnapshot(_snapshot) {
    throw new Error("not implemented");
  }
  /** @returns {Promise<{ removed: number }>} */
  async _compact() {
    return { removed: 0 };
  }
  async _close() {}
}
