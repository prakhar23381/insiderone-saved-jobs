// @ts-check
import { runCommands } from "../runCommand.js";

/**
 * Remove a saved job. Returns what was removed, so it can be undone.
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, jobId: string, expectedVersion?: number }} input
 */
export async function unsaveJob(deps, { userId, jobId, expectedVersion }) {
  const { before, after } = await runCommands(deps, {
    userId,
    expectedVersion,
    commands: [{ type: "UnsaveJob", jobId }],
  });
  return { removed: before.items.get(jobId) ?? null, version: after.version };
}
