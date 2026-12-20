# Runbook

## Start and stop
- `npm start` (or `docker compose up -d`). Production needs `SESSION_SECRET` (32+ characters); bad config exits with code 78 and a list of problems.
- `SIGTERM`/`SIGINT` stop accepting connections, close SSE streams, write a final snapshot and exit within `SHUTDOWN_TIMEOUT_MS`.
- Liveness: `GET /healthz`. Readiness: `GET /readyz` (503 until the log is replayed and while shutting down).

## Data
- Everything lives in `DATA_DIR` (default `./data`, `/data` in Docker): `events.ndjson` (the source of truth) and `snapshot.json` (a cache).
- **Back up:** copy `events.ndjson`. A copy taken while running is safe: at worst its last line is torn, and it is cut off on open.
- **Restore:** stop the server, replace `events.ndjson`, delete `snapshot.json`, start. The log is replayed.
- **Snapshot lost or corrupt:** nothing to do; it is ignored and the log is replayed (a warning is logged).
- **Compact** (log too big): stop the server, back up, `DATA_DIR=... npm run compact`, start.

## Metrics (`GET /metrics`, Prometheus text)
| Metric | Watch for |
|---|---|
| `http_requests_total{route,status}` | rising 5xx; 429s mean rate limits are hit |
| `http_request_duration_seconds` | p95 above ~50 ms |
| `eventstore_append_duration_seconds` | slow disk (fsync) |
| `eventstore_events_total{type}`, `eventstore_last_seq` | write volume |
| `saved_jobs_total`, `saved_list_users` | usage |
| `sse_clients`, `rate_limited_total` | open live streams, abuse |

## Common problems
| Symptom | Cause | Fix |
|---|---|---|
| 503 `storage_unavailable` | disk full or fsync failing | free space; the failed write was rolled back, nothing to repair |
| Everyone lost their list | `SESSION_SECRET` changed | restore the old secret |
| Many users get 429 at once | behind a proxy, everyone shares its IP | set `TRUST_PROXY=true` (only when a proxy sets `X-Forwarded-For`) |
| Jobs list stale | `WATCH_JOBS=false` in production | restart after editing `jobs.json` |
| Start-up slow | huge log, old snapshot | `npm run compact` |
