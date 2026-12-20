// @ts-check
// The read model: every user's saved list, built by folding events through the aggregate.
// Rebuilt from the event log on start-up (or from a snapshot plus the events after it).
import { apply, emptyState } from "../../domain/savedList.js";

/**
 * @typedef {import("../../domain/savedList.js").SavedListState} SavedListState
 * @typedef {import("../../application/ports/EventStore.js").StoredEvent} StoredEvent
 * @typedef {(change: { userId: string, version: number, events: StoredEvent[] }) => void} ChangeListener
 */

export class SavedListProjection {
  constructor() {
    /** @type {Map<string, SavedListState>} */
    this.lists = new Map();
    /** @type {Set<ChangeListener>} */
    this.listeners = new Set();
    this.totalSaved = 0;
  }

  /** @param {string} userId @returns {SavedListState} */
  get(userId) {
    return this.lists.get(userId) ?? emptyState();
  }

  /** @param {StoredEvent[]} events */
  applyEvents(events) {
    /** @type {Map<string, StoredEvent[]>} */
    const byUser = new Map();
    for (const e of events) {
      const before = this.get(e.stream);
      const after = apply(before, e);
      this.totalSaved += after.items.size - before.items.size;
      this.lists.set(e.stream, after);
      byUser.set(e.stream, [...(byUser.get(e.stream) ?? []), e]);
    }
    for (const [userId, list] of byUser) {
      const version = this.get(userId).version;
      for (const fn of this.listeners) fn({ userId, version, events: list });
    }
  }

  /** @param {ChangeListener} fn */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  users() {
    return this.lists.size;
  }

  toJSON() {
    return {
      lists: [...this.lists].map(([userId, s]) => [userId, { version: s.version, items: [...s.items] }]),
    };
  }

  /** @param {any} json */
  static fromJSON(json) {
    const p = new SavedListProjection();
    for (const [userId, s] of json?.lists ?? []) {
      const state = { version: s.version, items: new Map(s.items) };
      p.lists.set(userId, state);
      p.totalSaved += state.items.size;
    }
    return p;
  }
}
