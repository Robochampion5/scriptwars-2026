// GateCraft: SVG board rendering, wiring, dragging, simulation controls and persistence.
// All circuit rules live in core.js; this file only draws and forwards edits.
(function () {
  'use strict';

  const { createCircuit, addGate, addWire, removeWire, removeGate, setGateState, pinValue,
    stepSimulation, resetState, serializeCircuit, deserializeCircuit } = window.GC;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const GRID = 20;
  const GATE_W = 80;
  const GATE_H = 60;
  // One grid cell of margin keeps edge pins on the board.
  const MAX_X = 1200 - GATE_W - GRID;
  const MAX_Y = 720 - GATE_H - GRID;
  const STORAGE_KEY = 'gc_circuit';
  const MAX_FILE_BYTES = 1024 * 1024;
  const MAX_HISTORY = 50;
  const MAX_GATES = 2000;
  const NAMES = { TOGGLE: 'Toggle', LED: 'LED', CLOCK: 'Clock' };
  const SHAPES = {
    AND: 'M18 10H40A20 20 0 0 1 40 50H18Z',
    NAND: 'M18 10H34A20 20 0 0 1 34 50H18Z',
    OR: 'M16 10Q44 10 62 30Q44 50 16 50Q28 30 16 10Z',
    NOR: 'M16 10Q40 10 55 30Q40 50 16 50Q28 30 16 10Z',
    XOR: 'M20 10Q46 10 62 30Q46 50 20 50Q32 30 20 10Z',
    NOT: 'M20 12L53 30L20 48Z',
    TOGGLE: 'M10 12H62V47H10Z',
    CLOCK: 'M10 12H62V47H10Z'
  };
  const BUBBLES = { NAND: 58, NOR: 59, NOT: 57 };
  const PRESETS = {
    sr: {
      note: 'SR latch loaded. Top switch = R, bottom = S, top LED = Q.',
      gates: [['TOGGLE', 100, 180], ['TOGGLE', 100, 380], ['NOR', 360, 200], ['NOR', 360, 360, 1], ['LED', 620, 200], ['LED', 620, 360]],
      wires: [[0, 2, 0], [3, 2, 1], [2, 3, 0], [1, 3, 1], [2, 4, 0], [3, 5, 0]]
    },
    halfadder: {
      note: 'Half adder loaded. Switches = A and B, top LED = Sum, bottom = Carry.',
      gates: [['TOGGLE', 120, 200], ['TOGGLE', 120, 360], ['XOR', 380, 200], ['AND', 380, 360], ['LED', 620, 200], ['LED', 620, 360]],
      wires: [[0, 2, 0], [1, 2, 1], [0, 3, 0], [1, 3, 1], [2, 4, 0], [3, 5, 0]]
    }
  };

  /** Element by id. */
  const $ = (id) => document.getElementById(id);
  const board = $('gc-board');
  const wireLayer = $('gc-wires');
  const gateLayer = $('gc-gates');
  const rubber = $('gc-rubber');
  const speedInput = $('gc-speed');

  let circuit = createCircuit();
  let selectedId = null;
  let pendingPin = null;
  let drag = null;
  let timer = null;
  let saveTimer = null;
  const undoStack = [];
  const redoStack = [];
  const gateViews = new Map();
  const wireViews = new Map();

  /** Creates an SVG element with attributes, optionally appended to a parent. */
  function svg(tag, attrs, parent) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    if (parent) parent.append(element);
    return element;
  }

  /** Rounds to the grid and clamps inside the board. */
  const snap = (value, max) => Math.min(max, Math.max(GRID, Math.round(value / GRID) * GRID));
  /** Shows a status message. */
  const say = (message) => { $('gc-status').textContent = message; };

  /** Board position of a pin: inputs on the left edge, the output on the right. */
  function pinPoint(pinId) {
    const { gateId, dir } = circuit.pins.get(pinId);
    const gate = circuit.gates.get(gateId);
    if (dir === 'out') return { x: gate.x + GATE_W, y: gate.y + 30 };
    const offset = gate.inputPinIds.length === 1 ? 30 : 20 + 20 * gate.inputPinIds.indexOf(pinId);
    return { x: gate.x, y: gate.y + offset };
  }

  /** Curved path between two points; bends outward so feedback wires stay visible. */
  function wirePath(a, b) {
    const bend = Math.max(60, Math.abs(b.x - a.x) / 2);
    return `M${a.x} ${a.y}C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`;
  }

  /** Draws the body of one gate type into a group. */
  function drawSymbol(type, group) {
    if (type === 'LED') {
      svg('circle', { class: 'gc-bulb', cx: 42, cy: 30, r: 17 }, group);
      return svg('text', { class: 'gc-digit', x: 42, y: 36 }, group);
    }
    svg('path', { class: 'gc-body', d: SHAPES[type] }, group);
    if (type === 'XOR') svg('path', { class: 'gc-stub', d: 'M11 10Q23 30 11 50' }, group);
    if (BUBBLES[type]) svg('circle', { class: 'gc-body', cx: BUBBLES[type], cy: 30, r: 4 }, group);
    if (type === 'CLOCK') svg('path', { class: 'gc-stub', d: 'M18 38V22H30V38H42V22H54' }, group);
    if (type === 'TOGGLE') {
      const toggle = svg('g', { class: 'gc-switch' }, group);
      svg('rect', { class: 'gc-track', x: 18, y: 20, width: 36, height: 20, rx: 10 }, toggle);
      svg('circle', { class: 'gc-knob', cx: 28, cy: 30, r: 7 }, toggle);
    }
    return null;
  }

  /** Builds the DOM for one gate and remembers the parts that repaint each tick. */
  function drawGate(gate) {
    const name = NAMES[gate.type] ?? gate.type;
    const group = svg('g', { class: 'gc-gate', 'data-id': gate.id, 'data-type': gate.type, tabindex: 0, role: 'group', 'aria-label': `${name} ${gate.id}` }, gateLayer);
    svg('rect', { class: 'gc-frame', width: GATE_W, height: GATE_H, rx: 4 }, group);
    for (const pinId of gate.inputPinIds) {
      const y = pinPoint(pinId).y - gate.y;
      svg('path', { class: 'gc-stub', d: `M0 ${y}H24` }, group);
    }
    if (gate.outputPinId) svg('path', { class: 'gc-stub', d: 'M62 30H80' }, group);
    const digit = drawSymbol(gate.type, group);
    svg('text', { class: 'gc-label', x: 40, y: 58 }, group).textContent = name;
    const pinIds = [...gate.inputPinIds, gate.outputPinId].filter(Boolean);
    const pins = pinIds.map((pinId) => {
      const point = pinPoint(pinId);
      const dir = circuit.pins.get(pinId).dir;
      return svg('circle', { class: 'gc-pin', 'data-pin-id': pinId, 'data-dir': dir, cx: point.x - gate.x, cy: point.y - gate.y, r: 7, tabindex: 0, role: 'button', 'aria-label': `${name} ${gate.id} ${dir}put pin` }, group);
    });
    gateViews.set(gate.id, { group, pins, digit });
  }

  /** Builds the DOM for one wire: a visible line plus a wide invisible hit path. */
  function drawWire(wire) {
    const group = svg('g', { class: 'gc-wire', 'data-id': wire.id, tabindex: 0, role: 'button', 'aria-label': `Remove wire ${wire.id}` }, wireLayer);
    svg('path', { class: 'gc-wire-line' }, group);
    svg('path', { class: 'gc-wire-hit' }, group);
    wireViews.set(wire.id, group);
  }

  /** Moves gates and wires to their current coordinates. */
  function layout() {
    for (const gate of circuit.gates.values()) {
      gateViews.get(gate.id).group.setAttribute('transform', `translate(${gate.x} ${gate.y})`);
    }
    for (const wire of circuit.wires) {
      const d = wirePath(pinPoint(wire.from), pinPoint(wire.to));
      for (const path of wireViews.get(wire.id).children) path.setAttribute('d', d);
    }
  }

  /** Repaints HIGH/LOW on every gate, pin and wire. */
  function paint() {
    for (const gate of circuit.gates.values()) {
      const view = gateViews.get(gate.id);
      const value = gate.type === 'LED' ? pinValue(circuit, gate.inputPinIds[0]) : gate.state;
      view.group.setAttribute('data-value', value);
      for (const pin of view.pins) pin.setAttribute('data-value', pinValue(circuit, pin.dataset.pinId));
      if (view.digit) view.digit.textContent = value;
    }
    for (const wire of circuit.wires) wireViews.get(wire.id).setAttribute('data-value', pinValue(circuit, wire.from));
    $('gc-tick').textContent = circuit.tick;
  }

  /** Marks the selected gate and enables the buttons that need one. */
  function select(gateId) {
    selectedId = circuit.gates.has(gateId) ? gateId : null;
    for (const [id, view] of gateViews) view.group.classList.toggle('gc-selected', id === selectedId);
    $('gc-delete').disabled = selectedId === null;
    $('gc-undo').disabled = undoStack.length === 0;
    $('gc-redo').disabled = redoStack.length === 0;
  }

  /** Cancels a half-made wire and hides the rubber band. */
  function cancelWire() {
    pendingPin = null;
    rubber.setAttribute('display', 'none');
    board.querySelector('.gc-pending')?.classList.remove('gc-pending');
  }

  /** Rebuilds the board after a structural change, keeping keyboard focus where possible. */
  function render() {
    const focused = document.activeElement;
    const focusKey = focused?.dataset?.pinId ? `[data-pin-id="${focused.dataset.pinId}"]`
      : board.contains(focused) && focused.dataset.id ? `.${focused.classList[0]}[data-id="${focused.dataset.id}"]` : null;
    cancelWire();
    drag = null;
    gateViews.clear();
    wireViews.clear();
    gateLayer.replaceChildren();
    wireLayer.replaceChildren();
    for (const gate of circuit.gates.values()) drawGate(gate);
    for (const wire of circuit.wires) drawWire(wire);
    $('gc-hint').setAttribute('display', circuit.gates.size ? 'none' : 'inline');
    layout();
    paint();
    select(selectedId);
    if (focusKey) board.querySelector(focusKey)?.focus();
  }

  /** Writes the circuit to localStorage now. */
  function save() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeCircuit(circuit)));
    } catch {
      say('Autosave unavailable in this browser; use Export JSON.');
    }
  }

  /** Debounced autosave. */
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  }

  /** The circuit as a JSON string. */
  const snapshot = () => JSON.stringify(serializeCircuit(circuit));

  /** Stores an undo point; any new edit clears the redo stack. */
  function remember(state = snapshot()) {
    undoStack.push(state);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
  }

  /** Makes a loaded circuit live, keeping every gate on the board and on the grid. */
  function adopt(next) {
    for (const gate of next.gates.values()) {
      gate.x = snap(gate.x, MAX_X);
      gate.y = snap(gate.y, MAX_Y);
    }
    circuit = next;
    selectedId = null;
    render();
  }

  /** Moves one history entry from one stack to the other and shows it. */
  function travel(from, to, message) {
    if (!from.length) return;
    to.push(snapshot());
    const { tick } = circuit;
    const { circuit: restored } = deserializeCircuit(from.pop());
    restored.tick = tick;
    adopt(restored);
    scheduleSave();
    say(message);
  }

  /** Steps back one edit. */
  const undo = () => travel(undoStack, redoStack, 'Undone.');
  /** Re-applies an undone edit. */
  const redo = () => travel(redoStack, undoStack, 'Redone.');

  /** First grid slot that no gate overlaps. */
  function freeSlot() {
    const gates = [...circuit.gates.values()];
    for (let y = 40; y <= MAX_Y; y += 80) {
      for (let x = 40; x <= MAX_X; x += 120) {
        if (!gates.some((g) => Math.abs(g.x - x) < GATE_W && Math.abs(g.y - y) < GATE_H)) return { x, y };
      }
    }
    return { x: 40, y: 40 };
  }

  /** Adds a component from the palette and selects it. */
  function place(type) {
    if (circuit.gates.size >= MAX_GATES) return say(`The board is full (${MAX_GATES} gates).`);
    remember();
    const { x, y } = freeSlot();
    selectedId = addGate(circuit, type, x, y).id;
    render();
    scheduleSave();
    return say(`Added ${NAMES[type] ?? type}.`);
  }

  /** Deletes the selected gate and every wire attached to it. */
  function deleteSelected() {
    if (selectedId === null) return;
    remember();
    const before = circuit.wires.length;
    removeGate(circuit, selectedId);
    selectedId = null;
    render();
    scheduleSave();
    say(`Gate deleted with ${before - circuit.wires.length} wire(s).`);
  }

  /** Deletes one wire. */
  function deleteWire(wireId) {
    remember();
    removeWire(circuit, wireId);
    render();
    scheduleSave();
    say('Wire removed.');
  }

  /** First click picks an output, second click picks an input. */
  function usePin(pin) {
    const { pinId, dir } = pin.dataset;
    if (!pendingPin) {
      if (dir !== 'out') return say('Start from an output pin (right side of a gate).');
      pendingPin = pinId;
      pin.classList.add('gc-pending');
      const start = pinPoint(pinId);
      rubber.setAttribute('d', wirePath(start, { x: start.x + 30, y: start.y + 10 }));
      rubber.setAttribute('display', 'inline');
      return say('Now click an input pin. Esc cancels.');
    }
    const from = pendingPin;
    cancelWire();
    if (dir !== 'in') return say('A wire must end on an input pin.');
    remember();
    addWire(circuit, from, pinId);
    render();
    scheduleSave();
    return say('Wired.');
  }

  /** Flips a toggle switch; the signal shows on its wire at once. */
  function flip(gateId) {
    remember();
    setGateState(circuit, gateId, circuit.gates.get(gateId).state ^ 1);
    paint();
    select(selectedId);
    scheduleSave();
  }

  /** Advances one tick and repaints. */
  function step() {
    stepSimulation(circuit);
    paint();
  }

  /** Stops the clock. */
  function stop() {
    clearInterval(timer);
    timer = null;
    $('gc-play').setAttribute('aria-pressed', 'false');
    $('gc-pause').setAttribute('aria-pressed', 'true');
  }

  /** Starts (or restarts, after a speed change) the clock. */
  function play() {
    clearInterval(timer);
    timer = setInterval(step, 1000 / Number(speedInput.value));
    $('gc-play').setAttribute('aria-pressed', 'true');
    $('gc-pause').setAttribute('aria-pressed', 'false');
  }

  /** Replaces the board with a built-in demo circuit and starts the clock. */
  function loadPreset(key) {
    const { gates, wires, note } = PRESETS[key];
    remember();
    const demo = createCircuit();
    const added = gates.map(([type, x, y, state]) => addGate(demo, type, x, y, state));
    for (const [from, to, input] of wires) addWire(demo, added[from].outputPinId, added[to].inputPinIds[input]);
    adopt(demo);
    play();
    scheduleSave();
    say(note);
  }

  /** Downloads the circuit as a JSON file. */
  function exportFile() {
    const blob = new Blob([JSON.stringify(serializeCircuit(circuit), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'gatecraft-circuit.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Exported ${circuit.gates.size} gates and ${circuit.wires.length} wires.`);
  }

  /** Loads a file; a bad one shows why and leaves the board as it was. */
  async function importFile(file) {
    if (!file) return;
    let result = { ok: false, error: 'the file is larger than 1 MB' };
    if (file.size <= MAX_FILE_BYTES) {
      try {
        result = deserializeCircuit(await file.text());
      } catch {
        result = { ok: false, error: 'the file could not be read' };
      }
    }
    if (!result.ok) {
      say(`Import failed: ${result.error}. The board is unchanged.`);
      return;
    }
    remember();
    adopt(result.circuit);
    scheduleSave();
    const dropped = result.dropped ? ` Dropped ${result.dropped} dangling wire(s).` : '';
    say(`Imported ${circuit.gates.size} gates and ${circuit.wires.length} wires.${dropped}`);
  }

  /** Pointer position in board coordinates; the board is drawn scaled down on narrow windows. */
  const pointer = (event) => {
    const box = board.getBoundingClientRect();
    const scale = board.viewBox.baseVal.width / box.width;
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale };
  };

  /** Starts a drag on a gate body (pins and switches keep their own click). */
  function onPointerDown(event) {
    if (event.button !== 0 || event.target.closest('.gc-pin, .gc-switch')) return;
    const group = event.target.closest('.gc-gate');
    if (!group) {
      // Deselect here: pointer capture retargets the click that follows a drag to the board.
      if (!event.target.closest('.gc-wire')) {
        cancelWire();
        select(null);
      }
      return;
    }
    event.preventDefault();
    const gate = circuit.gates.get(Number(group.dataset.id));
    group.focus();
    select(gate.id);
    const at = pointer(event);
    drag = { gate, dx: at.x - gate.x, dy: at.y - gate.y, before: snapshot(), moved: false };
    board.setPointerCapture(event.pointerId);
  }

  /** Drags the captured gate, or stretches the rubber band while wiring. */
  function onPointerMove(event) {
    const at = pointer(event);
    if (pendingPin) rubber.setAttribute('d', wirePath(pinPoint(pendingPin), at));
    if (!drag) return;
    const x = snap(at.x - drag.dx, MAX_X);
    const y = snap(at.y - drag.dy, MAX_Y);
    if (x === drag.gate.x && y === drag.gate.y) return;
    Object.assign(drag.gate, { x, y });
    drag.moved = true;
    layout();
  }

  /** Ends a drag; only a real move becomes an undo step. */
  function endDrag() {
    if (drag?.moved) {
      remember(drag.before);
      select(drag.gate.id);
      scheduleSave();
    }
    drag = null;
  }

  /** Routes a click or Enter to the pin, switch or wire it landed on. */
  function activate(target) {
    const pin = target.closest('.gc-pin');
    const wire = target.closest('.gc-wire');
    if (pin) usePin(pin);
    else if (wire) deleteWire(Number(wire.dataset.id));
    else if (target.closest('.gc-switch')) flip(Number(target.closest('.gc-gate').dataset.id));
  }

  /** Moves the selected gate one grid cell. */
  function nudge(dx, dy) {
    const gate = circuit.gates.get(selectedId);
    const x = snap(gate.x + dx, MAX_X);
    const y = snap(gate.y + dy, MAX_Y);
    if (x === gate.x && y === gate.y) return;
    remember();
    Object.assign(gate, { x, y });
    layout();
    select(gate.id);
    scheduleSave();
  }

  const ARROWS = { ArrowLeft: [-GRID, 0], ArrowRight: [GRID, 0], ArrowUp: [0, -GRID], ArrowDown: [0, GRID] };

  /** Keyboard: Esc, Delete, undo/redo, and operating focused board items. */
  function onKeyDown(event) {
    const { key, target } = event;
    const onBoard = board.contains(target);
    const command = (event.ctrlKey || event.metaKey) && key.toLowerCase();
    if (key === 'Escape') cancelWire();
    else if (command === 'z' || command === 'y') {
      event.preventDefault();
      if (command === 'y' || event.shiftKey) redo();
      else undo();
    } else if (onBoard && (key === 'Delete' || key === 'Backspace')) {
      // Only from the board: a focused slider, file input or button must never lose a gate.
      event.preventDefault();
      if (target.classList.contains('gc-wire')) deleteWire(Number(target.dataset.id));
      else deleteSelected();
    } else if (onBoard && ARROWS[key] && selectedId !== null) {
      event.preventDefault();
      nudge(...ARROWS[key]);
    } else if (onBoard && (key === 'Enter' || key === ' ')) {
      event.preventDefault();
      if (target.matches('.gc-gate[data-type="TOGGLE"]')) flip(Number(target.dataset.id));
      else activate(target);
    }
  }

  /** Puts a small symbol on each palette button. */
  function decoratePalette() {
    for (const button of document.querySelectorAll('.gc-palette button')) {
      const icon = svg('svg', { viewBox: '6 6 64 48', width: 32, height: 24, 'aria-hidden': 'true' });
      drawSymbol(button.dataset.type, icon);
      // The icon is not a live switch.
      icon.querySelector('.gc-switch')?.removeAttribute('class');
      button.prepend(icon);
      button.addEventListener('click', () => place(button.dataset.type));
    }
  }

  /** Restores the autosaved board; a corrupt save is ignored. */
  function restore() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      say('Autosave unavailable in this browser.');
    }
    const result = saved ? deserializeCircuit(saved) : null;
    if (result?.ok) return adopt(result.circuit);
    if (result) say(`Saved board could not be loaded: ${result.error}.`);
    return render();
  }

  board.addEventListener('pointerdown', onPointerDown);
  board.addEventListener('pointermove', onPointerMove);
  board.addEventListener('pointerup', endDrag);
  board.addEventListener('pointercancel', endDrag);
  board.addEventListener('click', (event) => activate(event.target));
  board.addEventListener('focusin', (event) => {
    const group = event.target.closest('.gc-gate');
    if (group) select(Number(group.dataset.id));
  });
  document.addEventListener('keydown', onKeyDown);

  const scroller = $('gc-scroll');
  scroller.addEventListener('dragover', (event) => event.preventDefault());
  scroller.addEventListener('drop', (event) => {
    event.preventDefault();
    importFile(event.dataTransfer.files[0]);
  });
  $('gc-import').addEventListener('change', async (event) => {
    await importFile(event.target.files[0]);
    event.target.value = '';
  });

  $('gc-play').addEventListener('click', () => {
    play();
    say('Running.');
  });
  $('gc-pause').addEventListener('click', () => {
    stop();
    say('Paused.');
  });
  $('gc-step').addEventListener('click', () => {
    stop();
    step();
    say(`Stepped to tick ${circuit.tick}.`);
  });
  $('gc-reset').addEventListener('click', () => {
    resetState(circuit);
    paint();
    scheduleSave();
    say('Signals reset.');
  });
  speedInput.addEventListener('input', () => {
    $('gc-speed-value').textContent = `${speedInput.value}/s`;
    if (timer !== null) play();
  });
  $('gc-undo').addEventListener('click', undo);
  $('gc-redo').addEventListener('click', redo);
  $('gc-delete').addEventListener('click', deleteSelected);
  $('gc-clear').addEventListener('click', () => {
    remember();
    adopt(createCircuit());
    scheduleSave();
    say('Board cleared. Undo brings it back.');
  });
  $('gc-preset-sr').addEventListener('click', () => loadPreset('sr'));
  $('gc-preset-halfadder').addEventListener('click', () => loadPreset('halfadder'));
  $('gc-export').addEventListener('click', exportFile);
  // Flush only a pending edit, so a save that failed to load is never overwritten.
  window.addEventListener('pagehide', () => {
    if (saveTimer !== null) save();
  });

  decoratePalette();
  restore();
  play();
  if (!$('gc-status').textContent) say('Running.');
})();
