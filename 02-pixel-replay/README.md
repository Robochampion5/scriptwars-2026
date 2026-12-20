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

One line per official user story, in the brief's order.

- [x] 1. Render a 16×16 interactive pixel grid using CSS Grid and Vanilla JS event delegation. *One set of pointer listeners on the grid.*
- [x] 2. Support both click and click-and-drag painting smoothly, stopping cleanly if the pointer is released outside the grid. *Pointer capture; fast drags are joined with `lineCells`.*
- [x] 3. Provide a color palette, custom `<input type="color">` picker, and an Eraser tool. *Pencil, Eraser and Bucket show which is active.*
- [x] 4. Implement working Undo and Redo buttons (plus Ctrl+Z / Ctrl+Y shortcuts). *Cmd works in place of Ctrl on macOS, and Ctrl/Cmd+Shift+Z also redoes.*
- [x] 5. Clear the Redo stack automatically whenever the user paints a new pixel after undoing. *`push` in `createHistory`.*
- [x] 6. Record every paint action in order and implement a "Replay" button that animates the artwork from a blank grid. *`actionLog`; see Q2.*
- [x] 7. Support at least 2 replay speeds (1x and 2x or 4x) and prevent editing while replay is active. *1x, 2x and 4x.*
- [x] 8. Persist the current artwork in localStorage across page reloads and include a "Clear Board" button. *Key `px_state`.*
- [x] 9. (Optional) Add a Paint Bucket (Flood Fill) tool or Export to PNG button. *Both.*
- [x] 10. Validate the HTML, CSS, and JS code with zero console errors. *html-validate, stylelint (standard) and eslint (recommended) report no errors (checked during development; the tooling is kept outside this repo).*
- [x] 11. Document your Undo/Redo and Replay data structure, include screenshots or a short screen recording in the README, and deploy the live site. *This file and the live link above.*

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

```js
replayTimer = setTimeout(playStep, STEP_MS / Number(speedSelect.value)); // inside playStep

function stopReplay() {
  clearTimeout(replayTimer);
  replayTimer = null;
  render();
  updateControls();
}
```

- **Speed change:** each step reads the select when scheduling the next one, so the new speed applies from the following step without restarting.
- **Clear Board:** `clearBoard` (line 207) empties the grid, both stacks and the log, and calls `stopReplay` (line 199), which `clearTimeout`s the single pending step. No later step can paint.
- Painting, undo, redo, tools and export are disabled until replay ends or is stopped; the finished artwork is then restored.
