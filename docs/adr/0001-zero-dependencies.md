# 0001. Zero runtime and dev dependencies

- Status: accepted
- Date: 2026-12-20

## Context
The starter runs on Node 20 with no packages. A reviewer should be able to clone and run it with nothing to install, and every line that runs should be readable in this repo.

## Decision
Use only Node built-ins: `node:http`, `node:test`, `node:crypto`, `node:fs`, `node:zlib`, `AsyncLocalStorage`. Write the router, validator, property-test runner, metrics and browser e2e driver by hand. CI may fetch `typescript` with `npx` to type-check JSDoc, but it is never added to `package.json`.

## Consequences
- No supply-chain risk, no `npm install`, no lockfile churn.
- More code to own: the validator covers only the JSON Schema keywords we use, and the router has no regex routes.
- CI checks that `dependencies` and `devDependencies` stay empty.
