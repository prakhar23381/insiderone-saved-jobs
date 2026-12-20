// @ts-check
// Domain errors. Each has a stable `code`; the HTTP layer maps codes to status codes.

export class DomainError extends Error {
  /** @param {string} code @param {string} message @param {Record<string, unknown>} [details] */
  constructor(code, message, details = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

export class InvalidInput extends DomainError {
  /** @param {string} message @param {Array<{ path: string, message: string }>} [errors] */
  constructor(message, errors = []) {
    super("invalid_input", message, { errors });
  }
}

export class JobNotFound extends DomainError {
  /** @param {string} jobId */
  constructor(jobId) {
    super("job_not_found", `No job with id ${jobId}`, { jobId });
  }
}

export class NotSaved extends DomainError {
  /** @param {string} jobId */
  constructor(jobId) {
    super("not_saved", `Job ${jobId} is not saved`, { jobId });
  }
}

export class VersionConflict extends DomainError {
  /** @param {number} expected @param {number} actual */
  constructor(expected, actual) {
    super("version_conflict", `Expected version ${expected}, but it is ${actual}`, { expected, actual });
  }
}

export class FeatureDisabled extends DomainError {
  /** @param {string} feature */
  constructor(feature) {
    super("feature_disabled", `The ${feature} feature is turned off`, { feature });
  }
}
