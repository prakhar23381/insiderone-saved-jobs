# Changelog

All notable changes. Versions follow [Semantic Versioning](https://semver.org); commits follow Conventional Commits.

## 2.0.0 – branch `overengineered`

### Breaking
- Saved jobs move to `/api/v1/saved` with RFC 9457 errors. `/api/jobs` still works but sends `Deprecation` and `Sunset` headers.
- Storage moves from `saved.json` to an event log in `DATA_DIR`.

### Added
- Event-sourced saved jobs with notes, tags, undo, batch changes, cursor paging, sorting and CSV export.
- Anonymous signed sessions, CSRF, rate limiting, CSP, CORS, ETags, idempotency keys, compression.
- Live updates over SSE; offline queue; service worker; English and Hindi; dark theme; keyboard shortcuts.
- OpenAPI 3.1 at `/api/v1/openapi.json` and `docs/api.md`; health, readiness and Prometheus metrics.
- Tests: unit, property-based, contract, crash consistency, API, security, front end, browser e2e; coverage gate, mutation testing and benchmarks.
- Dockerfile, compose file, CI workflow, git hooks, ADRs and runbook.

## 1.0.0 – `main`
- Save, list and remove jobs through `/api/saved`, stored in `saved.json`. Save buttons and a saved list on the page. Tests and a README section.
