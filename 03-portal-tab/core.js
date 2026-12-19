// PortalTab: pure logic (desktop coordinates, physics, peer liveness, ball handoff).
// No DOM access. Browser global PT; CommonJS export for Node tests.
(function (root) {
  'use strict';

  const PEER_TIMEOUT_MS = 1500;
  const ACK_TIMEOUT_MS = 300;
  const EDGE_TOLERANCE_PX = 50;
  const MAX_DT_MS = 50;
  const FRICTION_PER_S = 0.3;
  const RESTITUTION = 0.85;
  const REST_SPEED = 8;
  const FLICK_WINDOW_MS = 80;
  const MAX_SPEED = 3000;
  const SEEN_LIMIT = 64;

  /** Viewport rectangle in shared desktop space, skipping the window's borders and toolbar. */
  function getWindowBounds(win) {
    const border = (win.outerWidth - win.innerWidth) / 2;
    return {
      x: win.screenX + border,
      y: win.screenY + (win.outerHeight - win.innerHeight) - border,
      width: win.innerWidth,
      height: win.innerHeight
    };
  }

  /** Viewport point to desktop point. */
  function toDesktop(point, bounds) {
    return { x: point.x + bounds.x, y: point.y + bounds.y };
  }

  /** Desktop point to viewport point; a window that sits lower gets a smaller local y. */
  function toLocal(point, bounds) {
    return { x: point.x - bounds.x, y: point.y - bounds.y };
  }

  /** True while the peer's last message is at most 1.5 s old, measured on this window's clock. */
  function isPeerAlive(lastSeen, now) {
    return now - lastSeen <= PEER_TIMEOUT_MS;
  }

  /** Horizontal distance between this window's edge and the peer's facing edge. */
  function edgeGap(self, peerBounds, side) {
    return side === 'right'
      ? Math.abs(peerBounds.x - (self.x + self.width))
      : Math.abs(self.x - (peerBounds.x + peerBounds.width));
  }

  /** True if a ball at desktopY may leave through this side into the peer. */
  function shouldHandoff(self, peer, side, desktopY, now) {
    const b = peer.bounds;
    return isPeerAlive(peer.lastSeen, now) &&
      edgeGap(self, b, side) <= EDGE_TOLERANCE_PX &&
      desktopY >= b.y && desktopY <= b.y + b.height;
  }

  /** The closest eligible peer on one side, or null. */
  function pickPortal(self, peers, side, desktopY, now) {
    const eligible = peers.filter((peer) => shouldHandoff(self, peer, side, desktopY, now));
    eligible.sort((a, b) => edgeGap(self, a.bounds, side) - edgeGap(self, b.bounds, side));
    return eligible[0] || null;
  }

  /** Moves one axis back inside its walls, but only when the ball is heading further out. */
  function bounce(position, velocity, min, max, openLow, openHigh) {
    if (!openLow && position < min && velocity < 0) return [min, -velocity * RESTITUTION];
    if (!openHigh && position > max && velocity > 0) return [max, -velocity * RESTITUTION];
    return [position, velocity];
  }

  /** Advances the ball by dt. The drag is integrated exactly, so the result does not depend on frame rate. */
  function integrate(ball, dtMs, size, open) {
    const dt = Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1000;
    const decay = Math.exp(-FRICTION_PER_S * dt);
    const travel = (1 - decay) / FRICTION_PER_S;
    const [x, vx] = bounce(ball.x + ball.vx * travel, ball.vx * decay, ball.r, size.width - ball.r, open.left, open.right);
    const [y, vy] = bounce(ball.y + ball.vy * travel, ball.vy * decay, ball.r, size.height - ball.r, false, false);
    const resting = Math.hypot(vx, vy) < REST_SPEED;
    return { x, y, vx: resting ? 0 : vx, vy: resting ? 0 : vy, r: ball.r };
  }

  /** Release velocity from the pointer samples of the last 80 ms. */
  function flickVelocity(samples, now) {
    const recent = samples.filter((s) => now - s.t <= FLICK_WINDOW_MS);
    if (recent.length < 2) return { vx: 0, vy: 0 };
    const first = recent[0];
    const last = recent[recent.length - 1];
    const seconds = Math.max(now - first.t, 1) / 1000;
    const vx = (last.x - first.x) / seconds;
    const vy = (last.y - first.y) / seconds;
    const scale = Math.min(1, MAX_SPEED / (Math.hypot(vx, vy) || 1));
    return { vx: vx * scale, vy: vy * scale };
  }

  /** Ownership state of one window: its ball, the unacknowledged transfer and the ids already accepted. */
  function createState() {
    return { ball: null, pending: null, seen: new Set(), heldId: null };
  }

  /** Gives the ball away: it is gone from this window before the message is even posted. */
  function releaseBall(state, transferId, from, to, bounds, now) {
    const { x, y, vx, vy, r } = state.ball;
    const desktop = toDesktop({ x, y }, bounds);
    const message = { type: 'handoff', transferId, from, to, ball: { desktopX: desktop.x, desktopY: desktop.y, vx, vy, r } };
    state.ball = null;
    state.pending = { message, sentAt: now, retried: false };
    return message;
  }

  /** Converts a transferred ball into this window's viewport. */
  function localBall(ball, bounds) {
    const local = toLocal({ x: ball.desktopX, y: ball.desktopY }, bounds);
    return { x: Math.min(Math.max(local.x, 0), bounds.width), y: local.y, vx: ball.vx, vy: ball.vy, r: ball.r };
  }

  /** Remembers a transferId; only the newest ones are kept, retries arrive within a second. */
  function remember(state, transferId) {
    state.seen.add(transferId);
    if (state.seen.size > SEEN_LIMIT) state.seen.delete(state.seen.values().next().value);
  }

  /** Takes over the ball once per transferId; a repeated message changes nothing. */
  function receiveHandoff(state, message, bounds) {
    if (state.seen.has(message.transferId)) return false;
    remember(state, message.transferId);
    state.heldId = message.transferId;
    state.ball = localBall(message.ball, bounds);
    state.pending = null; // the ball came back, so the earlier transfer did arrive
    return true;
  }

  /** The sender took the ball back: give up the copy that this transfer delivered and ignore resends. */
  function cancelHandoff(state, transferId) {
    remember(state, transferId);
    if (state.heldId === transferId) state.ball = null;
  }

  /** The receiver confirmed the transfer. */
  function ackHandoff(state, transferId) {
    if (state.pending && state.pending.message.transferId === transferId) state.pending = null;
  }

  /** What to do about an unacknowledged transfer: resend once, or take the ball back if the peer is gone. */
  function checkPending(state, now, peerAlive) {
    const pending = state.pending;
    if (!pending || now - pending.sentAt < ACK_TIMEOUT_MS) return null;
    if (!peerAlive) return 'reclaim';
    if (pending.retried) return null;
    pending.retried = true;
    pending.sentAt = now;
    return 'retry';
  }

  /** Puts an undelivered ball back into this window. */
  function reclaimBall(state, bounds) {
    state.ball = localBall(state.pending.message.ball, bounds);
    state.pending = null;
  }

  /** Number of windows holding the ball; the protocol keeps this at one or less. */
  function countActive(states) {
    return states.filter((state) => state.ball !== null).length;
  }

  const PT = {
    getWindowBounds, toDesktop, toLocal, isPeerAlive, shouldHandoff, pickPortal, integrate, flickVelocity,
    createState, releaseBall, receiveHandoff, cancelHandoff, ackHandoff, checkPending, reclaimBall, countActive
  };
  root.PT = PT;
  if (typeof module !== 'undefined') module.exports = PT;
})(typeof window !== 'undefined' ? window : globalThis);
