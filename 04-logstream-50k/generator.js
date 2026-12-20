// LogStream 50K: seeded log generator.
// Produces reproducible {id, ts, level, service, message} records.
(function (root) {
  'use strict';

  const LEVELS = [['INFO', 0.62], ['DEBUG', 0.82], ['WARN', 0.93], ['ERROR', 1]];
  const SERVICES = ['auth', 'api-gateway', 'billing', 'search', 'worker', 'cache', 'db-proxy', 'mailer'];
  const MESSAGES = {
    INFO: ['request completed in {n}ms', 'user {n} signed in', 'job {n} finished', 'health check passed'],
    DEBUG: ['cache lookup for key {n}', 'query plan chosen in {n}ms', 'retry budget at {n}'],
    WARN: ['slow response: {n}ms', 'connection pool queue depth {n}', 'retrying request {n}'],
    ERROR: ['timeout after {n}ms', 'failed to write record {n}', 'upstream returned 503 for request {n}']
  };

  /** Small seeded PRNG (mulberry32) returning numbers in [0, 1). */
  function createRandom(seed) {
    let state = seed >>> 0;
    /** Next number of the sequence. */
    return function random() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Returns a next(ts) function that builds one log record per call. */
  function createGenerator(seed = 2026) {
    const random = createRandom(seed);
    /** Returns a random item of a list. */
    const pick = (list) => list[Math.floor(random() * list.length)];
    let id = 0;
    /** Builds one record stamped with ts. */
    return function next(ts) {
      const roll = random();
      const [level] = LEVELS.find(([, limit]) => roll < limit);
      const message = pick(MESSAGES[level]).replace('{n}', Math.floor(random() * 5000));
      id += 1;
      return { id, ts, level, service: pick(SERVICES), message };
    };
  }

  root.LS = Object.assign(root.LS || {}, { createGenerator });
  if (typeof module !== 'undefined') module.exports = { createGenerator };
}(globalThis));
