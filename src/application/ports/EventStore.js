// @ts-check
// Port: where events are kept. Adapters live in src/infrastructure/eventstore/.

/**
 * A stored event: the domain event plus where it sits in the log.
 * @typedef {import("../../domain/events.js").DomainEvent & { seq: number, stream: string, sv: number }} StoredEvent
 *
 * @typedef {object} OpenResult
 * @property {unknown} snapshot   Projection state saved with the last snapshot, or null.
 * @property {StoredEvent[]} events Events written after that snapshot, in order.
 *
 * @typedef {object} EventStore
 * @property {() => Promise<OpenResult>} open
 * @property {(stream: string, events: import("../../domain/events.js").DomainEvent[], opts: { expectedVersion: number }) => Promise<StoredEvent[]>} append
 *   Appends all events or none. Throws VersionConflict when the stream is not at expectedVersion.
 * @property {(stream: string) => number} versionOf
 * @property {(listener: (events: StoredEvent[]) => void) => () => void} subscribe
 * @property {(projectionState: unknown) => Promise<void>} saveSnapshot
 * @property {() => Promise<{ removed: number }>} compact
 * @property {() => { lastSeq: number, streams: number, appendsSinceSnapshot: number }} stats
 * @property {() => Promise<void>} close
 */
export {};
