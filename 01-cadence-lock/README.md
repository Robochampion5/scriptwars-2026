# CadenceLock (Task 01, 100 pts)

A lock that checks your typing rhythm as well as your passphrase.
Plain HTML, CSS and JavaScript using the Performance API and localStorage.

Live: https://scriptwars-2026.vercel.app/01-cadence-lock/

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup: rhythm chart, enroll form, unlock form, history |
| `style.css` | Layout and theme |
| `core.js` | Pure logic: intervals, timestamp syncing, averaging, scoring |
| `script.js` | UI: key capture, paste blocking, rendering, storage |
| `screenshots/` | Screenshots used below |

## Run

Open `index.html` in a browser, or serve this folder with any static server.

## Features

- [x] 1. Enroll a custom passphrase over 3 successful repetitions; the profile persists in localStorage (`cl_profile`)
- [x] 2. Inter-key latencies captured with `performance.now()`; `event.repeat` ignored
- [x] 3. Paste, drop, context-menu paste and Ctrl/Cmd+V blocked in both typing fields
- [x] 4. Backspace and clearing keep the timestamp array aligned with the text
- [x] 5. Tolerance slider changes verification strictness, re-scoring the last attempt live
- [x] 6. Expected vs actual bars for every gap, updating while you type
- [x] 7. Accessible granted/denied message with a numeric similarity percentage
- [x] 8. Keyboard accessible layout for desktop widths
- [x] 9. (Optional) Normalized rhythm mode or strict millisecond mode
- [x] 10. (Optional) History of the last 5 attempts
- [x] 11. Zero console errors or warnings
- [x] 12. Algorithm documented, screenshots, live demo

## How the score works

A passphrase of n characters has n−1 gaps. Enrollment stores the mean of each gap over 3 repetitions.

For each gap: `score = max(0, 1 − |actual − expected| / (tolerance × expected))`.
The attempt score is the mean of the gap scores, as a whole percentage (`scoreAttempt`, `core.js` line 38).
Access is granted when the text matches exactly **and** the score is at least 60.
Normalized mode first rescales the attempt so its total time equals the profile's total (`compareIntervals`, line 20), so typing uniformly faster or slower is not penalised.

## Screenshots

![Start screen](screenshots/1-start.png)
![Access granted](screenshots/2-granted.png)
![Access denied](screenshots/3-denied.png)

## Q1. Type 5 letters, press Backspace twice, then hold Shift for a capital. How do the timestamps stay in sync?

`keydown` only notes the time of keys that type a character (`handleKeydown`, `script.js` line 81):

```js
const isCharacter = event.key.length === 1;
const isShortcut = event.metaKey || (event.ctrlKey && !event.altKey);
if (isShortcut && event.key.toLowerCase() === 'v') blockPaste(event);
else if (event.repeat && isCharacter) event.preventDefault();
else if (isCharacter && !isShortcut) state.keyTime = performance.now();
```

The array itself changes in the `input` event (`handleInput`, line 90), which calls `syncTimestamps` (`core.js` line 46). That function compares the old and new text and splices the array at the position that changed:

```js
return [...timestamps.slice(0, head), ...added, ...timestamps.slice(previous.length - tail)];
```

- 5 letters: 5 timestamps.
- Backspace twice: `event.key` is `"Backspace"`, so no time is noted. Each `input` event removes the deleted character's timestamp, leaving 3.
- Holding Shift: `"Shift"` is not a character and fires no `input` event, so nothing changes.
- The capital: its own `keydown` notes the time and `input` appends it. 4 characters, 4 timestamps.

## Q2. A saved gap is 200 ms and you type it at 300 ms. What is the score, and what does the slider change?

The allowed difference is `tolerance × 200`, and the actual difference is 100 ms (`scoreGap`, `core.js` line 31). Results from `scoreAttempt([200], [300], tolerance)` in strict mode:

| Tolerance | Allowed difference | Score |
|---|---|---|
| 35% (default) | 70 ms | 0 |
| 50% | 100 ms | 0 |
| 75% | 150 ms | 33 |
| 100% | 200 ms | 50 |

The slider changes only the width of the allowed window. Moving it re-scores the last attempt immediately (`applySettings`, `script.js` line 246). A 50% slower gap stays below the 60% pass mark even at the maximum. In normalized mode a single gap is rescaled to 200 ms and scores 100, because only relative rhythm counts.
