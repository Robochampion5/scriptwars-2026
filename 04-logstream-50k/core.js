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

  /** Local time of a log as HH:MM:SS; far cheaper than toLocaleTimeString across 100,000 logs. */
  function formatTime(ts) {
    const date = new Date(ts);
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
  }

  /** The three columns a log row shows: time, level, then service and message. */
  const rowParts = (log) => [formatTime(log.ts), log.level, `${log.service} ${log.message}`];

  /** The whole visible row as one line, which is what search runs against. */
  const rowText = (log) => rowParts(log).join(' ');

  const MAX_PATTERN = 100;
  const MAX_SEARCHED = 300; // characters per line: one exec cannot be interrupted, so bound its input
  const MAX_CHOICES = MAX_SEARCHED * MAX_SEARCHED; // room for two of .* or .+

  /**
   * True when a repeated group holds a repeat or "|", or when the ways the pattern can split
   * one line (each repeat and alternation multiplies them) are too many to try.
   */
  function canRunAway(source) {
    const tokens = source
      .replace(/\\./g, 'a') // escapes, then classes, become plain atoms
      .replace(/\[[^\]]*\]/g, 'a')
      .replace(/\(\?(?:[:=!]|<[=!]|<[^>]*>)/g, '(')
      .replace(/([*+?}])\?/g, '$1') // a lazy repeat backtracks just as much
      .match(/\{\d+(?:,\d*)?\}|[^]/g) || [];
    const groups = []; // open groups: can each match the same text in several ways?
    let group = { alternatives: 1, ambiguous: false };
    let choices = 1;
    for (let i = 0; i < tokens.length; i += 1) {
      const [min, max] = repeatBounds(tokens[i]);
      if (tokens[i] === '(') {
        groups.push(group);
        group = { alternatives: 1, ambiguous: false };
      } else if (tokens[i] === '|') {
        group.alternatives += 1;
        group.ambiguous = true;
      } else if (tokens[i] === ')') {
        const closed = group;
        group = groups.pop();
        if (closed.ambiguous && repeatBounds(tokens[i + 1])[1] > 1) return true;
        group.ambiguous = group.ambiguous || closed.ambiguous;
        choices *= closed.alternatives;
      } else if (max !== min) {
        group.ambiguous = true;
        choices *= Math.min(max - min + 1, MAX_SEARCHED);
      }
    }
    return choices > MAX_CHOICES;
  }

  /** [min, max] repeat counts of a quantifier token; [1, 1] for anything else. */
  function repeatBounds(token = '') {
    if (token === '*') return [0, Infinity];
    if (token === '+') return [1, Infinity];
    if (token === '?') return [0, 1];
    const braces = /^\{(\d+)(,(\d*))?\}$/.exec(token);
    if (!braces) return [1, 1];
    const min = Number(braces[1]);
    if (!braces[2]) return [min, min];
    return [min, braces[3] ? Number(braces[3]) : Infinity];
  }

  /** Why a query cannot be searched, as a message for the user; empty when it can. */
  function patternProblem(query, isRegex) {
    if (!query || !isRegex) return '';
    if (query.length > MAX_PATTERN) return `Regex too long: ${MAX_PATTERN} characters at most.`;
    try {
      new RegExp(query);
    } catch {
      return 'Invalid regular expression.';
    }
    return canRunAway(query)
      ? 'Regex rejected, it could freeze the page: do not repeat a group that contains a repeat or "|", as in (a+)+, and use fewer *, + or {n,m}.'
      : '';
  }

  /** Builds a global case-insensitive pattern; null when empty, invalid or unsafe. */
  function createPattern(query, isRegex) {
    if (!query || patternProblem(query, isRegex)) return null;
    try {
      return new RegExp(isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    } catch {
      return null;
    }
  }

  /** Returns [start, end) pairs of every non-empty match in the text. */
  function matchRanges(text, pattern) {
    return Array.from(text.slice(0, MAX_SEARCHED).matchAll(pattern), (m) => [m.index, m.index + m[0].length])
      .filter(([start, end]) => end > start);
  }

  /** The pieces of match ranges that fall inside one column, relative to where it starts. */
  function clipRanges(ranges, offset, length) {
    return ranges
      .map(([start, end]) => [Math.max(start - offset, 0), Math.min(end - offset, length)])
      .filter(([start, end]) => end > start);
  }

  /** Scans from a position until the end or until expired() says to yield. */
  function scanMatches(logs, filteredIndices, pattern, from, expired = () => false) {
    const positions = [];
    let next = from;
    while (next < filteredIndices.length) {
      if (matchRanges(rowText(logs[filteredIndices[next]]), pattern).length) positions.push(next);
      next += 1;
      if (expired()) break;
    }
    return { positions, next };
  }

  /** Positions in the filtered list that match; null for an invalid or unsafe regex. */
  function findMatches(logs, filteredIndices, query, isRegex, from = 0) {
    if (!query) return [];
    const pattern = createPattern(query, isRegex);
    return pattern ? scanMatches(logs, filteredIndices, pattern, from).positions : null;
  }

  /** Steps through matches with wrap-around; -1 when there are none. */
  function nextMatchIndex(current, count, direction) {
    if (!count) return -1;
    if (current < 0) return direction > 0 ? 0 : count - 1;
    return (current + direction + count) % count;
  }

  const api = {
    MAX_ROWS, getVisibleRange, buildFilteredIndices, rowParts, rowText, patternProblem, createPattern, matchRanges, clipRanges,
    scanMatches, findMatches, nextMatchIndex
  };
  root.LS = Object.assign(root.LS || {}, api);
  if (typeof module !== 'undefined') module.exports = api;
}(globalThis));
