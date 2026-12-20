# Job board starter

A small job board for an insiderOne work sample. It is made up: the jobs and
companies are not real.

## Run it

You need Node 20 or newer. There are no packages to install.

```
npm start      # then open http://localhost:3000
npm test       # runs the tests in test/
```

## What is here

- `server.js`: the web server. `GET /api/jobs?q=` lists jobs, `GET /` serves the page.
- `lib/jobs.js`: reading and searching the jobs. Pure functions.
- `jobs.json`: the jobs.
- `public/`: the page and its script.
- `test/`: tests, using Node's built-in test runner.

## Your task

See the work sample brief on insiderOne: add saved jobs (save, list, remove),
with tests, and add a short section to this README about what you built.

## Saved jobs (what I built), overengineered edition

> This is the `overengineered` branch, built as a deliberate exercise to show how far the
> same feature can go. The answer to the task as set is on **`main`** (tag `v1.0.0`):
> one small file of logic, a JSON file store, and 20 tests. Review that first.

Save, list and remove jobs still work as the task asks, through `/api/v1/saved`
([API reference](docs/api.md)). On top of that:

- **Model.** Saves are stored as events in an append-only log (`data/events.ndjson`),
  so removes can be undone with their note and tags, other tabs update live (SSE), and
  a crash mid-write loses nothing that was acknowledged (tested at every byte, and by `kill -9`).
- **Features.** Notes, tags, sort, filter, search, paging, CSV export, undo, offline
  queue, English and Hindi, dark theme, keyboard shortcuts (`/` search, `t` theme).
- **Safety.** Anonymous signed sessions (each visitor has their own list), CSRF tokens,
  rate limits, CSP, schema validation, and RFC 9457 errors. See the [threat model](docs/threat-model.md).
- **No dependencies.** Still Node 20+ only, nothing to install ([why](docs/adr/0001-zero-dependencies.md)).

| Command | What it does |
|---|---|
| `npm test` | 147 tests: unit, property-based, contract, crash, API, security, front end |
| `npm run e2e` | Drives a real Chromium-family browser through the page |
| `npm run check` | Coverage gate (95% lines, 90% branches), mutation testing, benchmarks |
| `npm run load` | Load test: requests per second and p50/p95/p99 |
| `docker compose up` | Runs it in a read-only, non-root container (needs `SESSION_SECRET` in `.env`) |

More: [architecture](docs/architecture.md), [decisions](docs/adr/), [runbook](docs/runbook.md),
[changelog](CHANGELOG.md), [contributing](CONTRIBUTING.md), [`.env.example`](.env.example).
