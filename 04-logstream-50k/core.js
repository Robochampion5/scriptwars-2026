// LogStream 50K: pure virtualization, filter and search logic, no DOM access.
// Visible range math, filtered index building and match navigation.
(function (root) {
  'use strict';

  const MAX_ROWS = 60;

  /** Returns the [start, end) rows to render, never more than 60. */
  function getVisibleRange(scrollTop, viewportHeight, rowHeight, total, overscan = 5) {
    const first = Math.min(Math.floor(scrollTop / rowHeight), Math.max(0, total - 1));
    const start = Math.max(0, first - overscan);
    const last = Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan;
    const end = Math.min(total, last, start + MAX_ROWS);
    return { start, end: Math.max(start, end) };
  }

  /** Returns the indices, from a starting point on, of logs whose level is enabled. */
  function buildFilteredIndices(logs, levels, from = 0) {
    const indices = [];
    for (let i = from; i < logs.length; i += 1) {
      if (levels.has(logs[i].level)) indices.push(i);
    }
    return indices;
  }

  /** The text a log row shows after its time and level, and that search runs against. */
  const bodyText = (log) => `${log.service} ${log.message}`;

  /** Builds a global case-insensitive pattern; null when empty or invalid. */
  function createPattern(query, isRegex) {
    if (!query) return null;
    try {
      return new RegExp(isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    } catch {
      return null;
    }
  }

  /** Returns [start, end) pairs of every non-empty match in the text. */
  function matchRanges(text, pattern) {
    return Array.from(text.matchAll(pattern), (m) => [m.index, m.index + m[0].length])
      .filter(([start, end]) => end > start);
  }

  /** Positions in the filtered list that match; null for an invalid regex. */
  function findMatches(logs, filteredIndices, query, isRegex, from = 0) {
    const positions = [];
    if (!query) return positions;
    const pattern = createPattern(query, isRegex);
    if (!pattern) return null;
    for (let position = from; position < filteredIndices.length; position += 1) {
      if (matchRanges(bodyText(logs[filteredIndices[position]]), pattern).length) positions.push(position);
    }
    return positions;
  }

  /** Steps through matches with wrap-around; -1 when there are none. */
  function nextMatchIndex(current, count, direction) {
    if (!count) return -1;
    if (current < 0) return direction > 0 ? 0 : count - 1;
    return (current + direction + count) % count;
  }

  const api = { MAX_ROWS, getVisibleRange, buildFilteredIndices, bodyText, createPattern, matchRanges, findMatches, nextMatchIndex };
  root.LS = Object.assign(root.LS || {}, api);
  if (typeof module !== 'undefined') module.exports = api;
}(globalThis));
