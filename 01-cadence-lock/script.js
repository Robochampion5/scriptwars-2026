// CadenceLock: user interface.
// Captures keystroke timing, renders the rhythm chart and stores the profile.
(function () {
  'use strict';

  const PROFILE_KEY = 'cl_profile';
  const HISTORY_KEY = 'cl_history';
  const REPS_NEEDED = 3;
  const HISTORY_SIZE = 5;
  const BLOCKED_INPUT = ['insertFromPaste', 'insertFromDrop', 'insertFromYank', 'insertReplacementText'];

  /** Finds an element by its data-testid. */
  const $ = (testId) => document.querySelector(`[data-testid="${testId}"]`);
  const passphraseInput = $('cl-passphrase-setup');
  const enrollInput = $('cl-enroll-input');
  const verifyInput = $('cl-verify-input');
  const toleranceInput = $('cl-tolerance');
  const modeToggle = $('cl-mode-toggle');
  const bars = $('cl-bars');
  const historyList = $('cl-history');
  const resultBox = $('cl-result');
  const enrollMessage = document.getElementById('cl-enroll-message');

  let profile = readStore(PROFILE_KEY, CL.isValidProfile);
  let history = readStore(HISTORY_KEY, isValidHistory) || [];
  let reps = [];
  let lastAttempt = null;

  /** Reads and validates a JSON value from localStorage. */
  function readStore(key, isValid) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return isValid(value) ? value : null;
    } catch {
      return null;
    }
  }

  /** Writes a JSON value, or removes the key when the value is null. */
  function writeStore(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      enrollMessage.textContent = 'This browser blocked storage, so the profile lasts until you close the tab.';
    }
  }

  /** True when a stored history list is well formed. */
  function isValidHistory(list) {
    return Array.isArray(list) && list.length <= HISTORY_SIZE
      && list.every((item) => item && Number.isFinite(item.score) && typeof item.granted === 'boolean' && typeof item.mode === 'string');
  }

  /** Tolerance slider value as a fraction. */
  const currentTolerance = () => Number(toleranceInput.value) / 100;
  /** Comparison mode chosen by the checkbox. */
  const currentMode = () => (modeToggle.checked ? 'normalized' : 'strict');

  /** Attaches keystroke tracking and paste blocking to one typing field. */
  function createTracker(input, expected) {
    const state = { value: '', times: [], keyTime: null };
    input.addEventListener('keydown', (event) => handleKeydown(event, state));
    input.addEventListener('beforeinput', (event) => {
      if (BLOCKED_INPUT.includes(event.inputType)) blockPaste(event);
    });
    ['paste', 'drop', 'contextmenu'].forEach((type) => input.addEventListener(type, blockPaste));
    input.addEventListener('input', (event) => handleInput(event, state, expected));
    return {
      /** Gaps typed so far. */
      intervals: () => CL.getIntervals(state.times),
      /** Empties the field and its timestamps. */
      reset: () => clearField(input, state)
    };
  }

  /** Empties one field and forgets its timestamps. */
  function clearField(input, state) {
    input.value = '';
    Object.assign(state, { value: '', times: [], keyTime: null });
  }

  /** Stamps the time of a character key; held-key repeats and shortcuts are ignored. */
  function handleKeydown(event, state) {
    const isCharacter = event.key.length === 1;
    const isShortcut = event.metaKey || (event.ctrlKey && !event.altKey);
    if (isShortcut && event.key.toLowerCase() === 'v') blockPaste(event);
    else if (event.repeat && isCharacter) event.preventDefault();
    else if (isCharacter && !isShortcut) state.keyTime = performance.now();
  }

  /** Keeps timestamps in step with the text; an edit anywhere but the end restarts the attempt. */
  function handleInput(event, state, expected) {
    const input = event.target;
    const next = input.value;
    if (!CL.isEndEdit(state.value, next, input.selectionStart, event.isComposing)) {
      clearField(input, state);
      warn(input, 'Edit only at the end: the attempt was reset. Type the passphrase again from the start.');
      renderBars(expected());
      return;
    }
    const times = CL.syncTimestamps(state.times, state.value, next, state.keyTime ?? performance.now());
    Object.assign(state, { value: next, times, keyTime: null });
    renderBars(expected(), CL.getIntervals(times), next);
  }

  /** Shows a warning next to the field it concerns. */
  function warn(input, message) {
    if (input === verifyInput) showResult('–', message, '');
    else enrollMessage.textContent = message;
  }

  /** Cancels a paste or drop and says why. */
  function blockPaste(event) {
    event.preventDefault();
    warn(event.target, 'Pasting is blocked. Type the passphrase so your rhythm can be measured.');
  }

  /** Saved profile gaps: what unlocking is compared against. */
  function profileIntervals() {
    return profile ? profile.intervals : [];
  }

  /** While enrolling, compare against the repetitions so far. */
  function enrollIntervals() {
    return reps.length && reps.length < REPS_NEEDED ? CL.averageProfiles(reps) : profileIntervals();
  }

  /** Draws one expected and one actual bar for each gap in the passphrase. */
  function renderBars(expected = profileIntervals(), actual = [], typed = '') {
    const text = passphraseInput.value;
    const count = Math.max(text.length - 1, actual.length, 0);
    const shown = CL.compareIntervals(expected, actual, currentMode());
    const max = Math.max(1, ...expected, ...shown);
    while (bars.children.length > count) bars.lastChild.remove();
    while (bars.children.length < count) bars.append(createColumn());
    Array.from(bars.children).forEach((column, i) => {
      const [expectedBar, actualBar] = column.firstChild.children;
      expectedBar.style.height = `${((expected[i] || 0) / max) * 100}%`;
      actualBar.style.height = `${((shown[i] || 0) / max) * 100}%`;
      const off = i < expected.length && i < shown.length && CL.scoreGap(expected[i], shown[i], currentTolerance()) === 0;
      actualBar.classList.toggle('cl-off', off);
      column.lastChild.textContent = text[i + 1] || typed[i + 1] || '';
    });
    bars.setAttribute('aria-label', `Rhythm chart: ${actual.length} of ${count} gaps typed`);
  }

  /** Builds an empty chart column. */
  function createColumn() {
    const column = document.createElement('div');
    column.className = 'cl-column';
    const pair = document.createElement('div');
    pair.className = 'cl-pair';
    ['cl-bar-expected', 'cl-bar-actual'].forEach((name) => {
      const bar = document.createElement('div');
      bar.className = name;
      pair.append(bar);
    });
    const label = document.createElement('span');
    label.className = 'cl-char';
    column.append(pair, label);
    return column;
  }

  /** Accepts or rejects one enrollment repetition. */
  function submitEnrollment(event) {
    event.preventDefault();
    const passphrase = passphraseInput.value;
    const intervals = enroll.intervals();
    const problem = enrollmentProblem(passphrase, enrollInput.value);
    if (problem) {
      enrollMessage.textContent = problem;
    } else {
      if (reps.length >= REPS_NEEDED) reps = [];
      reps.push(intervals);
      if (reps.length === REPS_NEEDED) saveProfile(passphrase);
      else enrollMessage.textContent = `Repetition ${reps.length} recorded. Type it again.`;
    }
    enroll.reset();
    renderProgress();
    renderBars();
  }

  /** Returns why a repetition cannot count, or an empty string. */
  function enrollmentProblem(passphrase, typed) {
    if (passphrase.length < 4) return 'Choose a passphrase of at least 4 characters.';
    if (typed !== passphrase) return 'That did not match the passphrase exactly, so it was not counted.';
    return '';
  }

  /** Stores the averaged profile after the last repetition. */
  function saveProfile(passphrase) {
    profile = { version: 1, passphrase, intervals: CL.averageProfiles(reps), reps };
    lastAttempt = null;
    enrollMessage.textContent = 'Profile saved. Now try to unlock.';
    writeStore(PROFILE_KEY, profile);
  }

  /** Shows enrollment progress as n/3. */
  function renderProgress() {
    const done = reps.length || (profile && profile.passphrase === passphraseInput.value ? REPS_NEEDED : 0);
    $('cl-enroll-progress').textContent = `${done}/${REPS_NEEDED}`;
    document.getElementById('cl-meter-fill').style.width = `${(done / REPS_NEEDED) * 100}%`;
  }

  /** Judges one unlock attempt and records it in the history. */
  function submitAttempt(event) {
    event.preventDefault();
    if (!profile) {
      showResult('–', 'Enroll first: type the passphrase 3 times in step 1.', '');
      verify.reset();
      return;
    }
    if (!verifyInput.value) return;
    lastAttempt = { textMatches: verifyInput.value === profile.passphrase, intervals: verify.intervals() };
    const verdict = judge(lastAttempt);
    history = [{ score: verdict.score, granted: verdict.granted, mode: currentMode() }, ...history].slice(0, HISTORY_SIZE);
    writeStore(HISTORY_KEY, history);
    renderBars(profile.intervals, lastAttempt.intervals, verifyInput.value);
    verify.reset();
    renderVerdict(verdict);
    renderHistory();
  }

  /** Scores an attempt with the current tolerance and mode. */
  function judge(attempt) {
    const score = attempt.textMatches
      ? CL.scoreAttempt(profile.intervals, attempt.intervals, currentTolerance(), currentMode())
      : 0;
    return { score, granted: attempt.textMatches && score >= CL.PASS_MARK, textMatches: attempt.textMatches };
  }

  /** Announces a verdict. */
  function renderVerdict({ score, granted, textMatches }) {
    let reason = `rhythm ${granted ? 'matches' : 'is below'} the ${CL.PASS_MARK}% pass mark.`;
    if (!textMatches) reason = 'the text does not match the passphrase.';
    showResult(`${score}%`, `${granted ? 'Access granted' : 'Access denied'}: ${reason}`, granted ? 'granted' : 'denied');
  }

  /** Updates the result panel. */
  function showResult(score, message, state) {
    $('cl-score').textContent = score;
    document.getElementById('cl-verdict').textContent = message;
    resultBox.dataset.state = state;
  }

  /** Lists the most recent attempts, newest first. */
  function renderHistory() {
    historyList.replaceChildren(...history.map((item) => {
      const row = document.createElement('li');
      row.textContent = `${item.score}% ${item.granted ? 'granted' : 'denied'} (${item.mode})`;
      return row;
    }));
  }

  /** Re-scores the last attempt when the tolerance or mode changes. */
  function applySettings() {
    document.getElementById('cl-tolerance-value').textContent = `${toleranceInput.value}%`;
    if (profile && lastAttempt) {
      renderVerdict(judge(lastAttempt));
      renderBars(profile.intervals, lastAttempt.intervals);
    }
  }

  /** Erases the profile, history and any typing in progress. */
  function eraseAll() {
    profile = null;
    history = [];
    reps = [];
    lastAttempt = null;
    writeStore(PROFILE_KEY, null);
    writeStore(HISTORY_KEY, null);
    enroll.reset();
    verify.reset();
    enrollMessage.textContent = 'Profile and history erased.';
    showResult('–', 'Locked. Enroll, then try to unlock.', '');
    renderProgress();
    renderHistory();
    renderBars();
  }

  const enroll = createTracker(enrollInput, enrollIntervals);
  const verify = createTracker(verifyInput, profileIntervals);
  document.getElementById('cl-enroll-form').addEventListener('submit', submitEnrollment);
  document.getElementById('cl-verify-form').addEventListener('submit', submitAttempt);
  passphraseInput.addEventListener('input', () => {
    reps = [];
    enroll.reset();
    renderProgress();
    renderBars();
    if (profile && profile.passphrase !== passphraseInput.value) {
      enrollMessage.textContent = 'The saved profile keeps the old passphrase until you enroll this one 3 times.';
    }
  });
  toleranceInput.addEventListener('input', applySettings);
  modeToggle.addEventListener('change', applySettings);
  $('cl-reset').addEventListener('click', eraseAll);

  if (profile) passphraseInput.value = profile.passphrase;
  renderProgress();
  renderHistory();
  renderBars();
}());
