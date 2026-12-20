// LogStream 50K: user interface.
// Recycled row pool, streaming, sticky auto-scroll, filters, search and sparkline.
(function () {
  'use strict';

  const ROW_HEIGHT = 24;
  const INITIAL_LOGS = 50000;
  const PER_SECOND = 25;
  const TICK_MS = 200;
  const MAX_LOGS = 100000;
  const TRIM = 5000;
  const SEARCH_DELAY = 150;
  const SCAN_SLICE_MS = 8;
  const SAMPLES = 60;

  /** Finds an element by its data-testid. */
  const $ = (testId) => document.querySelector(`[data-testid="${testId}"]`);
  const viewport = $('ls-viewport');
  const spacer = $('ls-spacer');
  const searchInput = $('ls-search');
  const regexToggle = $('ls-regex-toggle');
  const pauseButton = $('ls-pause');
  const jumpButton = $('ls-jump-latest');
  const sparkline = $('ls-sparkline');
  const levelBoxes = ['info', 'warn', 'error', 'debug'].map((name) => $(`ls-filter-${name}`));

  const nextLog = LS.createGenerator(2026);
  const logs = [];
  const pool = [];
  const samples = [];
  let levels = new Set(levelBoxes.map((box) => box.value));
  let filtered = [];
  let matches = [];
  let pattern = null;
  let current = -1;
  let scanAt = 0; // filtered positions below this have been searched
  let scanTimer = null;
  let keepLog = null; // selected log to find again while a rescan runs
  let pinned = true;
  let lastTop = 0;
  let paused = false;
  let frame = 0;
  let streamTimer = null;
  let sampleTimer = null;
  let streamClock = 0;
  let searchTimer = null;
  let renderVersion = 0;

  /** Fills the buffer with the initial history. */
  function seedLogs() {
    const now = Date.now();
    for (let i = 0; i < INITIAL_LOGS; i += 1) logs.push(nextLog(now - (INITIAL_LOGS - i) * (1000 / PER_SECOND)));
    filtered = LS.buildFilteredIndices(logs, levels);
  }

  /** Appends the logs that are due since the last tick. */
  function streamTick() {
    const now = performance.now();
    const due = Math.floor(((now - streamClock) * PER_SECOND) / 1000);
    if (due < 1) return;
    streamClock += (due * 1000) / PER_SECOND;
    appendLogs(Math.min(due, PER_SECOND * 2));
  }

  /** Adds a batch and extends the filtered list and matches incrementally. */
  function appendLogs(count) {
    const firstLog = logs.length;
    for (let i = 0; i < count; i += 1) logs.push(nextLog(Date.now()));
    LS.buildFilteredIndices(logs, levels, firstLog).forEach((index) => filtered.push(index));
    if (!scanTimer) scanStep(); // a running scan reaches the new rows by itself
    if (logs.length > MAX_LOGS) trimBuffer();
    scheduleRender();
  }

  /** Drops the oldest logs so memory stays bounded, keeping the view on the same lines. */
  function trimBuffer() {
    const removedRows = filtered.filter((index) => index < TRIM).length;
    const selected = selectedLog(); // indices move once we splice
    logs.splice(0, TRIM);
    rebuild(selected);
    if (!pinned) setScrollTop(Math.max(0, viewport.scrollTop - removedRows * ROW_HEIGHT));
  }

  /** The log of the current match, or the one a running rescan is still looking for. */
  function selectedLog() {
    return current >= 0 ? logs[filtered[matches[current]]] : keepLog;
  }

  /** Recomputes the filtered list and matches, keeping the current match if it survives. */
  function rebuild(selected = selectedLog()) {
    filtered = LS.buildFilteredIndices(logs, levels);
    startScan(selected);
  }

  /** Throws away the matches and searches the filtered list again from the top. */
  function startScan(selected = null) {
    clearTimeout(scanTimer);
    scanTimer = null;
    matches = [];
    scanAt = 0;
    current = -1;
    keepLog = selected;
    renderVersion += 1;
    scanStep();
  }

  /** Searches for a few milliseconds, then yields so the page stays responsive. */
  function scanStep() {
    scanTimer = null;
    if (!pattern) return;
    const deadline = performance.now() + SCAN_SLICE_MS;
    const found = LS.scanMatches(logs, filtered, pattern, scanAt, () => performance.now() > deadline);
    scanAt = found.next;
    found.positions.forEach((position) => {
      if (logs[filtered[position]] === keepLog) current = matches.length;
      matches.push(position);
    });
    if (scanAt < filtered.length) scanTimer = setTimeout(scanStep, 0);
    else keepLog = null;
    scheduleRender();
  }

  /** Samples the error share of the last second and redraws the sparkline. */
  function sampleErrors() {
    if (paused) return;
    const recent = logs.slice(-PER_SECOND);
    samples.push(recent.filter((log) => log.level === 'ERROR').length / recent.length);
    if (samples.length > SAMPLES) samples.shift();
    drawSparkline();
  }

  /** Draws the error-rate line on the canvas. */
  function drawSparkline() {
    const context = sparkline.getContext('2d');
    const { width, height } = sparkline;
    const top = Math.max(0.2, ...samples);
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#ff6b6b';
    context.lineWidth = 1.5;
    context.beginPath();
    samples.forEach((rate, i) => {
      const x = (i / (SAMPLES - 1)) * width;
      const y = height - 2 - (rate / top) * (height - 4);
      if (i) context.lineTo(x, y);
      else context.moveTo(x, y);
    });
    context.stroke();
    const latest = Math.round((samples[samples.length - 1] || 0) * 100);
    sparkline.setAttribute('aria-label', `Error rate over the last 60 seconds, now ${latest}%`);
  }

  /** Batches all drawing into the next animation frame. */
  function scheduleRender() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  /** Sizes the spacer, follows the tail when pinned and draws the visible rows. */
  function render() {
    frame = 0;
    if (pinned && viewport.scrollTop < lastTop - 1 && lastTop <= spacer.offsetHeight - viewport.clientHeight) pinned = false;
    spacer.style.height = `${filtered.length * ROW_HEIGHT}px`;
    if (pinned) setScrollTop(filtered.length * ROW_HEIGHT - viewport.clientHeight);
    else lastTop = viewport.scrollTop;
    renderRows();
    renderStats();
  }

  /** Scrolls from code and remembers where, so the scroll event is not mistaken for the user. */
  function setScrollTop(value) {
    viewport.scrollTop = value;
    lastTop = viewport.scrollTop;
  }

  /** Reuses a small pool of row nodes for the visible range. */
  function renderRows() {
    const { start, end } = LS.getVisibleRange(viewport.scrollTop, viewport.clientHeight, ROW_HEIGHT, filtered.length);
    const count = Math.min(end - start, LS.MAX_ROWS);
    while (pool.length < count) pool.push(createRow());
    pool.forEach((row, i) => {
      if (i >= count) {
        row.node.remove();
        return;
      }
      if (!row.node.isConnected) spacer.append(row.node);
      fillRow(row, start + i);
    });
  }

  /** Builds one reusable row. */
  function createRow() {
    const node = document.createElement('div');
    node.className = 'log-row';
    const [time, level, body] = ['ls-time', 'ls-level', 'ls-body'].map((name) => {
      const span = document.createElement('span');
      span.className = name;
      node.append(span);
      return span;
    });
    return { node, time, level, body, key: '' };
  }

  /** Writes one log into a row, using text nodes only. */
  function fillRow(row, position) {
    const log = logs[filtered[position]];
    const isCurrent = current >= 0 && matches[current] === position;
    row.node.style.transform = `translateY(${position * ROW_HEIGHT}px)`;
    row.node.classList.toggle('ls-current', isCurrent);
    const key = `${log.id}:${renderVersion}`;
    if (row.key === key) return;
    row.key = key;
    row.node.dataset.id = log.id;
    row.node.dataset.level = log.level;
    const ranges = pattern ? LS.matchRanges(LS.rowText(log), pattern) : [];
    let offset = 0;
    LS.rowParts(log).forEach((text, i) => {
      fillColumn([row.time, row.level, row.body][i], text, LS.clipRanges(ranges, offset, text.length));
      offset += text.length + 1; // the space that joins the columns in rowText
    });
  }

  /** Sets one column's text, wrapping search hits in <mark> elements. */
  function fillColumn(element, text, ranges) {
    if (!ranges.length) {
      element.textContent = text;
      return;
    }
    const parts = [];
    let done = 0;
    ranges.forEach(([start, end]) => {
      const mark = document.createElement('mark');
      mark.textContent = text.slice(start, end);
      parts.push(text.slice(done, start), mark);
      done = end;
    });
    element.replaceChildren(...parts, text.slice(done));
  }

  /** Updates the counters and the Jump to Latest button. */
  function renderStats() {
    $('ls-total').textContent = logs.length.toLocaleString('en-US');
    $('ls-filtered').textContent = filtered.length.toLocaleString('en-US');
    $('ls-nodes').textContent = document.querySelectorAll('.log-row').length;
    $('ls-match-count').textContent = `${current + 1} / ${matches.length}${scanTimer ? '…' : ''}`;
    jumpButton.hidden = pinned;
  }

  /** Tells user scrolls apart from our own by comparing with the last position we set. */
  function handleScroll() {
    const top = viewport.scrollTop;
    if (Math.abs(top - lastTop) <= 1) {
      scheduleRender();
      return;
    }
    const atBottom = viewport.scrollHeight - top - viewport.clientHeight < 2;
    pinned = top > lastTop && atBottom;
    lastTop = top;
    scheduleRender();
  }

  /** Scrolling up with the wheel or keys un-pins before the next frame can pull the view back. */
  function unpin() {
    pinned = false;
    scheduleRender();
  }

  /** Runs the search for the current input. */
  function runSearch() {
    clearTimeout(searchTimer);
    searchTimer = null;
    pattern = LS.createPattern(searchInput.value, regexToggle.checked);
    $('ls-search-error').textContent = LS.patternProblem(searchInput.value, regexToggle.checked);
    startScan();
    scheduleRender();
  }

  /** Moves to the next or previous match and centres it. */
  function goToMatch(direction) {
    if (searchTimer) runSearch();
    current = LS.nextMatchIndex(current, matches.length, direction);
    if (current < 0) return;
    keepLog = null;
    pinned = false;
    spacer.style.height = `${filtered.length * ROW_HEIGHT}px`;
    setScrollTop(matches[current] * ROW_HEIGHT - (viewport.clientHeight - ROW_HEIGHT) / 2);
    scheduleRender();
  }

  /** Starts the stream and the sparkline sampling. */
  function startTimers() {
    stopTimers();
    streamClock = performance.now();
    streamTimer = setInterval(streamTick, TICK_MS);
    sampleTimer = setInterval(sampleErrors, 1000);
  }

  /** Stops every timer and pending frame. */
  function stopTimers() {
    clearInterval(streamTimer);
    clearInterval(sampleTimer);
    clearTimeout(searchTimer);
    clearTimeout(scanTimer);
    scanTimer = null;
  }

  seedLogs();
  levelBoxes.forEach((box) => box.addEventListener('change', () => {
    levels = new Set(levelBoxes.filter((item) => item.checked).map((item) => item.value));
    rebuild();
    scheduleRender();
  }));
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    streamClock = performance.now();
    if (paused) clearInterval(streamTimer);
    else streamTimer = setInterval(streamTick, TICK_MS);
    pauseButton.textContent = paused ? 'Resume' : 'Pause';
  });
  jumpButton.addEventListener('click', () => {
    pinned = true;
    lastTop = 0;
    viewport.focus({ preventScroll: true });
    scheduleRender();
  });
  viewport.addEventListener('scroll', handleScroll, { passive: true });
  viewport.addEventListener('wheel', (event) => {
    if (event.deltaY < 0) unpin();
  }, { passive: true });
  viewport.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) unpin();
  });
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, SEARCH_DELAY);
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    goToMatch(event.shiftKey ? -1 : 1);
  });
  regexToggle.addEventListener('change', runSearch);
  document.getElementById('ls-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    goToMatch(1);
  });
  $('ls-prev').addEventListener('click', () => goToMatch(-1));
  window.addEventListener('pagehide', stopTimers);
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    if (!paused) startTimers();
    scanStep(); // finish a search that leaving the page interrupted
  });

  startTimers();
  scheduleRender();
}());
