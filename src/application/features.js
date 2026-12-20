// @ts-check
import { FeatureDisabled } from "../domain/errors.js";

/**
 * Refuse input that needs a feature that is turned off.
 * @param {import("./deps.js").Deps} deps @param {{ note?: unknown, tags?: unknown }} input
 */
export function requireFeatures(deps, input) {
  if (input.note !== undefined && !deps.features.notes) throw new FeatureDisabled("notes");
  if (input.tags !== undefined && !deps.features.tags) throw new FeatureDisabled("tags");
}
