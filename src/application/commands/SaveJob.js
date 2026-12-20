// @ts-check
import { requireFeatures } from "../features.js";
import { runCommands } from "../runCommand.js";

/**
 * Save a job, optionally with a note and tags. Saving again is safe.
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, jobId: string, note?: string, tags?: string[], expectedVersion?: number }} input
 */
export async function saveJob(deps, { userId, jobId, note, tags, expectedVersion }) {
  requireFeatures(deps, { note, tags });
  const result = await runCommands(deps, {
    userId,
    expectedVersion,
    commands: [{ type: "SaveJob", jobId, note, tags }],
  });
  return { created: !result.before.items.has(jobId), version: result.after.version };
}
