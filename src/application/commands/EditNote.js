// @ts-check
import { requireFeatures } from "../features.js";
import { runCommands } from "../runCommand.js";

/**
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, jobId: string, note: string, expectedVersion?: number }} input
 */
export async function editNote(deps, { userId, jobId, note, expectedVersion }) {
  requireFeatures(deps, { note });
  const { after } = await runCommands(deps, { userId, expectedVersion, commands: [{ type: "EditNote", jobId, note }] });
  return { version: after.version };
}
