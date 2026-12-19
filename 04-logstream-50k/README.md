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
| `generator.js` | Seeded log generator (no starter file is linked from the task page) |
| `script.js` | UI: row pool, streaming, auto-scroll, filters, search, sparkline |
| `screenshots/` | Screenshots used below |

## Run

Open `index.html` in a browser, or serve this folder with any static server.

## Features

- [x] 1. Loads 50,000 logs and streams 25 per second
- [x] 2. `.log-row` count stays at or below 60 during load, scroll and filtering
- [x] 3. Full-height spacer gives an accurate scrollbar; fixed 24px rows never drift
- [x] 4. Sticky auto-scroll, paused by scrolling up, with "Jump to Latest"
- [x] 5. INFO / WARN / ERROR / DEBUG filters for existing and incoming logs
- [x] 6. Live search with match count and highlighting
- [x] 7. Next / Previous match (also Enter / Shift+Enter)
- [x] 8. Total, Filtered and DOM node stats; Pause / Resume
- [x] 9. (Optional) Regex search with error message, and a canvas error-rate sparkline
- [x] 10. Zero console errors or warnings; bounded memory
- [x] 11. Approach documented, screenshots, live demo

## Virtualization

The spacer is `filtered.length × 24px` tall. `getVisibleRange` (`core.js` line 9) turns `scrollTop` into a `[start, end)` range with 5 rows of overscan. `renderRows` (`script.js` line 146) moves a small pool of row nodes to those positions with `translateY` and rewrites their text. All drawing is batched into one `requestAnimationFrame`.

Filtering keeps an array of indices into the log buffer and extends it as logs arrive. The buffer holds at most 100,000 logs; past that the oldest 5,000 are dropped, so memory stays bounded and "Total logs" counts what is held.

## Screenshots

![Streaming](screenshots/1-streaming.png)
![Search](screenshots/2-search.png)
![Filtered](screenshots/3-filtered.png)

## Q1. Fixed pool or re-rendered slice? How is the 60-row limit guaranteed, even zoomed out?

A recycled pool. `createRow` (`script.js` line 161) runs only when the pool is smaller than the visible range; after that nodes are reused.

1. The viewport height is `600px` in CSS, not a share of the window. Zooming out changes how large a CSS pixel is, not how many 24px rows fit in 600px, so about 36 rows are ever needed.
2. `getVisibleRange` also clamps the range, whatever height it is given: `Math.min(total, last, start + MAX_ROWS)` (`core.js` line 13).
3. Nodes beyond the current range are removed from the DOM.

## Q2. How is your scroll told apart from auto-scroll? How does Next Match compute `scrollTop` with a filter on?

Every scroll made by code goes through `setScrollTop` (`script.js` line 140), which remembers the resulting position in `lastTop`. `handleScroll` (line 216) ignores events that land on that position; anything else is the user. Scrolling up un-pins, and returning to the bottom pins again. Wheel-up and ArrowUp/PageUp/Home also un-pin at once (`unpin`, line 229), so a frame of new logs cannot pull the view back. While un-pinned, new rows are added below and `scrollTop` is not touched. The one exception is a buffer trim past 100,000 logs, where `trimBuffer` (line 78) shifts `scrollTop` so the same lines stay in view.

Matches are stored as positions in the **filtered** list, not in the full buffer. `goToMatch` (line 249) centres the match:

```
scrollTop = position × 24 − (600 − 24) / 2
```

Changing a filter rebuilds the filtered list and the match positions together (`rebuild`, line 86).
