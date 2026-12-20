# Architecture

Ports and adapters. The domain knows nothing about HTTP or files; adapters are picked in one place, `src/container.js`.

## Containers

```mermaid
flowchart LR
  B[Browser: Web Components, store, service worker, IndexedDB queue] -- "HTTPS JSON, SSE" --> H
  subgraph Node process
    H[HTTP kernel: middleware + router] --> A[Application: commands and queries]
    A --> D[Domain: decide / apply]
    A --> S[(EventStore port)]
    A --> C[(JobCatalog port)]
    S --> P[Projection: read model]
    P --> A
  end
  S --- F[(data/events.ndjson + snapshot.json)]
  C --- J[(jobs.json)]
```

## Layers (`src/`)

| Layer | Folder | Depends on |
|---|---|---|
| Domain | `domain/` – events, `decide`, `apply`, invariants, errors | nothing |
| Application | `application/` – one file per command or query, ports as JSDoc typedefs | domain |
| Infrastructure | `infrastructure/` – event stores (file, memory, faulty), projection, catalog, clock, signing | application ports |
| HTTP | `http/` – kernel, router, middleware, validator, route spec → OpenAPI | application |
| Wiring | `container.js`, `app.js`, `main.js` | everything |

## Save a job

```mermaid
sequenceDiagram
  participant UI as Browser
  participant MW as Middleware
  participant UC as SaveJob
  participant ES as FileEventStore
  participant PR as Projection
  UI->>MW: PUT /api/v1/saved/j1 (cookie, x-csrf-token, If-Match?)
  MW->>MW: session, rate limit, CSRF, body schema
  MW->>UC: saveJob(userId, j1, expectedVersion)
  UC->>UC: decide(state, SaveJob) → [JobSaved]
  UC->>ES: append(stream, events, expectedVersion)
  ES->>ES: write one line, fdatasync
  ES-->>PR: notify subscribers
  PR-->>UI: SSE "change" to other tabs
  UC-->>UI: 201, ETag, Saved-Version
```

## Undo a remove

```mermaid
sequenceDiagram
  participant UI as Browser
  participant API as Server
  UI->>API: DELETE /saved/j1
  API-->>UI: 204 + Undo-Token (signed: user, job, entry, expiry)
  UI->>API: POST /saved/undo {token}
  API->>API: verify signature, user and expiry; append JobRestored (note and tags kept)
  API-->>UI: 200
```

## Offline

```mermaid
sequenceDiagram
  participant UI as Browser
  participant Q as IndexedDB queue
  participant API as Server
  UI->>UI: optimistic update
  UI-xAPI: request fails (offline)
  UI->>Q: enqueue operation
  Note over UI: "online" event
  Q->>API: POST /saved:batch with Idempotency-Key
  API-->>Q: 200 (a replay of the same key returns the cached result)
  Q->>UI: clear queue, reconcile with server state
```

## Why each piece exists
See `docs/adr/`. Each decision has a record with its trade-offs.
