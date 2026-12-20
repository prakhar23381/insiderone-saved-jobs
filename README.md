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

## Saved jobs (what I built)

You can save a job, see your saved jobs, and remove them. Saved jobs are kept
in `saved.json` (created on first save, ignored by git), so they survive a restart.

- **API.** `GET /api/saved` lists saved jobs, newest first, as full job objects.
  `PUT /api/saved/:id` saves a job (201 the first time, 200 if already saved, 404
  for an unknown job). `DELETE /api/saved/:id` removes it (204, even if it was not saved).
- **Code.** `lib/saved.js` holds pure functions for adding, removing and listing.
  `lib/savedStore.js` reads and writes the file. Writes go to a temp file and are
  renamed, so a crash cannot leave half a file, and changes run one at a time, so
  two quick saves cannot overwrite each other.
- **Choices.** The file stores job ids, not copies, so saved jobs always show current
  details, and a job removed from `jobs.json` drops out of the list. PUT and DELETE
  are safe to repeat, so a double click does no harm.
- **Page.** Each job has a Save button (`aria-pressed` shows its state) and there is
  a Saved jobs list with Remove buttons. Errors show in a message at the top.
- **Tests.** `npm test` covers the pure functions, the file store (missing or broken
  file, saves at the same time) and the API end to end on a temp file.
- **Also fixed.** A fast typist could see results for an older search; the page now
  ignores answers to out-of-date searches. A job with no stipend no longer breaks the page.
- **Limits.** There is one saved list for everyone (no accounts), and a JSON file
  suits one server, not many.

**There is also an `overengineered` branch** (tag `v2.0.0`). It is a deliberate
exercise in how far this feature can go: an event log with undo and crash-safety
tests, live updates across tabs, signed per-visitor sessions, an OpenAPI-described
API, offline support, Docker and CI. It still has no packages. The version above is
the answer to the task as set; the branch shows the trade-offs at the other extreme.
