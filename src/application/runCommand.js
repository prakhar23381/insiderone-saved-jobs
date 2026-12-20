// @ts-check
// The one path every change takes: check the version, decide, append, done.
import { VersionConflict } from "../domain/errors.js";
import { JobId } from "../domain/JobId.js";
import { applyAll, decide } from "../domain/savedList.js";

/**
 * @param {import("./deps.js").Deps} deps
 * @param {{ userId: string, commands: import("../domain/savedList.js").Command[], expectedVersion?: number, batch?: boolean }} input
 *   Several commands are decided in order against the evolving state and stored as one commit,
 *   so they all happen or none do.
 */
export async function runCommands(deps, { userId, commands, expectedVersion, batch = false }) {
  const state = deps.projection.get(userId);
  if (expectedVersion !== undefined && expectedVersion !== state.version) {
    throw new VersionConflict(expectedVersion, state.version);
  }
  const ctx = { jobExists: (/** @type {string} */ id) => deps.catalog.has(id), now: deps.clock.now() };
  /** @type {import("../domain/events.js").DomainEvent[]} */
  const events = [];
  let working = state;
  commands.forEach((command, index) => {
    try {
      new JobId(command.jobId); // throws InvalidInput for a malformed id
      const produced = decide(working, command, ctx);
      working = applyAll(working, produced);
      events.push(...produced);
    } catch (err) {
      // In a batch, say which command failed.
      if (batch && err && typeof err === "object" && "details" in err) {
        /** @type {any} */ (err).details = { .../** @type {any} */ (err).details, index };
      }
      throw err;
    }
  });
  if (events.length) await deps.store.append(userId, events, { expectedVersion: state.version });
  return { before: state, after: deps.projection.get(userId), events };
}
