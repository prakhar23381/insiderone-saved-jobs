// @ts-check
import { requireFeatures } from "../features.js";
import { runCommands } from "../runCommand.js";

/**
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, jobId: string, tags: string[], expectedVersion?: number }} input
 */
export async function setTags(deps, { userId, jobId, tags, expectedVersion }) {
  requireFeatures(deps, { tags });
  const { after } = await runCommands(deps, { userId, expectedVersion, commands: [{ type: "SetTags", jobId, tags }] });
  return { version: after.version };
}
