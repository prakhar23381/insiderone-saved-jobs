// @ts-check
// A clock for tests: starts at a set time and only moves when told to.
export class FixedClock {
  /** @param {string | Date} start */
  constructor(start = "2026-01-01T00:00:00.000Z") {
    this.ms = new Date(start).getTime();
  }
  now() {
    return new Date(this.ms);
  }
  /** @param {number} ms */
  advance(ms) {
    this.ms += ms;
    return this;
  }
}
