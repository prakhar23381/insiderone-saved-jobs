// Saved jobs. Pure functions over a list of { id, savedAt }, so they are easy to test.
// The list holds job ids, not copies of jobs, so a saved job always shows current data.
import { findJob } from "./jobs.js";

/**
 * Save a job. Returns the new list and what happened:
 * "added", "exists" (already saved, list unchanged) or "not_found" (no such job).
 */
export function addSaved(saved, jobs, id, now = new Date()) {
  if (!findJob(jobs, id)) return { saved, status: "not_found" };
  if (isSaved(saved, id)) return { saved, status: "exists" };
  return { saved: [...saved, { id, savedAt: now.toISOString() }], status: "added" };
}

/** Remove a job from the list. Removing one that is not saved changes nothing. */
export function removeSaved(saved, id) {
  return isSaved(saved, id) ? saved.filter((s) => s.id !== id) : saved;
}

export function isSaved(saved, id) {
  return saved.some((s) => s.id === id);
}

/** The saved jobs as full job objects, newest first. Ids no longer in the jobs list are skipped. */
export function listSaved(saved, jobs) {
  return [...saved]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .map((s) => {
      const job = findJob(jobs, s.id);
      return job && { ...job, savedAt: s.savedAt };
    })
    .filter(Boolean);
}
