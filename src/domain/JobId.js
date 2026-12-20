// @ts-check
// A job id as a value object: checked once, then trusted everywhere.
import { InvalidInput } from "./errors.js";

export const JOB_ID_PATTERN = /^[a-z0-9-]{1,64}$/;

export class JobId {
  /** @param {unknown} value */
  constructor(value) {
    if (typeof value !== "string" || !JOB_ID_PATTERN.test(value)) {
      throw new InvalidInput("Job id must be 1 to 64 lower-case letters, digits or dashes", [
        { path: "jobId", message: `got ${JSON.stringify(value)}` },
      ]);
    }
    /** @readonly */
    this.value = value;
    Object.freeze(this);
  }

  /** @param {JobId} other */
  equals(other) {
    return other instanceof JobId && other.value === this.value;
  }

  toString() {
    return this.value;
  }

  toJSON() {
    return this.value;
  }
}
