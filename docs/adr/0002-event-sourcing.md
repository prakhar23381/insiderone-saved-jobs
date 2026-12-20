# 0002. Event sourcing over a JSON list

- Status: accepted (the simple JSON list is still on `main`)
- Date: 2026-12-20

## Context
Part 1 stores each user's saved ids in one JSON file, rewritten on every change. That cannot undo a remove with its note intact, cannot stream changes to other tabs, and loses history.

## Decision
Store facts (`JobSaved`, `JobUnsaved`, `NoteEdited`, `TagsChanged`, `JobRestored`) in an append-only NDJSON log, one commit per line, fsync'd before the request is acknowledged. A pure `decide`/`apply` domain builds state; a projection serves reads. Snapshots make start-up fast; `npm run compact` drops covered lines. `upcast` lifts old event versions.

## Consequences
- Undo, live updates and an audit trail fall out of the model.
- Crash safety is simple to reason about: a torn last line is cut off on open (tested at every byte offset), and a failed fsync is truncated back.
- One writer process only. Scaling out would need a real log (Postgres, Kafka) behind the same `EventStore` port.
- Replaying 100,000 events takes about 0.4 s (`npm run bench`).
