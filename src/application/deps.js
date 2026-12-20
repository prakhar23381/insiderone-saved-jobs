// @ts-check
/**
 * What the use cases need. Built once in src/container.js.
 * @typedef {object} Deps
 * @property {import("./ports/EventStore.js").EventStore} store
 * @property {import("../infrastructure/projections/SavedListProjection.js").SavedListProjection} projection
 * @property {import("./ports/JobCatalog.js").JobCatalog} catalog
 * @property {import("./ports/Clock.js").Clock} clock
 * @property {{ notes: boolean, tags: boolean, sse: boolean }} features
 */
export {};
