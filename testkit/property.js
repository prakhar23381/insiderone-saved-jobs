// Property-based testing, hand-rolled: random inputs from a seeded generator, many runs,
// and shrinking: when a run fails, look for a smaller input that still fails, and report that.

/** A small, fast, seeded random number generator (mulberry32). @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A generator makes a value from a random source, and lists smaller versions of a value.
 * @template T @typedef {{ gen: (r: () => number) => T, shrink: (v: T) => Iterable<T> }} Arb
 */

/** @param {number} min @param {number} max @returns {Arb<number>} */
export const int = (min, max) => ({
  gen: (r) => min + Math.floor(r() * (max - min + 1)),
  *shrink(v) {
    if (v !== min) yield min;
    if (v - 1 >= min && v - 1 !== min) yield v - 1;
  },
});

/** @template T @param {T[]} options @returns {Arb<T>} */
export const oneOf = (options) => ({
  gen: (r) => options[Math.floor(r() * options.length)],
  *shrink(v) {
    const i = options.indexOf(v);
    if (i > 0) yield options[0];
  },
});

/** @template T @param {Arb<T>} item @param {{ maxLength?: number }} [o] @returns {Arb<T[]>} */
export const array = (item, { maxLength = 30 } = {}) => ({
  gen: (r) => Array.from({ length: Math.floor(r() * (maxLength + 1)) }, () => item.gen(r)),
  *shrink(v) {
    if (!v.length) return;
    yield [];
    // drop halves, then single items, then shrink single items
    if (v.length > 1) {
      yield v.slice(0, Math.floor(v.length / 2));
      yield v.slice(Math.floor(v.length / 2));
    }
    for (let i = 0; i < v.length; i++) yield [...v.slice(0, i), ...v.slice(i + 1)];
    for (let i = 0; i < v.length; i++) for (const s of item.shrink(v[i])) yield [...v.slice(0, i), s, ...v.slice(i + 1)];
  },
});

/** @template {Record<string, Arb<any>>} S @param {S} shape @returns {Arb<{ [K in keyof S]: S[K] extends Arb<infer U> ? U : never }>} */
export const record = (shape) => ({
  gen: (r) => /** @type {any} */ (Object.fromEntries(Object.entries(shape).map(([k, a]) => [k, a.gen(r)]))),
  *shrink(v) {
    for (const [k, a] of Object.entries(shape)) for (const s of a.shrink(/** @type {any} */ (v)[k])) yield { ...v, [k]: s };
  },
});

/** @template A, B @param {Arb<A>} arb @param {(a: A) => B} f @returns {Arb<B>} */
export const map = (arb, f) => ({ gen: (r) => f(arb.gen(r)), shrink: () => [] });

/**
 * Check a property over many random inputs. Throws with the smallest failing input found.
 * @template T
 * @param {Arb<T>} arb
 * @param {(value: T) => void | boolean} property  return false or throw to fail
 * @param {{ runs?: number, seed?: number }} [options]
 */
export function check(arb, property, { runs = 200, seed = Number(process.env.PROPERTY_SEED ?? Date.now() % 1e9) } = {}) {
  const r = rng(seed);
  const fails = (/** @type {T} */ v) => {
    try {
      return property(v) === false;
    } catch {
      return true;
    }
  };
  for (let run = 0; run < runs; run++) {
    const value = arb.gen(r);
    if (!fails(value)) continue;
    // Shrink: keep taking the first smaller value that still fails.
    let smallest = value;
    let steps = 0;
    outer: while (steps < 1000) {
      for (const candidate of arb.shrink(smallest)) {
        steps += 1;
        if (fails(candidate)) {
          smallest = candidate;
          continue outer;
        }
      }
      break;
    }
    let reason = "returned false";
    try {
      property(smallest);
    } catch (err) {
      reason = /** @type {Error} */ (err).message;
    }
    throw new Error(
      `Property failed after ${run + 1} runs (seed ${seed}; rerun with PROPERTY_SEED=${seed}).\n` +
        `Smallest failing input (${steps} shrink steps):\n${JSON.stringify(smallest, null, 2)}\nReason: ${reason}`,
    );
  }
}
