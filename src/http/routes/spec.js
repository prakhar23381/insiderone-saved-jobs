// @ts-check
// A route is data: method, path, schemas, responses and a handler. The router, the input
// checks and openapi.json are all built from the same list.

/**
 * @typedef {object} ResponseSpec
 * @property {string} description
 * @property {string} [schema]       Name in schemas.js
 * @property {string} [contentType]  Default application/json
 * @property {Record<string, string>} [headers]  Header name -> description
 *
 * @typedef {object} RouteSpec
 * @property {string} method
 * @property {string} path
 * @property {string} operationId
 * @property {string} summary
 * @property {string} tag
 * @property {string} [description]
 * @property {any} [query]           JSON Schema for the query string
 * @property {string} [body]         Name in schemas.js
 * @property {boolean} [bodyRequired]
 * @property {string} [bodyType]     Default application/json
 * @property {boolean} [ifMatch]     Accepts If-Match: "v<version>"
 * @property {boolean} [idempotencyKey]
 * @property {boolean} [csrf]        Needs X-CSRF-Token (all unsafe /api methods do)
 * @property {boolean} [hidden]      Leave out of openapi.json
 * @property {Record<number, ResponseSpec>} responses
 * @property {(ctx: import("../kernel.js").Ctx) => Promise<void> | void} handler
 */

/** @param {RouteSpec} spec */
export const route = (spec) => spec;
