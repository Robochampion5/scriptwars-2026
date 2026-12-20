# LogStream 50K (Task 04, 200 pts)

A log inspector holding 50,000+ live logs with at most 60 row nodes in the DOM.
Plain HTML, CSS and JavaScript with a hand-written virtual list.

Live: https://scriptwars-2026.vercel.app/04-logstream-50k/

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup: stats, filters, search, terminal viewport |
| `style.css` | Layout and theme; fixed 600px viewport and 24px rows |
| `core.js` | Pure logic: visible range, filtering, search, match navigation |
| `generator.js` | Seeded log generator, written for this entry (see "Log records") |
| `script.js` | UI: row pool, streaming, auto-scroll, filters, search, sparkline |
| `screenshots/` | Screenshots used below |

## Run

Open `index.html` in a browser, or serve this folder with any static server.

## Features

One line per official user story, in the brief's order.

- [x] 1. Load 50,000 initial logs and stream 25 new logs per second without freezing the UI thread. *One render per animation frame.*
- [x] 2. Strictly maintain document.querySelectorAll('.log-row').length <= 60 during load, scrolling, and filtering. *Recycled row pool; see Q1.*
- [x] 3. Implement smooth virtual scrolling with accurate scrollbar height and zero row overlap or drift. *Full-height spacer, fixed 24px rows.*
- [x] 4. Support sticky auto-scroll that pauses immediately when the user scrolls up and displays a "Jump to Latest" button. *See Q2.*
- [x] 5. Filter logs by severity level (INFO, WARN, ERROR, DEBUG) cleanly against both historical and incoming logs. *Four checkboxes.*
- [x] 6. Support live keyword search with match count display and highlighted matches. *Matches the whole visible row (time, level, service, message), ignoring case, so `ERROR` or the regex `ERROR|WARN` work. Hits are wrapped in `<mark>`; the first 300 characters of a row are searched.*
- [x] 7. Implement "Next Match" and "Previous Match" navigation that jumps the virtual viewport directly to the matching log line. *Buttons, Enter and Shift+Enter.*
- [x] 8. Display live stats (Total Logs, Filtered Count, and Rendered DOM Nodes) plus a Pause/Resume stream button. *Header and controls bar.*
- [x] 9. (Optional) Add Regex search support (with invalid-regex error handling) or a live Canvas error-rate sparkline. *Both; regexes that could freeze the page are refused, see "Safe search".*
- [x] 10. Ensure zero console errors and clean memory management during extended streaming. *Buffer capped at 100,000 logs; html-validate, stylelint and eslint report no errors (checked during development; the tooling is kept outside this repo).*
- [x] 11. Document your virtualization approach, include screenshots or a short screen recording in the README, and deploy the live site. *This file and the live link above.*

## Virtualization

The spacer is `filtered.length × 24px` tall. `getVisibleRange` (`core.js` line 9) turns `scrollTop` into a `[start, end)` range with 5 rows of overscan. `renderRows` (`script.js` line 175) moves a small pool of row nodes to those positions with `translateY` and rewrites their text. All drawing is batched into one `requestAnimationFrame`.

Filtering keeps an array of indices into the log buffer and extends it as logs arrive. The buffer holds at most 100,000 logs; past that the oldest 5,000 are dropped, so memory stays bounded and "Total logs" counts what is held.

## Safe search

A JavaScript regex cannot be stopped once it starts on a line, so risky ones are refused before they run, with a message under the search box:

- longer than 100 characters;
- a repeated group that holds a repeat or `|`, such as `(a+)+` or `(a|aa)*`;
- so many repeats and alternations together that one line could be split too many ways (two of `.*` are fine, three are not). This is a deliberately cautious estimate (`canRunAway` in `core.js`), so a few harmless patterns such as `(\d+\.){3}` are refused too.

Search runs on the row as one line, `HH:MM:SS LEVEL service message` (`rowText` in `core.js`), so `^` anchors at the time. Only its first 300 characters are searched. Accepted patterns are scanned in 8 ms slices (`scanStep` in `script.js`), so scrolling and streaming carry on; the match count ends in `…` until the scan finishes.

## Log records

The brief mentions a provided starter `generator.js`, but the task page links no file, so this one is my own. `LS.createGenerator(seed)` returns `next(ts)`, and each call returns one record:

```js
{ id: 1, ts: 1766200000000, level: 'INFO', service: 'worker', message: 'user 3305 signed in' }
```

`id` counts up from 1 (`ts` above is an example; it is whatever you pass to `next`), `ts` is epoch milliseconds, and `level` is `INFO`, `WARN`, `ERROR` or `DEBUG`. Only `seedLogs` and `appendLogs` in `script.js` call `next`, so a different generator needs changes in those two places.

## Screenshots

![Streaming](screenshots/1-streaming.png)
![Search](screenshots/2-search.png)
![Filtered](screenshots/3-filtered.png)

## Q1. Fixed pool or re-rendered slice? How is the 60-row limit guaranteed, even zoomed out?

A recycled pool. On every scroll, `renderRows` computes the range and moves the same nodes:

```js
while (pool.length < count) pool.push(createRow());
// per pooled row
row.node.style.transform = `translateY(${position * ROW_HEIGHT}px)`;
```

`createRow` (`script.js` line 190) runs only when the pool is smaller than the visible range; after that nodes are reused.

1. The viewport height is `600px` in CSS, not a share of the window. Zooming out changes how large a CSS pixel is, not how many 24px rows fit in 600px, so about 36 rows are ever needed.
2. `getVisibleRange` also clamps the range, whatever height it is given: `Math.min(total, last, start + MAX_ROWS)` (`core.js` line 13).
3. Nodes beyond the current range are removed from the DOM.

## Q2. How is your scroll told apart from auto-scroll? How does Next Match compute `scrollTop` with a filter on?

Every scroll made by code goes through `setScrollTop` (`script.js` line 169), which remembers the resulting position in `lastTop`. `handleScroll` (line 248) ignores events that land on that position; anything else is the user. Scrolling up un-pins, and returning to the bottom pins again. Wheel-up and ArrowUp/PageUp/Home also un-pin at once (`unpin`, line 261), so a frame of new logs cannot pull the view back. While un-pinned, new rows are added below and `scrollTop` is not touched. The one exception is a buffer trim past 100,000 logs, where `trimBuffer` (line 76) shifts `scrollTop` so the same lines stay in view.

Matches are stored as positions in the **filtered** list, not in the full buffer. `goToMatch` (line 277) centres the match:

```
scrollTop = position × 24 − (viewport.clientHeight − 24) / 2   // clientHeight is 600
```

Changing a filter rebuilds the filtered list and the match positions together (`rebuild`, line 90).
