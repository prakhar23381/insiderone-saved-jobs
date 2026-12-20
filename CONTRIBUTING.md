# Contributing

1. Node 20 or newer. There is nothing to install.
2. `npm run hooks` once: commit messages must follow Conventional Commits, and unit tests run before each commit.
3. Put logic in `src/domain` (pure) or `src/application` (one use case per file); keep HTTP and file details in adapters.
4. Before a pull request: `npm test`, then `npm run check` (coverage gate, mutation testing, benchmarks). Run `npm run e2e` if you touched the front end (needs Chrome, Chromium, Brave or Edge).
5. Changing a route? Edit `src/http/routes/spec.js`, run `npm run openapi`, then `UPDATE_SNAPSHOTS=1 npm test` and review the snapshot diff.
6. A design decision worth arguing about gets an ADR in `docs/adr/`.
7. No dependencies (see ADR 0001).
