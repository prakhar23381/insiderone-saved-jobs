// @ts-check
// Business limits in one place, shared by the domain, the validator and the OpenAPI spec.
export const LIMITS = Object.freeze({
  noteMaxLength: 500,
  tagMaxLength: 32,
  tagsMax: 10,
  tagPattern: "^[a-z0-9][a-z0-9-]*$",
  batchMax: 50,
  pageMax: 100,
  pageDefault: 20,
});
