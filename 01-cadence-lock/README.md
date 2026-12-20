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

One line per official user story, in the brief's order.

- [x] 1. Allow users to enroll a custom passphrase across 3 successful repetitions and persist the rhythm profile in localStorage. *Step 1, with an n/3 progress bar; key `cl_profile`.*
- [x] 2. Capture inter-keystroke latencies using performance.now() while ignoring event.repeat events. *`handleKeydown`.*
- [x] 3. Block pasting into both enrollment and verification inputs. *`paste`, `drop`, context menu, `beforeinput` and Ctrl/Cmd+V.*
- [x] 4. Handle Backspace and clearing the input without corrupting the timestamp array or causing off-by-one errors. *`syncTimestamps`; an edit anywhere but the end resets the attempt with a message. See Q1.*
- [x] 5. Provide a configurable tolerance/threshold slider that updates verification strictness. *5% to 100%, re-scores the last attempt.*
- [x] 6. Display a visual cadence comparison (expected vs. actual beat bars) after or during each attempt. *Updates while typing.*
- [x] 7. Display clear, accessible unlocked/denied feedback with a numeric similarity percentage. *`<output aria-live>`.*
- [x] 8. Ensure the layout is responsive and keyboard-accessible across desktop screen sizes. *No horizontal overflow at 1024px or 1920px; native controls with visible focus.*
- [x] 9. (Optional) Add a toggle between Normalized Rhythm Mode (relative speed) and Strict Millisecond Mode. *The "Normalized rhythm" checkbox.*
- [x] 10. (Optional) Add an "Attempt History" log showing the last 5 unlock attempts and their rhythm match scores. *Key `cl_history`.*
- [x] 11. Validate the HTML, CSS, and JS code with zero console errors. *html-validate, stylelint (standard) and eslint (recommended) report no errors (checked during development; the tooling is kept outside this repo).*
- [x] 12. Document how your similarity algorithm works, include screenshots or a short screen recording in the README, and deploy the live site. *This file and the live link above.*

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

`keydown` only notes the time of keys that type a character (`handleKeydown`, `script.js` line 84):

```js
const isCharacter = event.key.length === 1;
const isShortcut = event.metaKey || (event.ctrlKey && !event.altKey);
if (isShortcut && event.key.toLowerCase() === 'v') blockPaste(event);
else if (event.repeat && isCharacter) event.preventDefault();
else if (isCharacter && !isShortcut) state.keyTime = performance.now();
```

The array itself changes in the `input` event (`handleInput`, line 93), which calls `syncTimestamps` (`core.js` line 46). That function compares the old and new text and splices the array at the position that changed:

```js
return [...timestamps.slice(0, head), ...added, ...timestamps.slice(previous.length - tail)];
```

- 5 letters: 5 timestamps.
- Backspace twice: `event.key` is `"Backspace"`, so no time is noted. Each `input` event removes the deleted character's timestamp, leaving 3.
- Holding Shift: `"Shift"` is not a character and fires no `input` event, so nothing changes.
- The capital: its own `keydown` notes the time and `input` appends it. 4 characters, 4 timestamps.

Only edits at the end count. Typing, deleting or cutting anywhere else (or several characters arriving at once) would make gaps that nobody typed, so `handleInput` empties the field, says why and waits for a fresh start (`isEndEdit` in `core.js`).

## Q2. A saved gap is 200 ms and you type it at 300 ms. What is the score, and what does the slider change?

The allowed difference is `tolerance × 200`, and the actual difference is 100 ms (`scoreGap`, `core.js` line 31). Results from `scoreAttempt([200], [300], tolerance)` in strict mode:

| Tolerance | Allowed difference | Score |
|---|---|---|
| 35% (default) | 70 ms | 0 |
| 50% | 100 ms | 0 |
| 75% | 150 ms | 33 |
| 100% | 200 ms | 50 |

The slider changes only the width of the allowed window. Moving it re-scores the last attempt immediately (`applySettings`, `script.js` line 257). A 50% slower gap stays below the 60% pass mark even at the maximum. In normalized mode a single gap is rescaled to 200 ms and scores 100, because only relative rhythm counts.
