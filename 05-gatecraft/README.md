# GateCraft (Task 05, 400 pts)

A digital logic simulator: place gates on a fixed grid, wire them, and watch HIGH and LOW signals move one tick at a time.
Plain HTML, CSS and JavaScript with a double-buffered tick loop, so feedback circuits run without recursion.

Live: https://scriptwars-2026.vercel.app/05-gatecraft/

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup: toolbars, palette, SVG board, status line |
| `style.css` | Dark workbench layout and HIGH/LOW styling |
| `core.js` | Pure logic: circuit graph, `stepSimulation`, JSON save format and validation |
| `script.js` | UI: drawing, dragging, wiring, clock, undo, autosave, import and export |
| `README.md` | This file |
| `screenshots/` | Screenshots used below |

## Run

Open `index.html` in a browser, or serve this folder with any static server.

## Features

One line per official user story, in the brief's order.

- [x] 1. Fixed-grid workspace in pure SVG: a 1200×720 board with a 20-unit grid; gates snap to it and stay on the board. In narrow windows the whole board scales down (to no less than 70%) instead of scrolling sideways.
- [x] 2. Place (palette), drag (Pointer Events with pointer capture) and delete (button, or Delete/Backspace while a gate has focus) AND, OR, NOT, XOR, Toggle Input and LED Output, plus NAND, NOR and Clock Pulse.
- [x] 3. Click an output pin, then an input pin, to draw a wire (dashed preview, Esc cancels). Click a wire to delete it. An input takes one wire, so a new one replaces the old.
- [x] 4. HIGH is amber, glowing and thick with filled pins and a `1` on LEDs; LOW is thin grey with hollow pins and a `0`.
- [x] 5. Double-buffered tick loop with Play, Pause, Step and a speed slider (1 to 20 ticks per second), plus a tick counter and Reset signals.
- [x] 6. SR latch and self-fed NOT oscillator (wire a NOT gate's output to its own input) simulate without stack overflow or freezing.
- [x] 7. Deleting a gate removes every attached wire from state and screen.
- [x] 8. One-click presets: Load SR-Latch and Load Half Adder.
- [x] 9. Export to a JSON file, import by file picker or drag and drop, and autosave to `localStorage` (key `gc_circuit`).
- [x] 10. Optional: Clock Pulse and Undo/Redo (buttons, Ctrl/Cmd+Z, Ctrl/Cmd+Y). The timing diagram is not built.
- [x] 11. No console errors or warnings across wiring, deletion, import and export.
- [x] 12. Tick loop and JSON schema documented here, with screenshots and the live site above.

Keyboard: Tab to a gate or pin; Enter or Space wires pins, flips a toggle or removes a focused wire; arrow keys move the selected gate; Delete or Backspace removes it. Both keys do nothing while a button, slider or file input has focus.

## Tick loop

The circuit (`createCircuit`, `core.js` line 26) keeps two signal maps, `current` and `next`, keyed by output pin id (`"3:out"`). Input pins hold no value of their own: `pinValue` (line 105) follows `sources` (input pin id to output pin id) into `current`.

`stepSimulation` (line 111) does one tick:

1. For every gate with an output, read its inputs from `current` only (line 115).
2. Write its new output into `next` (line 116). Nothing already computed in this tick is visible to other gates.
3. Swap the two maps (lines 118 and 119) and copy each new output into `gate.state`.
4. Add 1 to `tick` (line 123).

One gate delay is one tick. A feedback wire is just another read of last tick's value, so no gate ever calls another and nothing recurses. A toggle outputs its switch position and a Clock Pulse inverts itself each tick.

The UI runs the clock with `setInterval` (`script.js` line 345) inside `play` (line 343). `play` and `stop` (line 335) clear the old timer first.

## JSON schema

```json
{
  "version": 1,
  "nextId": 4,
  "gates": [
    { "id": 1, "type": "TOGGLE", "x": 100, "y": 60, "state": 1 },
    { "id": 2, "type": "LED", "x": 240, "y": 60 }
  ],
  "wires": [{ "id": 3, "from": "1:out", "to": "2:in0" }]
}
```

Pin ids are `"<gate id>:out"` and `"<gate id>:in0"` or `":in1"`. Gates and wires share one id counter.

`type` is one of `AND OR NOT XOR NAND NOR TOGGLE LED CLOCK`. `state` is the gate's output signal (a toggle's switch position), saved so that a latch reloads holding the same value. LEDs have no output, so no `state`.

`deserializeCircuit` (`core.js` line 188) builds a separate circuit and never touches the live one. A file is rejected with a readable message if it is not JSON, has the wrong version, an unknown type, a bad or duplicate id, a wire that does not run from an output to an input, two wires into one input, a gate with no position, or more than 2000 gates. The UI also refuses files over 1 MB (`importFile`, `script.js` line 376). Wires that point at a missing gate or pin are dropped and counted in the status line.

## Screenshots

![Half adder preset](screenshots/1-half-adder.png)
![SR latch preset](screenshots/2-sr-latch.png)
![Wiring](screenshots/3-wiring.png)
![Gate palette](screenshots/4-gates.png)

## Q1. Walk through two ticks of an SR latch. What breaks without the second buffer?

*Open your stepSimulation function and walk me through two ticks of an SR-Latch using your actual variables. What would break in your code if you updated the wire values directly instead of using a second buffer?*

In the SR preset, gate 1 is the R toggle, gate 2 the S toggle, gate 3 the NOR producing Q and gate 4 the NOR producing Q̄. It starts with `current` = {`"1:out"`: 0 (R), `"2:out"`: 0 (S), `"3:out"`: 0 (Q), `"4:out"`: 1 (Q̄)}. Turning S on writes `current["2:out"] = 1` at once (`setGateState`, line 97).

| | Gate 3 reads R, Q̄ from `current` | `next["3:out"]` | Gate 4 reads Q, S from `current` | `next["4:out"]` |
|---|---|---|---|---|
| Tick 1 | 0, 1 | 0 | 0, 1 | 0 |
| Tick 2 | 0, 0 | 1 | 0, 1 | 0 |

After each tick `current` and `next` swap. Tick 1 gives (Q, Q̄) = (0, 0) and tick 2 gives (1, 0). Turning S off again leaves it at (1, 0): the latch remembers.

If `stepSimulation` wrote into `current` directly, gate 4 would read the Q that gate 3 had just written in the same tick, so results would depend on the order gates sit in the `gates` map. The clearest case: hold S = R = 1, so both outputs are 0, then release both. The buffered engine alternates (1, 1), (0, 0), (1, 1), because the two gates are symmetric. Updating in place settles on (1, 0) only because gate 3 was placed first. Delete and re-add the gates in the other order and the same circuit would settle the other way.

## Q2. What is cleaned up when a gate is deleted, and how do imported ids not clash?

*When I delete a gate that has 3 wires attached, show me everything you clean up in your state and on the screen. Also, after I import a saved JSON file and place a new gate, how do you stop its ID from clashing with the imported ones?*

`removeGate` (`core.js` line 78) collects the gate's own pin ids into `own` (line 81), then:

- filters every wire that starts or ends on one of them out of `wires` (line 82), deleting each one's `sources` entry (line 84);
- deletes those pin ids from `pins`, `current` and `next` (line 88 onwards);
- deletes the gate from `gates` (line 92).

On screen, `deleteSelected` (`script.js` line 277) calls `render` (line 283; defined at line 180). It cancels any half-drawn wire, clears the `gateViews` and `wireViews` lookups, empties both SVG layers and redraws from state, so the gate, its pins and all three wires are gone and downstream pins repaint. The edit is autosaved and can be undone.

For ids, gates and wires draw from one counter, `nextId`. On import `buildCircuit` (`core.js` line 153) ignores the file's `nextId`, tracks the largest gate and wire id it actually read, including dropped wires, and sets `nextId = maxId + 1` (line 183). `addGate` (line 45) uses that value and increments it.
