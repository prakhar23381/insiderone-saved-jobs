# 0004. PUT for an idempotent save

- Status: accepted
- Date: 2026-12-20

## Context
A double-click or a retried request must not save a job twice or fail.

## Decision
`PUT /api/v1/saved/{jobId}` saves (201 the first time, 200 after) and `DELETE` removes (204 even when not saved). Both are idempotent by definition, so a retry is always safe. The non-idempotent batch endpoint (`POST /saved:batch`) takes an `Idempotency-Key`. Optional `If-Match: "v<N>"` gives optimistic concurrency (412 on a stale version).

## Consequences
- Offline replay can resend everything safely.
- Clients cannot "toggle" in one call; they must say which state they want.
