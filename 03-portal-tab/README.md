# PortalTab (Task 03, 200 pts)

A ball bounces inside a full-screen arena; flick it and, when two windows sit side by side, it crosses the shared edge into the neighbour window.
Plain HTML, CSS and JavaScript, with discovery and handoff over `BroadcastChannel('portaltab-sync')` and no physics engine.

Live: https://scriptwars-2026.vercel.app/03-portal-tab/

## Files

| File | Purpose |
|---|---|
| `index.html` | Page markup: full-viewport canvas, portal edges, HUD and reset button |
| `style.css` | Zero-overflow layout, HUD styling and the glow on active portal edges |
| `core.js` | Pure logic: desktop coordinates, integration, liveness, handoff rules |
| `script.js` | UI: canvas drawing, flick input, BroadcastChannel messages, heartbeat |
| `README.md` | This file |
| `screenshots/` | Screenshots used below |

## Run

Serve this folder with any static server (or open `index.html` in Chrome) in two windows.

## Two windows on macOS

1. In Chrome, open https://scriptwars-2026.vercel.app/03-portal-tab/ in one window.
2. Open the same URL in a second window (Cmd+N, then paste the URL).
3. Place the windows side by side so their edges touch (within 50 px): use macOS window tiling from the green button menu (left half / right half), or drag them by hand. Both must be separate, visible windows, not two tabs.
4. Wait for the HUD in both windows to show `Connected to <id>`, then drag and release the ball toward the shared edge (or press the arrow keys). If neither window says `In this window`, press `Reset / Spawn Ball`.

## Features

- [x] 1. Two windows on the same URL discover each other over BroadcastChannel (`hello` / `hello-ack` / `bounds`).
- [x] 2. Canvas ball moved by `requestAnimationFrame` delta time (clamped to 50 ms), with friction and wall restitution.
- [x] 3. Click-and-flick: aim line while dragging, velocity from the last 80 ms of pointer samples. Arrow keys push the ball too.
- [x] 4. Viewport coordinates mapped to shared desktop coordinates, including window borders and toolbar.
- [x] 5. The ball crosses between left and right windows, keeping velocity, angle and vertical alignment.
- [x] 6. The portal edge glows amber; other edges are solid.
- [x] 7. Closing a window turns the edge back into a solid wall within 2 seconds.
- [x] 8. "Reset / Spawn Ball" button.
- [x] 9. (Optional) Three or more side-by-side windows work through `pickPortal`. Vertical handoff is not built.
- [x] 10. No console errors; teardown on `beforeunload` and `pagehide`.
- [x] 11. Setup instructions, screenshots, live site.

## How it works

- **Desktop space.** `getWindowBounds` turns `screenX`, `screenY` and the outer/inner sizes into the viewport rectangle on the desktop. Moving a window fires no event, so `pollGeometry` reads it every frame and the 250 ms heartbeat repeats it.
- **Liveness.** Each window stamps a peer with its own `performance.now()` when a message arrives. A peer silent for 1.5 s is dropped; a closing window also sends `bye`.
- **Portal test.** `shouldHandoff` needs a live peer, facing edges within 50 px, and the ball's desktop y inside the peer's height. `pickPortal` takes the closest.
- **Limits.** If the window holding the ball is closed or reloaded, the ball goes with it: press Reset. With a gap between windows the ball skips the gap. A minimised or fully hidden window stops animating.

## Screenshots

![Discovery in window A](screenshots/1-discovery-a.png)
![Aiming a flick](screenshots/2-aim.png)
![Ball handed off to window B, which sits 150 px lower](screenshots/3-handoff-b.png)
![Peer lost, edge solid again](screenshots/4-peer-lost.png)

The screenshots come from two automated 800x600 browser pages with their screen positions set side by side.

## Q1. What exact values are you sending over BroadcastChannel when the ball crosses over? If Window B is placed slightly lower than Window A on my screen, show me where you adjust the ball's y position so it lines up.

*What exact values are you sending over BroadcastChannel when the ball crosses over? If Window B is placed slightly lower than Window A on my screen, show me where you adjust the ball's y position so it lines up.*

The handoff message, built in `releaseBall` ([core.js](core.js) line 105):

```js
{ type: 'handoff', transferId, from, to, ball: { desktopX, desktopY, vx, vy, r } }
```

`transferId` is a `crypto.randomUUID()`, `from` and `to` are window ids, `desktopX`/`desktopY` are desktop coordinates (not window coordinates), `vx`/`vy` are in px/s and `r` is the radius.

**Lower window.** The sender adds its own window origin in `toDesktop` (line 104). The receiver subtracts its origin in `localBall` (line 113), which calls `toLocal` (line 35: `y: point.y - bounds.y`). That origin comes from `getWindowBounds` (line 22), so a window that sits 150 px lower gets a local y 150 px smaller and the ball stays level on the screen. Only x is clamped into the window (line 114); y is left as it is.

## Q2. Walk me through the exact frame where the ball hits the portal edge. How do you stop the first window from sending multiple handoff messages and spawning duplicate balls?

*Walk me through the exact frame where the ball hits the portal edge. How do you stop the first window from sending multiple handoff messages and spawning duplicate balls?*

1. `step` ([script.js](script.js) line 142) runs once per frame. `currentPortals` finds the peer behind each side at the ball's desktop y, and `integrate` (line 146) does not bounce on an open side.
2. In the frame where the ball's centre passes the edge while still moving outward (lines 149 and 150), line 151 calls `releaseBall` and posts its message.
3. `releaseBall` sets `state.ball = null` ([core.js](core.js) line 106) before the message is posted. The next frame returns at line 143 of `step` because there is no ball, so the first window cannot send it again.
4. The receiver's `receiveHandoff` (core.js line 124) ignores a `transferId` it has already seen (line 125), and answers every copy with an `ack` (script.js line 67).
5. Without an `ack` after 300 ms, `checkPending` resends once with the same `transferId`. The sender takes the ball back (`reclaimBall`) only if the peer is dead, and first posts `cancel` (script.js line 109): a frozen receiver that wakes up gets the handoff and then the cancel, and `cancelHandoff` removes its copy.

While the ball overlaps an open edge, `shareGhost` sends its position so the neighbour draws the other half. A ghost is only drawn, never owned.
