// @ts-check
import { NotSaved } from "../../domain/errors.js";
import { JobId } from "../../domain/JobId.js";

/** @param {import("../deps.js").Deps} deps @param {{ userId: string, jobId: string }} input */
export function getSavedJob(deps, { userId, jobId }) {
  new JobId(jobId);
  const state = deps.projection.get(userId);
  const entry = state.items.get(jobId);
  const job = deps.catalog.get(jobId);
  if (!entry || !job) throw new NotSaved(jobId);
  return { item: { ...job, ...entry }, version: state.version };
}
