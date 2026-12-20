// @ts-check
// Domain events. Events are facts: once written they never change.
// Each type carries a schema version `v`; upcast() lifts old versions to the current one.

/**
 * @typedef {{ savedAt: string, note: string, tags: string[] }} Entry
 * @typedef {{ type: "JobSaved", v: 2, jobId: string, at: string, data: { note: string, tags: string[] } }} JobSaved
 * @typedef {{ type: "JobUnsaved", v: 1, jobId: string, at: string, data: { previous: Entry } }} JobUnsaved
 * @typedef {{ type: "NoteEdited", v: 1, jobId: string, at: string, data: { note: string } }} NoteEdited
 * @typedef {{ type: "TagsChanged", v: 1, jobId: string, at: string, data: { tags: string[] } }} TagsChanged
 * @typedef {{ type: "JobRestored", v: 1, jobId: string, at: string, data: { entry: Entry } }} JobRestored
 * @typedef {JobSaved | JobUnsaved | NoteEdited | TagsChanged | JobRestored} DomainEvent
 */

export const EVENT_TYPES = Object.freeze(["JobSaved", "JobUnsaved", "NoteEdited", "TagsChanged", "JobRestored"]);

/** @param {string} jobId @param {Date} at @param {string} note @param {string[]} tags @returns {JobSaved} */
export const jobSaved = (jobId, at, note = "", tags = []) => ({
  type: "JobSaved",
  v: 2,
  jobId,
  at: at.toISOString(),
  data: { note, tags: [...tags] },
});

/** @param {string} jobId @param {Date} at @param {Entry} previous @returns {JobUnsaved} */
export const jobUnsaved = (jobId, at, previous) => ({
  type: "JobUnsaved",
  v: 1,
  jobId,
  at: at.toISOString(),
  data: { previous: { ...previous, tags: [...previous.tags] } },
});

/** @param {string} jobId @param {Date} at @param {string} note @returns {NoteEdited} */
export const noteEdited = (jobId, at, note) => ({ type: "NoteEdited", v: 1, jobId, at: at.toISOString(), data: { note } });

/** @param {string} jobId @param {Date} at @param {string[]} tags @returns {TagsChanged} */
export const tagsChanged = (jobId, at, tags) => ({
  type: "TagsChanged",
  v: 1,
  jobId,
  at: at.toISOString(),
  data: { tags: [...tags] },
});

/** @param {string} jobId @param {Date} at @param {Entry} entry @returns {JobRestored} */
export const jobRestored = (jobId, at, entry) => ({
  type: "JobRestored",
  v: 1,
  jobId,
  at: at.toISOString(),
  data: { entry: { ...entry, tags: [...entry.tags] } },
});

/**
 * Lift an event written by older code to the current schema.
 * JobSaved v1 had no note or tags (the shape used by the first release).
 * @param {any} event
 * @returns {DomainEvent}
 */
export function upcast(event) {
  if (event.type === "JobSaved" && (event.v ?? 1) === 1) {
    return { ...event, v: 2, data: { note: "", tags: [], ...(event.data ?? {}) } };
  }
  return event;
}
