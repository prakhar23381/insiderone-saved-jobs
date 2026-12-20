# Threat model (STRIDE)

Assets: each visitor's saved list (notes may hold personal text), the event log, `SESSION_SECRET`.
Trust boundary: the browser and the network are untrusted; the process and `DATA_DIR` are trusted.

| Threat | Where | Mitigation | Tested in |
|---|---|---|---|
| **Spoofing** another user | every `/api/v1/saved*` route | User id comes only from an HMAC-signed cookie; tampered or unsigned cookies get a new session | `test/security` |
| **Spoofing** via undo token | `POST /saved/undo` | Token signed with a purpose, bound to the user, expires (`UNDO_TTL_MS`) | `test/unit/infra/security.test.js` |
| **Tampering**: cross-site writes | PUT, PATCH, DELETE, POST | `SameSite=Lax` cookie + double-submit CSRF token; CORS allowlist | `test/security` |
| **Tampering**: lost updates | PUT, PATCH, DELETE | Optional `If-Match` gives 412 on a stale version; appends are serialised | `test/api`, `test/integration` |
| **Tampering**: bad input | bodies, query, path | JSON Schema on every input, JobId pattern, domain invariants, 413 above `BODY_LIMIT_BYTES` | `test/unit/http`, `test/security` |
| **Tampering**: path traversal | static files | Assets served from an in-memory map built at start-up; no file-system lookup per request | `test/security` |
| **Repudiation** | all writes | Append-only log with timestamps; structured logs with trace ids (user ids hashed) | `test/unit/infra/observability.test.js` |
| **Information disclosure**: XSS from notes | front end | Notes rendered as text nodes, never `innerHTML`; CSP with a per-request nonce, no `unsafe-inline` | `test/frontend`, e2e |
| **Information disclosure**: CSV injection | `GET /saved` as `text/csv` | Cells starting with `= + - @` are prefixed with `'` | `test/api` |
| **Information disclosure**: errors | all | RFC 9457 problems with no stack traces; 500s log details server-side only | `test/__snapshots__/problems.json` |
| **Denial of service** | all | Token-bucket rate limit per user, body size limit, header/request timeouts, batch max 50, page max 100 | `test/security/rateLimit.test.js` |
| **Denial of service**: disk | event log | Snapshots + `npm run compact` | `test/integration/durability.test.js` |
| **Elevation of privilege** | process | No admin routes; Docker runs as `node`, read-only root, all capabilities dropped | `docker-compose.yml` |

## Out of scope
- TLS termination (put a proxy in front; set `COOKIE_SECURE=true`).
- Users who share a browser profile share a list.
- A stolen cookie gives access to that list until it is cleared.
