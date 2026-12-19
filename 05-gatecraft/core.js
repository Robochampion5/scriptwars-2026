// GateCraft: pure circuit graph, double-buffered tick engine and JSON schema, no DOM access.
// Every signal lives on an output pin; input pins read it through at most one wire.
(function (root) {
  'use strict';

  const INPUTS = { AND: 2, OR: 2, NOT: 1, XOR: 2, NAND: 2, NOR: 2, TOGGLE: 0, LED: 1, CLOCK: 0 };
  const LOGIC = {
    AND: (a, b) => a & b,
    OR: (a, b) => a | b,
    NOT: (a) => a ^ 1,
    XOR: (a, b) => a ^ b,
    NAND: (a, b) => (a & b) ^ 1,
    NOR: (a, b) => (a | b) ^ 1,
    TOGGLE: (state) => state,
    CLOCK: (state) => state ^ 1,
    LED: (a) => a
  };
  const MAX_GATES = 2000;

  /** Returns the output of a gate type; sources (TOGGLE, CLOCK) use their own state. */
  function evaluateGate(type, inputs, state = 0) {
    return INPUTS[type] === 0 ? LOGIC[type](state) : LOGIC[type](...inputs);
  }

  /** Returns an empty circuit with both signal buffers. */
  function createCircuit() {
    return { gates: new Map(), pins: new Map(), wires: [], sources: new Map(), current: new Map(), next: new Map(), nextId: 1, tick: 0 };
  }

  /** Registers a gate and its pins under a given id. */
  function insertGate(circuit, id, type, x, y, state) {
    const inputPinIds = Array.from({ length: INPUTS[type] }, (_, i) => `${id}:in${i}`);
    const outputPinId = type === 'LED' ? null : `${id}:out`;
    const gate = { id, type, x, y, inputPinIds, outputPinId, state: state ? 1 : 0 };
    circuit.gates.set(id, gate);
    for (const pinId of inputPinIds) circuit.pins.set(pinId, { id: pinId, gateId: id, dir: 'in' });
    if (outputPinId) {
      circuit.pins.set(outputPinId, { id: outputPinId, gateId: id, dir: 'out' });
      circuit.current.set(outputPinId, gate.state);
    }
    return gate;
  }

  /** Adds a gate with the next free id; null for an unknown type. */
  function addGate(circuit, type, x = 0, y = 0, state = 0) {
    if (!Object.hasOwn(INPUTS, type)) return null;
    const gate = insertGate(circuit, circuit.nextId, type, x, y, state);
    circuit.nextId += 1;
    return gate;
  }

  /** True when a wire may run from the first pin to the second. */
  function canConnect(circuit, from, to) {
    return circuit.pins.get(from)?.dir === 'out' && circuit.pins.get(to)?.dir === 'in';
  }

  /** Connects an output to an input, replacing that input's old wire; null if not out to in. */
  function addWire(circuit, from, to) {
    if (!canConnect(circuit, from, to)) return null;
    if (circuit.sources.has(to)) circuit.wires = circuit.wires.filter((wire) => wire.to !== to);
    const wire = { id: circuit.nextId, from, to };
    circuit.nextId += 1;
    circuit.wires.push(wire);
    circuit.sources.set(to, from);
    return wire;
  }

  /** Removes one wire; false if there is no such wire. */
  function removeWire(circuit, wireId) {
    const index = circuit.wires.findIndex((wire) => wire.id === wireId);
    if (index < 0) return false;
    circuit.sources.delete(circuit.wires[index].to);
    circuit.wires.splice(index, 1);
    return true;
  }

  /** Removes a gate with every attached wire, pin and signal entry. */
  function removeGate(circuit, gateId) {
    const gate = circuit.gates.get(gateId);
    if (!gate) return false;
    const own = new Set([...gate.inputPinIds, gate.outputPinId]);
    circuit.wires = circuit.wires.filter((wire) => {
      const attached = own.has(wire.from) || own.has(wire.to);
      if (attached) circuit.sources.delete(wire.to);
      return !attached;
    });
    for (const pinId of own) {
      circuit.pins.delete(pinId);
      circuit.current.delete(pinId);
      circuit.next.delete(pinId);
    }
    circuit.gates.delete(gateId);
    return true;
  }

  /** Sets a gate's output immediately (used by toggle switches). */
  function setGateState(circuit, gateId, value) {
    const gate = circuit.gates.get(gateId);
    if (!gate?.outputPinId) return;
    gate.state = value ? 1 : 0;
    circuit.current.set(gate.outputPinId, gate.state);
  }

  /** The signal on a pin in the current tick. */
  function pinValue(circuit, pinId) {
    const source = circuit.pins.get(pinId)?.dir === 'in' ? circuit.sources.get(pinId) : pinId;
    return circuit.current.get(source) ?? 0;
  }

  /** One tick: every gate reads `current` and writes `next`, then the buffers swap. No recursion. */
  function stepSimulation(circuit) {
    const { gates, current, next } = circuit;
    for (const gate of gates.values()) {
      if (!gate.outputPinId) continue;
      const inputs = gate.inputPinIds.map((pinId) => pinValue(circuit, pinId));
      next.set(gate.outputPinId, evaluateGate(gate.type, inputs, gate.state));
    }
    circuit.current = next;
    circuit.next = current;
    for (const gate of gates.values()) {
      if (gate.outputPinId) gate.state = next.get(gate.outputPinId);
    }
    circuit.tick += 1;
    return circuit;
  }

  /** Back to tick 0 with every signal LOW; toggle switches keep their position. */
  function resetState(circuit) {
    circuit.tick = 0;
    for (const gate of circuit.gates.values()) {
      if (gate.type !== 'TOGGLE') setGateState(circuit, gate.id, 0);
    }
  }

  /** Returns the schema version 1 object; `state` is each gate's output signal. */
  function serializeCircuit(circuit) {
    return {
      version: 1,
      nextId: circuit.nextId,
      gates: [...circuit.gates.values()].map(({ id, type, x, y, state, outputPinId }) => (
        outputPinId ? { id, type, x, y, state } : { id, type, x, y }
      )),
      wires: circuit.wires.map(({ id, from, to }) => ({ id, from, to }))
    };
  }

  /** True for a positive integer id. */
  const isId = (id) => Number.isSafeInteger(id) && id > 0;
  /** True for an object with a valid id. */
  const isEntry = (entry) => entry !== null && typeof entry === 'object' && isId(entry.id);

  /** Builds a circuit from validated data; throws an Error with a readable message. */
  function buildCircuit(data) {
    if (data?.version !== 1) throw new Error('not a GateCraft version 1 file');
    if (!Array.isArray(data.gates) || !Array.isArray(data.wires)) throw new Error('gates and wires must be lists');
    if (data.gates.length > MAX_GATES) throw new Error(`more than ${MAX_GATES} gates`);
    const circuit = createCircuit();
    let maxId = 0;
    for (const gate of data.gates) {
      if (!isEntry(gate)) throw new Error('a gate has a missing or invalid id');
      if (!Object.hasOwn(INPUTS, gate.type)) throw new Error(`unknown gate type "${String(gate.type)}"`);
      if (!Number.isFinite(gate.x) || !Number.isFinite(gate.y)) throw new Error(`gate ${gate.id} has no position`);
      if (circuit.gates.has(gate.id)) throw new Error(`duplicate gate id ${gate.id}`);
      insertGate(circuit, gate.id, gate.type, gate.x, gate.y, gate.state === 1);
      maxId = Math.max(maxId, gate.id);
    }
    const wireIds = new Set();
    let dropped = 0;
    for (const wire of data.wires) {
      if (!isEntry(wire)) throw new Error('a wire has a missing or invalid id');
      if (wireIds.has(wire.id)) throw new Error(`duplicate wire id ${wire.id}`);
      wireIds.add(wire.id);
      maxId = Math.max(maxId, wire.id);
      if (!circuit.pins.has(wire.from) || !circuit.pins.has(wire.to)) {
        dropped += 1;
        continue;
      }
      if (!canConnect(circuit, wire.from, wire.to)) throw new Error(`wire ${wire.id} must run from an output to an input`);
      if (circuit.sources.has(wire.to)) throw new Error(`input ${wire.to} has two wires`);
      circuit.wires.push({ id: wire.id, from: wire.from, to: wire.to });
      circuit.sources.set(wire.to, wire.from);
    }
    circuit.nextId = maxId + 1;
    return { circuit, dropped };
  }

  /** Parses and validates a saved file without touching any live circuit; never throws. */
  function deserializeCircuit(input) {
    try {
      const data = typeof input === 'string' ? JSON.parse(input) : input;
      return { ok: true, ...buildCircuit(data) };
    } catch (error) {
      return { ok: false, error: error instanceof SyntaxError ? 'not valid JSON' : error.message };
    }
  }

  root.GC = { evaluateGate, createCircuit, addGate, addWire, removeWire, removeGate, setGateState, pinValue, stepSimulation, resetState, serializeCircuit, deserializeCircuit };
  if (typeof module !== 'undefined') module.exports = root.GC;
})(typeof window !== 'undefined' ? window : globalThis);
