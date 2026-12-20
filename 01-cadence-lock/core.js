// CadenceLock: pure rhythm logic, no DOM access.
// Interval extraction, profile averaging, timestamp syncing and similarity scoring.
(function (root) {
  'use strict';

  const PASS_MARK = 60;

  /** Returns the gaps in ms between consecutive keystroke timestamps. */
  function getIntervals(timestamps) {
    return timestamps.slice(1).map((time, i) => time - timestamps[i]);
  }

  /** Returns the per-position mean of equally long interval arrays. */
  function averageProfiles(profiles) {
    if (!profiles.length) return [];
    return profiles[0].map((_, i) => profiles.reduce((sum, p) => sum + p[i], 0) / profiles.length);
  }

  /** Prepares actual gaps for comparison; normalized mode removes overall typing speed. */
  function compareIntervals(expected, actual, mode) {
    if (mode !== 'normalized') return actual;
    /** Sum of a list of gaps. */
    const total = (list) => list.reduce((sum, ms) => sum + ms, 0);
    const actualTotal = total(actual);
    if (!actualTotal) return actual;
    const scale = total(expected.slice(0, actual.length)) / actualTotal;
    return actual.map((ms) => ms * scale);
  }

  /** Scores one gap from 0 to 1: full marks when equal, zero at tolerance × expected away. */
  function scoreGap(expected, actual, tolerance) {
    const allowed = tolerance * expected;
    if (allowed <= 0) return actual === expected ? 1 : 0;
    return Math.max(0, 1 - Math.abs(actual - expected) / allowed);
  }

  /** Scores an attempt from 0 to 100 as the mean of its gap scores. */
  function scoreAttempt(expected, actual, tolerance, mode = 'strict') {
    if (!expected.length || expected.length !== actual.length) return 0;
    const compared = compareIntervals(expected, actual, mode);
    const sum = expected.reduce((acc, ms, i) => acc + scoreGap(ms, compared[i], tolerance), 0);
    return Math.round((sum / expected.length) * 100);
  }

  /** Splices timestamps so that index i always belongs to character i of the new text. */
  function syncTimestamps(timestamps, previous, next, time) {
    const limit = Math.min(previous.length, next.length);
    let head = 0;
    while (head < limit && previous[head] === next[head]) head += 1;
    let tail = 0;
    while (tail < limit - head && previous[previous.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
    const added = new Array(next.length - head - tail).fill(time);
    return [...timestamps.slice(0, head), ...added, ...timestamps.slice(previous.length - tail)];
  }

  /** True for an edit that keeps the rhythm: one character added, or some removed, at the end. */
  function isEndEdit(previous, next, caret, composing = false) {
    if (caret !== next.length) return false;
    if (next.length <= previous.length && previous.startsWith(next)) return true;
    if (next.length === previous.length + 1 && next.startsWith(previous)) return true;
    // A dead key or input method rewrites the character it is still composing.
    return composing && next.slice(0, -1) === previous.slice(0, -1);
  }

  /** True when a value read from storage is a usable enrollment profile. */
  function isValidProfile(profile) {
    return Boolean(profile) && profile.version === 1
      && typeof profile.passphrase === 'string' && profile.passphrase.length > 1
      && Array.isArray(profile.intervals) && profile.intervals.length === profile.passphrase.length - 1
      && profile.intervals.every((ms) => Number.isFinite(ms) && ms >= 0);
  }

  const api = {
    PASS_MARK, getIntervals, averageProfiles, compareIntervals, scoreGap, scoreAttempt, syncTimestamps, isEndEdit, isValidProfile
  };
  root.CL = api;
  if (typeof module !== 'undefined') module.exports = api;
}(globalThis));
