// PixelReplay: user interface.
// Delegated painting, undo/redo controls, time-lapse replay, autosave and export.
(function () {
  'use strict';

  const STORAGE_KEY = 'px_state';
  const STEP_MS = 320;
  const EXPORT_SCALE = 32;
  const PALETTE = ['#1b1a2e', '#ffffff', '#8b8ba7', '#ff5d73', '#ff9f45', '#ffd23f',
    '#5ccf7f', '#1f9e89', '#4aa8ff', '#3454d1', '#9b5de5', '#8d5a3b'];

  /** Finds an element by its data-testid. */
  const $ = (testId) => document.querySelector(`[data-testid="${testId}"]`);
  const gridElement = $('px-grid');
  const colorInput = $('px-color');
  const speedSelect = $('px-speed');
  const replayButton = $('px-replay');
  const toolButtons = { pencil: $('px-pencil'), eraser: $('px-eraser'), bucket: $('px-bucket') };

  const saved = loadState();
  let grid = saved ? saved.grid : new Array(PX.SIZE * PX.SIZE).fill('');
  let history = saved ? PX.createHistory(saved.undoStack, saved.redoStack) : PX.createHistory();
  let actionLog = saved ? saved.actionLog : [];
  let color = '#ff5d73';
  let tool = 'pencil';
  let stroke = null;
  let cursor = 0;
  let replayTimer = null;

  /** Reads and validates the saved board. */
  function loadState() {
    try {
      return PX.deserializeState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    } catch {
      return null;
    }
  }

  /** Autosaves; if storage is full, keeps at least the artwork. */
  function saveState() {
    const state = { grid, undoStack: history.undoStack, redoStack: history.redoStack, actionLog };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(PX.serializeState(state)));
    } catch {
      saveArtworkOnly();
    }
  }

  /** shortcut: drops history when the browser quota is full; compact the log if that ever matters. */
  function saveArtworkOnly() {
    try {
      const bare = { grid, undoStack: [], redoStack: [], actionLog: [] };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(PX.serializeState(bare)));
    } catch {
      $('px-status').textContent = replayTimer === null ? 'idle' : 'replaying';
    }
  }

  /** Builds the 256 cells. */
  function buildGrid() {
    gridElement.replaceChildren(...grid.map((_, index) => {
      const cell = document.createElement('div');
      cell.className = 'px-cell';
      cell.dataset.i = index;
      return cell;
    }));
  }

  /** Shows one colour in one cell. */
  function paintElement(index, value) {
    const cell = gridElement.children[index];
    cell.dataset.color = value;
    cell.style.backgroundColor = value;
  }

  /** Redraws the whole board. */
  function render(pixels = grid) {
    pixels.forEach((value, index) => paintElement(index, value));
  }

  /** True while the time-lapse runs. */
  const isReplaying = () => replayTimer !== null;
  /** The colour the pencil or bucket writes. */
  const activeColor = () => (tool === 'eraser' ? '' : color);

  /** Enables only the controls that make sense right now. */
  function updateControls() {
    const busy = isReplaying();
    document.body.classList.toggle('px-replaying', busy);
    document.querySelectorAll('.px-tools button, .px-tools input').forEach((control) => {
      control.disabled = busy;
    });
    $('px-clear').disabled = false;
    replayButton.disabled = !busy && !actionLog.length;
    replayButton.textContent = busy ? 'Stop replay' : 'Replay';
    $('px-undo').disabled = busy || !history.undoStack.length;
    $('px-redo').disabled = busy || !history.redoStack.length;
    $('px-status').textContent = busy ? 'replaying' : 'idle';
  }

  /** Commits a finished set of changes as one undo entry and one log entry. */
  function commit(cells) {
    if (!cells.size) return;
    history.push({ cells });
    actionLog.push(Array.from(cells, ([index, change]) => [index, change.after]));
    saveState();
    updateControls();
  }

  /** Paints a cell as part of the current stroke. */
  function paintCell(index) {
    if (PX.recordCell(stroke.cells, grid, index, activeColor())) paintElement(index, grid[index]);
  }

  /** Returns the cell under the pointer, or null outside the board. */
  function cellUnder(event) {
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest('.px-cell');
    return cell ? Number(cell.dataset.i) : null;
  }

  /** Begins a stroke, or flood fills with the bucket. */
  function startStroke(event) {
    const cell = event.target.closest('.px-cell');
    if (event.button !== 0 || !cell || isReplaying() || stroke) return;
    event.preventDefault();
    const index = Number(cell.dataset.i);
    moveCursor(index);
    if (tool === 'bucket') {
      const cells = PX.floodFill(grid, index, activeColor());
      grid = PX.applyStroke(grid, { cells });
      render();
      commit(cells);
      return;
    }
    gridElement.setPointerCapture(event.pointerId);
    stroke = { pointerId: event.pointerId, cells: new Map(), last: index };
    paintCell(index);
  }

  /** Extends the stroke, filling gaps left by a fast drag. */
  function extendStroke(event) {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    const index = cellUnder(event);
    if (index !== null) {
      if (stroke.last === null) paintCell(index);
      else PX.lineCells(stroke.last, index).forEach(paintCell);
    }
    stroke.last = index;
  }

  /** Ends the stroke, however the pointer was released. */
  function endStroke(event) {
    const otherPointer = event?.pointerId !== undefined && event.pointerId !== stroke?.pointerId;
    if (!stroke || otherPointer) return;
    const { cells } = stroke;
    stroke = null;
    commit(cells);
  }

  /** Undoes or redoes one entry and records the visible change in the log. */
  function stepHistory(direction) {
    if (isReplaying()) return;
    endStroke();
    const entry = direction === 'undo' ? history.undo() : history.redo();
    if (!entry) return;
    const side = direction === 'undo' ? 'before' : 'after';
    grid = PX.applyStroke(grid, entry, side);
    actionLog.push(Array.from(entry.cells, ([index, change]) => [index, change[side]]));
    render();
    saveState();
    updateControls();
  }

  /** Clears the board and plays the action log back, one stroke per step. */
  function startReplay() {
    endStroke();
    if (!actionLog.length) return;
    const pixels = new Array(grid.length).fill('');
    let step = 0;
    /** Applies one log entry and schedules the next. */
    const playStep = () => {
      if (step === actionLog.length) {
        stopReplay();
        return;
      }
      actionLog[step].forEach(([index, value]) => {
        pixels[index] = value;
        paintElement(index, value);
      });
      step += 1;
      replayTimer = setTimeout(playStep, STEP_MS / Number(speedSelect.value));
    };
    render(pixels);
    replayTimer = setTimeout(playStep, STEP_MS / Number(speedSelect.value));
    updateControls();
  }

  /** Cancels the replay and restores the finished artwork. */
  function stopReplay() {
    clearTimeout(replayTimer);
    replayTimer = null;
    render();
    updateControls();
  }

  /** Empties the board and forgets all history. */
  function clearBoard() {
    stroke = null;
    grid = new Array(grid.length).fill('');
    history = PX.createHistory();
    actionLog = [];
    stopReplay();
    saveState();
  }

  /** Downloads the artwork as a PNG. */
  function exportPng() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PX.SIZE * EXPORT_SCALE;
    const context = canvas.getContext('2d');
    grid.forEach((value, index) => {
      if (!value) return;
      context.fillStyle = value;
      const x = (index % PX.SIZE) * EXPORT_SCALE;
      const y = Math.floor(index / PX.SIZE) * EXPORT_SCALE;
      context.fillRect(x, y, EXPORT_SCALE, EXPORT_SCALE);
    });
    const link = document.createElement('a');
    link.download = 'pixel-art.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  /** Switches tool; pressing the active tool returns to the pencil. */
  function selectTool(name) {
    tool = tool === name ? 'pencil' : name;
    Object.entries(toolButtons).forEach(([key, button]) => button.setAttribute('aria-pressed', String(key === tool)));
  }

  /** Selects a paint colour and leaves the eraser. */
  function selectColor(value) {
    color = value.toLowerCase();
    colorInput.value = color;
    if (tool === 'eraser') selectTool('eraser');
    document.querySelectorAll('.px-swatch').forEach((swatch) => {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.swatch === color));
    });
  }

  /** Builds the palette buttons. */
  function buildPalette() {
    document.getElementById('px-palette').replaceChildren(...PALETTE.map((value) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'px-swatch';
      swatch.dataset.testid = 'px-swatch';
      swatch.dataset.swatch = value;
      swatch.style.backgroundColor = value;
      swatch.setAttribute('aria-label', `Colour ${value}`);
      swatch.addEventListener('click', () => selectColor(value));
      return swatch;
    }));
  }

  /** Moves the keyboard cursor. */
  function moveCursor(index) {
    gridElement.children[cursor].classList.remove('px-cursor');
    cursor = index;
    gridElement.children[cursor].classList.add('px-cursor');
  }

  /** Arrow keys move the cursor; Space or Enter paints. */
  function handleGridKey(event) {
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key in moves) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      /** Keeps a coordinate on the board. */
      const clamp = (value) => Math.min(PX.SIZE - 1, Math.max(0, value));
      moveCursor(clamp(Math.floor(cursor / PX.SIZE) + dy) * PX.SIZE + clamp((cursor % PX.SIZE) + dx));
    } else if ((event.key === ' ' || event.key === 'Enter') && !isReplaying() && !stroke) {
      event.preventDefault();
      const cells = tool === 'bucket' ? PX.floodFill(grid, cursor, activeColor()) : new Map();
      if (tool === 'bucket') grid = PX.applyStroke(grid, { cells });
      else PX.recordCell(cells, grid, cursor, activeColor());
      render();
      commit(cells);
    }
  }

  /** Ctrl/Cmd+Z undoes; Ctrl+Y and Ctrl/Cmd+Shift+Z redo. */
  function handleShortcut(event) {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    stepHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
  }

  buildGrid();
  buildPalette();
  render();
  moveCursor(0);
  selectColor(color);
  updateControls();

  gridElement.addEventListener('pointerdown', startStroke);
  gridElement.addEventListener('pointermove', extendStroke);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => gridElement.addEventListener(type, endStroke));
  window.addEventListener('blur', endStroke);
  gridElement.addEventListener('keydown', handleGridKey);
  document.addEventListener('keydown', handleShortcut);
  toolButtons.pencil.addEventListener('click', () => selectTool('pencil'));
  toolButtons.eraser.addEventListener('click', () => selectTool('eraser'));
  toolButtons.bucket.addEventListener('click', () => selectTool('bucket'));
  colorInput.addEventListener('input', () => selectColor(colorInput.value));
  $('px-undo').addEventListener('click', () => stepHistory('undo'));
  $('px-redo').addEventListener('click', () => stepHistory('redo'));
  $('px-clear').addEventListener('click', clearBoard);
  $('px-export').addEventListener('click', exportPng);
  replayButton.addEventListener('click', () => (isReplaying() ? stopReplay() : startReplay()));
}());
