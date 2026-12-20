// PortalTab: UI wiring (canvas drawing, flick input, BroadcastChannel discovery, heartbeat, handoff).
// Geometry, physics and ownership rules live in core.js.
(function () {
  'use strict';

  const CHANNEL = 'portaltab-sync';
  const HEARTBEAT_MS = 250;
  const SPAWN_WAIT_MS = 600;
  const GHOST_TTL_MS = 100;
  const RADIUS = 22;
  const BALL_COLOR = '#ff6b5e';
  const KEY_PUSH = 500, MAX_KEY_SPEED = 3000;
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  /** Element with the given data-testid. */
  const find = (id) => document.querySelector(`[data-testid="${id}"]`);
  const canvas = find('pt-canvas');
  const context = canvas.getContext('2d');
  const edges = { left: find('pt-edge-left'), right: find('pt-edge-right') };
  const peerStatus = find('pt-peer-status');
  const ownerStatus = find('pt-ball-owner');

  const id = crypto.randomUUID();
  const state = PT.createState();
  const peers = new Map();
  let channel = null;
  let bounds = PT.getWindowBounds(window);
  let sentBounds = '';
  let hadPeer = false;
  let drag = null;
  let ghost = null;
  let frame = 0;
  let heartbeat = 0;
  let spawnTimer = 0;
  let lastTime = 0;

  /** Posts a message stamped with this window's id. */
  function send(message) {
    if (channel) channel.postMessage(Object.assign({ from: id }, message));
  }

  /** Tells peers where this window's viewport is; doubles as the heartbeat. */
  function sendBounds(type = 'bounds', to) {
    sentBounds = JSON.stringify(bounds);
    send({ type, to, bounds });
  }

  /** True if the peer with this id has been heard from recently. */
  function isAlive(peerId) {
    const peer = peers.get(peerId);
    return Boolean(peer) && PT.isPeerAlive(peer.lastSeen, performance.now());
  }

  /** Handles one message; any message from a peer counts as a sign of life. */
  function onMessage({ data }) {
    if (!data || data.from === id || (data.to && data.to !== id)) return;
    if (data.type === 'bye') {
      peers.delete(data.from);
      return;
    }
    const known = peers.get(data.from);
    const peerBounds = data.bounds || (known && known.bounds);
    if (peerBounds) peers.set(data.from, { id: data.from, bounds: peerBounds, lastSeen: performance.now() });
    if (data.type === 'hello') sendBounds('hello-ack', data.from);
    else if (data.type === 'handoff') {
      if (PT.receiveHandoff(state, data, bounds)) drag = null;
      send({ type: 'ack', to: data.from, transferId: data.transferId });
    } else if (data.type === 'ack') PT.ackHandoff(state, data.transferId);
    else if (data.type === 'cancel') PT.cancelHandoff(state, data.transferId);
    else if (data.type === 'ghost') ghost = { ball: data.ball, at: performance.now() };
    else if (data.type === 'reset') dropBall();
  }

  /** Another window spawned a fresh ball, so this one gives up its own. */
  function dropBall() {
    state.ball = state.heldId = null;
    state.pending = null;
    drag = null;
    ghost = null;
  }

  /** Makes this window the only owner of a new ball at rest in the middle. */
  function spawnBall() {
    dropBall();
    send({ type: 'reset' });
    state.ball = { x: bounds.width / 2, y: bounds.height / 2, vx: 0, vy: 0, r: RADIUS };
  }

  /** Removes silent peers, repeats this window's position and settles unacknowledged handoffs. */
  function beat() {
    const now = performance.now();
    pollGeometry(); // rAF stops in a hidden window, the heartbeat must not report a stale position
    for (const peer of peers.values()) {
      if (!PT.isPeerAlive(peer.lastSeen, now)) peers.delete(peer.id);
    }
    sendBounds();
    settlePending(now);
    render(now);
  }

  /** Retries or reclaims a ball the receiver never acknowledged. */
  function settlePending(now) {
    if (!state.pending) return;
    const action = PT.checkPending(state, now, isAlive(state.pending.message.to));
    if (action === 'retry') send(state.pending.message);
    if (action === 'reclaim') {
      // A frozen receiver still has the handoff queued; the cancel behind it removes that copy.
      const { to, transferId } = state.pending.message;
      send({ type: 'cancel', to, transferId });
      PT.reclaimBall(state, bounds);
    }
  }

  /** The peer (or null) behind each side for a ball at the given desktop height. */
  function portalsAt(desktopY, now) {
    const list = [...peers.values()];
    return {
      left: PT.pickPortal(bounds, list, 'left', desktopY, now),
      right: PT.pickPortal(bounds, list, 'right', desktopY, now)
    };
  }

  /** Without a ball, an edge is a portal if the neighbour overlaps this window vertically anywhere. */
  function portalsAnywhere(now) {
    const result = { left: null, right: null };
    for (const peer of peers.values()) {
      const y = Math.max(bounds.y, peer.bounds.y);
      if (y > bounds.y + bounds.height) continue;
      for (const side of ['left', 'right']) {
        if (PT.shouldHandoff(bounds, peer, side, y, now)) result[side] = peer;
      }
    }
    return result;
  }

  /** Current portals, judged at the ball's height when this window has the ball. */
  function currentPortals(now) {
    return state.ball ? portalsAt(state.ball.y + bounds.y, now) : portalsAnywhere(now);
  }

  /** One physics step; hands the ball over in the frame its centre crosses an open edge. */
  function step(dtMs, now) {
    if (!state.ball || drag) return;
    const portals = currentPortals(now);
    const open = { left: Boolean(portals.left), right: Boolean(portals.right) };
    state.ball = PT.integrate(state.ball, dtMs, bounds, open);
    const { x, vx } = state.ball;
    let target = null;
    if (x < 0 && vx < 0) target = portals.left;
    if (x > bounds.width && vx > 0) target = portals.right;
    if (target) send(PT.releaseBall(state, crypto.randomUUID(), id, target.id, bounds, now));
  }

  /** While the ball overlaps a portal edge, lets the neighbour draw the part that sticks out. */
  function shareGhost(now) {
    const ball = state.ball;
    if (!ball || (ball.x > ball.r && ball.x < bounds.width - ball.r)) return;
    const portals = currentPortals(now);
    const target = ball.x <= ball.r ? portals.left : portals.right;
    if (!target) return;
    const point = PT.toDesktop(ball, bounds);
    send({ type: 'ghost', to: target.id, ball: { desktopX: point.x, desktopY: point.y, r: ball.r } });
  }

  /** Re-reads the window geometry (moving a window fires no event) and reports changes. */
  function pollGeometry() {
    bounds = PT.getWindowBounds(window);
    if (JSON.stringify(bounds) !== sentBounds) sendBounds();
  }

  /** Matches the canvas backing store to the viewport and pixel ratio. */
  function fitCanvas() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** Draws one ball at viewport coordinates. */
  function drawBall(x, y, r) {
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fillStyle = BALL_COLOR;
    context.fill();
  }

  /** Draws the line showing where and how fast the ball will leave. */
  function drawAim(now) {
    const { vx, vy } = PT.flickVelocity(drag.samples, now);
    context.beginPath();
    context.moveTo(state.ball.x, state.ball.y);
    context.lineTo(state.ball.x + vx * 0.12, state.ball.y + vy * 0.12);
    context.strokeStyle = '#e8edf8';
    context.lineWidth = 3;
    context.stroke();
  }

  /** Redraws the canvas and updates the HUD and edges. */
  function render(now) {
    fitCanvas();
    context.clearRect(0, 0, bounds.width, bounds.height);
    if (state.ball) {
      drawBall(state.ball.x, state.ball.y, state.ball.r);
      if (drag) drawAim(now);
    } else if (ghost && now - ghost.at < GHOST_TTL_MS) {
      const point = PT.toLocal({ x: ghost.ball.desktopX, y: ghost.ball.desktopY }, bounds);
      drawBall(point.x, point.y, ghost.ball.r);
    }
    const portals = currentPortals(now);
    edges.left.dataset.active = String(Boolean(portals.left));
    edges.right.dataset.active = String(Boolean(portals.right));
    renderStatus();
  }

  /** Writes text only when it changes, so screen readers are not flooded. */
  function setStatus(element, key, value, text) {
    if (element.textContent !== text) element.textContent = text;
    element.dataset[key] = value;
  }

  /** Updates the peer and ball-ownership lines of the HUD. */
  function renderStatus() {
    const ids = [...peers.keys()].map((peerId) => peerId.slice(0, 8));
    hadPeer = hadPeer || ids.length > 0;
    if (ids.length) setStatus(peerStatus, 'status', 'connected', `Connected to ${ids.join(', ')}`);
    else if (hadPeer) setStatus(peerStatus, 'status', 'lost', 'Peer lost');
    else setStatus(peerStatus, 'status', 'searching', 'Searching');
    setStatus(ownerStatus, 'owner', String(Boolean(state.ball)), state.ball ? 'In this window' : 'Not here');
  }

  /** Animation frame: geometry, physics, ghost, drawing. */
  function tick(time) {
    const dtMs = lastTime ? time - lastTime : 0;
    lastTime = time;
    const now = performance.now();
    pollGeometry();
    step(dtMs, now);
    shareGhost(now);
    render(now);
    frame = requestAnimationFrame(tick);
  }

  /** Keeps a point far enough from the walls for the whole ball to be visible. */
  function inside(value, size) {
    return Math.min(Math.max(value, RADIUS), size - RADIUS);
  }

  /** A shrinking window must not strand the ball outside the viewport. */
  function onResize() {
    bounds = PT.getWindowBounds(window);
    if (state.ball) Object.assign(state.ball, { x: inside(state.ball.x, bounds.width), y: inside(state.ball.y, bounds.height) });
  }

  /** Records a pointer position and moves the held ball there. */
  function holdBall(event) {
    drag.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
    if (drag.samples.length > 32) drag.samples.shift();
    Object.assign(state.ball, { x: inside(event.clientX, bounds.width), y: inside(event.clientY, bounds.height), vx: 0, vy: 0 });
  }

  /** Grabs the ball if this window has it. */
  function onPointerDown(event) {
    if (event.button !== 0 || !state.ball) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, samples: [] };
    holdBall(event);
  }

  /** Drags the held ball. */
  function onPointerMove(event) {
    if (drag && event.pointerId === drag.pointerId && state.ball) holdBall(event);
  }

  /** Releases the ball with the velocity of the last 80 ms; a cancelled pointer drops it at rest. */
  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (state.ball && event.type === 'pointerup') Object.assign(state.ball, PT.flickVelocity(drag.samples, performance.now()));
    drag = null;
  }

  /** Arrow keys push the ball, so it can be launched without a pointer. */
  function onKeyDown(event) {
    const arrow = ARROWS[event.key];
    if (!arrow || !state.ball || drag || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const push = (v, direction) => Math.max(-MAX_KEY_SPEED, Math.min(MAX_KEY_SPEED, v + direction * KEY_PUSH));
    Object.assign(state.ball, { vx: push(state.ball.vx, arrow[0]), vy: push(state.ball.vy, arrow[1]) });
  }

  /** Opens the channel and starts the loop and heartbeat. */
  function start() {
    if (channel) return;
    channel = new BroadcastChannel(CHANNEL);
    channel.addEventListener('message', onMessage);
    bounds = PT.getWindowBounds(window);
    sendBounds('hello');
    lastTime = 0;
    frame = requestAnimationFrame(tick);
    heartbeat = setInterval(beat, HEARTBEAT_MS);
    spawnTimer = setTimeout(() => {
      if (!peers.size && !state.ball) spawnBall();
    }, SPAWN_WAIT_MS);
  }

  /** Says goodbye and releases the channel, the loop and the timers. */
  function stop() {
    if (!channel) return;
    send({ type: 'bye' });
    cancelAnimationFrame(frame);
    clearInterval(heartbeat);
    clearTimeout(spawnTimer);
    channel.close();
    channel = null;
    peers.clear();
  }

  find('pt-window-id').textContent = id.slice(0, 8);
  find('pt-reset').addEventListener('click', spawnBall);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('beforeunload', stop);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', start);
  start();
})();
