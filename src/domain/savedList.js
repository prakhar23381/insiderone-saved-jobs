// @ts-check
// The saved-list aggregate: one per user.
//   decide(state, command, context) -> events   (the rules; may throw a DomainError)
//   apply(state, event)              -> state    (folds a fact into the state; never throws)
// Both are pure. State is never mutated; apply returns a new object.
import { InvalidInput, JobNotFound, NotSaved } from "./errors.js";
import { LIMITS } from "./limits.js";
import { jobRestored, jobSaved, jobUnsaved, noteEdited, tagsChanged, upcast } from "./events.js";

/**
 * @typedef {import("./events.js").Entry} Entry
 * @typedef {import("./events.js").DomainEvent} DomainEvent
 * @typedef {{ version: number, items: ReadonlyMap<string, Entry> }} SavedListState
 * @typedef {{ type: "SaveJob", jobId: string, note?: string, tags?: string[] }
 *   | { type: "UnsaveJob", jobId: string }
 *   | { type: "EditNote", jobId: string, note: string }
 *   | { type: "SetTags", jobId: string, tags: string[] }
 *   | { type: "RestoreJob", jobId: string, entry: Entry }} Command
 * @typedef {{ jobExists: (id: string) => boolean, now: Date }} DecideContext
 */

/** @returns {SavedListState} */
export const emptyState = () => ({ version: 0, items: new Map() });

/**
 * @param {SavedListState} state
 * @param {Command} command
 * @param {DecideContext} ctx
 * @returns {DomainEvent[]}
 */
export function decide(state, command, ctx) {
  checkInvariants(command);
  const current = state.items.get(command.jobId);
  switch (command.type) {
    case "SaveJob": {
      if (!ctx.jobExists(command.jobId)) throw new JobNotFound(command.jobId);
      if (!current) return [jobSaved(command.jobId, ctx.now, command.note ?? "", normaliseTags(command.tags ?? []))];
      // Already saved: saving again is a no-op, except for any note or tags that changed.
      /** @type {DomainEvent[]} */
      const events = [];
      if (command.note !== undefined && command.note !== current.note) {
        events.push(noteEdited(command.jobId, ctx.now, command.note));
      }
      if (command.tags !== undefined && !sameTags(normaliseTags(command.tags), current.tags)) {
        events.push(tagsChanged(command.jobId, ctx.now, normaliseTags(command.tags)));
      }
      return events;
    }
    case "UnsaveJob":
      return current ? [jobUnsaved(command.jobId, ctx.now, current)] : [];
    case "EditNote":
      if (!current) throw new NotSaved(command.jobId);
      return command.note === current.note ? [] : [noteEdited(command.jobId, ctx.now, command.note)];
    case "SetTags": {
      if (!current) throw new NotSaved(command.jobId);
      const tags = normaliseTags(command.tags);
      return sameTags(tags, current.tags) ? [] : [tagsChanged(command.jobId, ctx.now, tags)];
    }
    case "RestoreJob":
      if (current) return [];
      if (!ctx.jobExists(command.jobId)) throw new JobNotFound(command.jobId);
      return [jobRestored(command.jobId, ctx.now, command.entry)];
    default:
      throw new TypeError(`Unknown command ${/** @type {any} */ (command).type}`);
  }
}

/**
 * @param {SavedListState} state
 * @param {DomainEvent} raw
 * @returns {SavedListState}
 */
export function apply(state, raw) {
  const event = upcast(raw);
  const items = new Map(state.items);
  const current = items.get(event.jobId);
  switch (event.type) {
    case "JobSaved":
      items.set(event.jobId, { savedAt: event.at, note: event.data.note, tags: [...event.data.tags] });
      break;
    case "JobUnsaved":
      items.delete(event.jobId);
      break;
    case "NoteEdited":
      if (current) items.set(event.jobId, { ...current, note: event.data.note });
      break;
    case "TagsChanged":
      if (current) items.set(event.jobId, { ...current, tags: [...event.data.tags] });
      break;
    case "JobRestored":
      items.set(event.jobId, { ...event.data.entry, tags: [...event.data.entry.tags] });
      break;
    default:
      // Unknown events from newer code are skipped, never fatal.
      break;
  }
  return { version: state.version + 1, items };
}

/** @param {SavedListState} state @param {DomainEvent[]} events */
export const applyAll = (state, events) => events.reduce(apply, state);

/** Tags are stored lower-case, trimmed, without duplicates, in the order given. @param {string[]} tags */
export function normaliseTags(tags) {
  return [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
}

const TAG_RE = new RegExp(LIMITS.tagPattern);

/** Rules that hold whatever the caller checked already. @param {Command} command */
function checkInvariants(command) {
  /** @type {Array<{ path: string, message: string }>} */
  const errors = [];
  const c = /** @type {any} */ (command);
  if (c.note !== undefined && (typeof c.note !== "string" || c.note.length > LIMITS.noteMaxLength)) {
    errors.push({ path: "note", message: `must be text of at most ${LIMITS.noteMaxLength} characters` });
  }
  if (c.tags !== undefined) {
    if (!Array.isArray(c.tags) || c.tags.length > LIMITS.tagsMax) {
      errors.push({ path: "tags", message: `must be a list of at most ${LIMITS.tagsMax} tags` });
    } else {
      c.tags.forEach((/** @type {unknown} */ t, /** @type {number} */ i) => {
        const tag = typeof t === "string" ? t.trim().toLowerCase() : "";
        if (tag.length > LIMITS.tagMaxLength || !TAG_RE.test(tag)) { // the pattern also rejects ""
          errors.push({ path: `tags/${i}`, message: "must be a short word of letters, digits or dashes" });
        }
      });
    }
  }
  if (errors.length) throw new InvalidInput("The request has invalid fields", errors);
}

/** @param {string[]} a @param {string[]} b */
const sameTags = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
