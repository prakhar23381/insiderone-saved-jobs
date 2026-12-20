// @ts-check
// A small JSON Schema validator: the subset this app uses (draft 2020-12 keywords).
// The same schemas go into openapi.json, so the docs and the checks cannot drift apart.
//
// Supported: type (incl. arrays of types), enum, const, properties, required,
// additionalProperties (boolean or schema), items, minItems, maxItems, uniqueItems,
// minProperties, minLength, maxLength, pattern, format (date-time), minimum, maximum, oneOf, anyOf, $ref
// (local "#/..." only), nullable via type: ["x", "null"].

/** @typedef {{ path: string, message: string }} ValidationError */

/**
 * @param {any} schema
 * @param {unknown} value
 * @param {{ root?: any }} [options] root: the document $ref points into
 * @returns {ValidationError[]}
 */
export function validate(schema, value, { root = schema } = {}) {
  /** @type {ValidationError[]} */
  const errors = [];
  walk(schema, value, "", root, errors);
  return errors;
}

/** @param {any} schema @param {any} value @param {string} path @param {any} root @param {ValidationError[]} errors */
function walk(schema, value, path, root, errors) {
  if (schema === true || schema === undefined) return;
  if (schema === false) return void errors.push({ path, message: "is not allowed" });
  if (schema.$ref) return walk(resolveRef(root, schema.$ref), value, path, root, errors);
  const at = path || "(root)";

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((/** @type {string} */ t) => isType(t, value))) {
      return void errors.push({ path: at, message: `must be ${types.join(" or ")}` });
    }
  }
  if (schema.const !== undefined && !deepEqual(schema.const, value)) {
    errors.push({ path: at, message: `must be ${JSON.stringify(schema.const)}` });
  }
  if (schema.enum && !schema.enum.some((/** @type {unknown} */ e) => deepEqual(e, value))) {
    errors.push({ path: at, message: `must be one of ${schema.enum.map((/** @type {unknown} */ e) => JSON.stringify(e)).join(", ")}` });
  }

  if (typeof value === "string") {
    const length = [...value].length; // count characters, not UTF-16 units
    if (schema.minLength !== undefined && length < schema.minLength) errors.push({ path: at, message: `must be at least ${schema.minLength} characters` });
    if (schema.maxLength !== undefined && length > schema.maxLength) errors.push({ path: at, message: `must be at most ${schema.maxLength} characters` });
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) errors.push({ path: at, message: `must match ${schema.pattern}` });
    if (schema.format === "date-time" && !isDateTime(value)) errors.push({ path: at, message: "must be an ISO 8601 date-time" });
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path: at, message: `must be at least ${schema.minimum}` });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path: at, message: `must be at most ${schema.maximum}` });
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path: at, message: `must have at least ${schema.minItems} items` });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path: at, message: `must have at most ${schema.maxItems} items` });
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      errors.push({ path: at, message: "must not repeat items" });
    }
    if (schema.items) value.forEach((v, i) => walk(schema.items, v, `${path}/${i}`, root, errors));
  }

  if (isType("object", value)) {
    if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) {
      errors.push({ path: at, message: `must have at least ${schema.minProperties} field(s)` });
    }
    for (const name of schema.required ?? []) {
      if (!(name in value)) errors.push({ path: `${path}/${name}`, message: "is required" });
    }
    const props = schema.properties ?? {};
    for (const [name, v] of Object.entries(value)) {
      if (name in props) walk(props[name], v, `${path}/${name}`, root, errors);
      else if (schema.additionalProperties === false) errors.push({ path: `${path}/${name}`, message: "is not a known field" });
      else if (typeof schema.additionalProperties === "object") walk(schema.additionalProperties, v, `${path}/${name}`, root, errors);
    }
  }

  if (schema.oneOf) {
    const passing = schema.oneOf.filter((/** @type {any} */ s) => validate(s, value, { root }).length === 0).length;
    if (passing !== 1) errors.push({ path: at, message: passing ? "matches more than one allowed shape" : "does not match any allowed shape" });
  }
  if (schema.anyOf && !schema.anyOf.some((/** @type {any} */ s) => validate(s, value, { root }).length === 0)) {
    errors.push({ path: at, message: "does not match any allowed shape" });
  }
}

/** @param {string} type @param {unknown} value */
function isType(type, value) {
  switch (type) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return value !== null && typeof value === "object" && !Array.isArray(value);
    default:
      throw new Error(`Unknown schema type ${type}`);
  }
}

/** @param {any} root @param {string} ref */
function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) throw new Error(`Only local $ref is supported: ${ref}`);
  const target = ref
    .slice(2)
    .split("/")
    .reduce((node, part) => node?.[part.replace(/~1/g, "/").replace(/~0/g, "~")], root);
  if (target === undefined) throw new Error(`Unresolved $ref ${ref}`);
  return target;
}

/** @param {string} s */
const isDateTime = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s));

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
