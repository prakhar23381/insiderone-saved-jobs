// @ts-check
import { InvalidInput } from "../../domain/errors.js";
import { LIMITS } from "../../domain/limits.js";
import { requireFeatures } from "../features.js";
import { runCommands } from "../runCommand.js";

/**
 * @typedef {{ op: "save", jobId: string, note?: string, tags?: string[] }
 *   | { op: "unsave", jobId: string }
 *   | { op: "note", jobId: string, note: string }
 *   | { op: "tags", jobId: string, tags: string[] }} Operation
 */

/** @type {Record<Operation["op"], (o: any) => import("../../domain/savedList.js").Command>} */
const TO_COMMAND = {
  save: (o) => ({ type: "SaveJob", jobId: o.jobId, note: o.note, tags: o.tags }),
  unsave: (o) => ({ type: "UnsaveJob", jobId: o.jobId }),
  note: (o) => ({ type: "EditNote", jobId: o.jobId, note: o.note }),
  tags: (o) => ({ type: "SetTags", jobId: o.jobId, tags: o.tags }),
};

/**
 * Up to LIMITS.batchMax operations, applied all together or not at all.
 * If one fails, the error says which (`details.index`).
 * @param {import("../deps.js").Deps} deps
 * @param {{ userId: string, operations: Operation[], expectedVersion?: number }} input
 */
export async function runBatch(deps, { userId, operations, expectedVersion }) {
  if (operations.length > LIMITS.batchMax) {
    throw new InvalidInput(`A batch can hold at most ${LIMITS.batchMax} operations`);
  }
  const commands = operations.map((o, index) => {
    try {
      requireFeatures(deps, /** @type {any} */ (o));
      return TO_COMMAND[o.op](o);
    } catch (err) {
      throw tagIndex(err, index);
    }
  });
  const { after, events } = await runCommands(deps, { userId, commands, expectedVersion, batch: true });
  return { version: after.version, applied: operations.length, events: events.length };
}

/** @param {any} err @param {number} index */
function tagIndex(err, index) {
  if (err && typeof err === "object" && "details" in err) err.details = { ...err.details, index };
  return err;
}
