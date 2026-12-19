// PixelReplay: pure canvas logic, no DOM access.
// Strokes, undo/redo history, flood fill and validation of saved state.
(function (root) {
  'use strict';

  const SIZE = 16;
  const COLOR = /^(#[0-9a-f]{6})?$/;

  /** Creates the undo and redo stacks. */
  function createHistory(undoStack = [], redoStack = []) {
    /** Forgets everything that could be redone. */
    const clearRedo = () => {
      redoStack.length = 0;
    };
    return {
      undoStack,
      redoStack,
      clearRedo,
      /** Records a new edit, which invalidates redo. */
      push(entry) {
        undoStack.push(entry);
        clearRedo();
      },
      /** Moves the newest entry to the redo stack. */
      undo() {
        const entry = undoStack.pop();
        if (!entry) return null;
        redoStack.push(entry);
        return entry;
      },
      /** Moves the newest undone entry back. */
      redo() {
        const entry = redoStack.pop();
        if (!entry) return null;
        undoStack.push(entry);
        return entry;
      }
    };
  }

  /** Paints one cell and remembers its colour from before the stroke first touched it. */
  function recordCell(cells, grid, index, color) {
    if (grid[index] === color) return false;
    const change = cells.get(index);
    if (change) change.after = color;
    else cells.set(index, { before: grid[index], after: color });
    grid[index] = color;
    return true;
  }

  /** Returns a copy of the grid with one side ('before' or 'after') of an entry applied. */
  function applyStroke(grid, entry, side = 'after') {
    const next = grid.slice();
    entry.cells.forEach((change, index) => {
      next[index] = change[side];
    });
    return next;
  }

  /** Lists the cells on a straight line so a fast drag leaves no holes. */
  function lineCells(from, to) {
    const x0 = from % SIZE;
    const y0 = Math.floor(from / SIZE);
    const dx = (to % SIZE) - x0;
    const dy = Math.floor(to / SIZE) - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    return Array.from({ length: steps + 1 }, (_, i) =>
      Math.round(y0 + (dy * i) / steps) * SIZE + Math.round(x0 + (dx * i) / steps));
  }

  /** Flood fills the connected area of one colour, iteratively, and returns the changes. */
  function floodFill(grid, start, color) {
    const cells = new Map();
    const target = grid[start];
    if (target === color) return cells;
    const work = grid.slice();
    const queue = [start];
    while (queue.length) {
      const index = queue.pop();
      if (work[index] !== target) continue;
      work[index] = color;
      cells.set(index, { before: target, after: color });
      if (index % SIZE > 0) queue.push(index - 1);
      if (index % SIZE < SIZE - 1) queue.push(index + 1);
      if (index >= SIZE) queue.push(index - SIZE);
      if (index < SIZE * (SIZE - 1)) queue.push(index + SIZE);
    }
    return cells;
  }

  /** Converts the app state to plain JSON data. */
  function serializeState({ grid, undoStack, redoStack, actionLog }) {
    /** Flattens one entry's Map into rows. */
    const pack = (entry) => Array.from(entry.cells, ([index, change]) => [index, change.before, change.after]);
    return { version: 1, grid, undo: undoStack.map(pack), redo: redoStack.map(pack), log: actionLog };
  }

  /** Type guards for saved data. */
  const isColor = (value) => typeof value === 'string' && COLOR.test(value);
  const isIndex = (value) => Number.isInteger(value) && value >= 0 && value < SIZE * SIZE;
  const isListOf = (value, check) => Array.isArray(value) && value.every(check);
  const isChange = (item) => Array.isArray(item) && isIndex(item[0]) && isColor(item[1]) && isColor(item[2]);
  const isPaint = (item) => Array.isArray(item) && isIndex(item[0]) && isColor(item[1]);

  /** Rebuilds app state from saved data, or returns null if anything is malformed. */
  function deserializeState(data) {
    const valid = Boolean(data) && data.version === 1
      && isListOf(data.grid, isColor) && data.grid.length === SIZE * SIZE
      && isListOf(data.undo, (entry) => isListOf(entry, isChange) && entry.length > 0)
      && isListOf(data.redo, (entry) => isListOf(entry, isChange) && entry.length > 0)
      && isListOf(data.log, (entry) => isListOf(entry, isPaint) && entry.length > 0);
    if (!valid) return null;
    /** Rebuilds one entry's Map. */
    const unpack = (entry) => ({ cells: new Map(entry.map(([index, before, after]) => [index, { before, after }])) });
    return { grid: data.grid, undoStack: data.undo.map(unpack), redoStack: data.redo.map(unpack), actionLog: data.log };
  }

  const api = { SIZE, createHistory, recordCell, applyStroke, lineCells, floodFill, serializeState, deserializeState };
  root.PX = api;
  if (typeof module !== 'undefined') module.exports = api;
}(globalThis));
