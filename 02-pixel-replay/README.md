# PixelReplay (Task 02, 100 pts)

A 16×16 pixel art studio with undo/redo and a time-lapse of your drawing.
Plain HTML, CSS and JavaScript using CSS Grid and Pointer Events.

Live: https://scriptwars-2026.vercel.app/02-pixel-replay/

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup: canvas grid and tool panels |
| `style.css` | Layout and theme |
| `core.js` | Pure logic: history stacks, strokes, flood fill, saved-state validation |
| `script.js` | UI: delegated painting, controls, replay, autosave, export |
| `screenshots/` | Screenshots used below |

## Run

Open `index.html` in a browser, or serve this folder with any static server.

## Features

- [x] 1. 16×16 CSS Grid with one delegated set of pointer listeners on the grid
- [x] 2. Click and drag painting that ends cleanly when released outside the grid
- [x] 3. Palette, custom `input type="color"` and Eraser
- [x] 4. Undo and Redo buttons, Ctrl/Cmd+Z, Ctrl+Y, Ctrl/Cmd+Shift+Z
- [x] 5. A new edit after undo clears redo
- [x] 6. Every action recorded in order; Replay animates from a blank board
- [x] 7. Replay at 1x, 2x and 4x; editing is disabled while it runs
- [x] 8. Artwork persists across reloads (`px_state`); Clear Board
- [x] 9. (Optional) Paint bucket and Export PNG
- [x] 10. Zero console errors or warnings
- [x] 11. Data structure documented, screenshots, live demo

Keyboard painting: focus the board, move with the arrow keys, paint with Space or Enter.

## Data structures

```js
undoStack = [ { cells: Map(index → { before, after }) }, ... ]  // one entry per stroke
redoStack = [ same shape ]                                      // emptied by any new edit
actionLog = [ [ [index, colour], ... ], ... ]                   // chronological, drives Replay
```

An empty cell is the colour `""`. Undo writes each `before` back; redo writes each `after`.

## Screenshots

![Artwork](screenshots/1-artwork.png)
![Replay in progress](screenshots/2-replaying.png)
![Bucket fill](screenshots/3-bucket-fill.png)

## Q1. You drag over 5 cells. What is pushed to `undoStack`? What if a cell is crossed twice?

Nothing is pushed while dragging. The stroke collects changes in a `Map`, and on release `endStroke` (`script.js` line 152) calls `commit` (line 102), which pushes **one** entry. For 5 empty cells painted red:

```js
{ cells: Map {
  0 => { before: '', after: '#ff0000' },
  1 => { before: '', after: '#ff0000' },
  /* ...cells 2, 3, 4 the same */
} }
```

The second crossing changes nothing. `recordCell` (`core.js` line 42) returns early because the cell already has the colour, and `before` is only written the first time a cell enters the map:

```js
if (grid[index] === color) return false;
const change = cells.get(index);
if (change) change.after = color;
else cells.set(index, { before: grid[index], after: color });
```

So one Undo restores the colour from before the drag. A stroke that changed nothing is not pushed at all.

## Q2. Does replay read `undoStack` or a separate log? What about speed changes and Clear during replay?

It reads the separate `actionLog` (`startReplay`, `script.js` line 175). Undo and redo are appended to that log too (`stepHistory`, line 161), so replay shows what really happened, including corrections.

- **Speed change:** each step reads the select when scheduling the next one, so the new speed applies from the following step without restarting.
- **Clear Board:** `clearBoard` (line 207) empties the grid, both stacks and the log, and calls `stopReplay` (line 199), which `clearTimeout`s the single pending step. No later step can paint.
- Painting, undo, redo, tools and export are disabled until replay ends or is stopped; the finished artwork is then restored.
