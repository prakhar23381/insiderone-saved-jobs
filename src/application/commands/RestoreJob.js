// @ts-check
import { runCommands } from "../runCommand.js";

/**
 * Put back a job that was removed (undo). The entry comes from a verified undo token.
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, jobId: string, entry: import("../../domain/events.js").Entry }} input
 */
export async function restoreJob(deps, { userId, jobId, entry }) {
  const { before, after } = await runCommands(deps, { userId, commands: [{ type: "RestoreJob", jobId, entry }] });
  return { restored: !before.items.has(jobId), version: after.version };
}
