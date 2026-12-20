# 0006. A hand-rolled JSON Schema validator

- Status: accepted
- Date: 2026-12-20

## Context
Request bodies and query strings need validation with useful errors, and the same schemas should describe the API in OpenAPI. Libraries like Ajv would break ADR 0001.

## Decision
`src/http/validate.js` implements the subset we use (type, properties, required, additionalProperties, enum, pattern, min/max length and items, minimum/maximum, minProperties, oneOf, anyOf, local `$ref`). Routes declare schemas in `routes/spec.js`; the same objects generate `openapi.json`. Errors come back as RFC 9457 problems with JSON Pointer paths.

## Consequences
- Docs and validation cannot drift: a test checks every API response against the generated spec.
- Keywords outside that subset are ignored, so a new schema must stick to it. Unknown types and unresolved `$ref`s throw.
