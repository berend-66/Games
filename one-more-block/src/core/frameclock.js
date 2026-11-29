// Fixed-step clock and time-stamped input for the browser frame loop (pure; also used by the Node
// tests, so the code that decides "which tick does this key press land on" is the one the game runs).
//
// Every rendered frame adds the elapsed time to an accumulator and runs as many 1/120 s ticks as fit.
// Each tick stands for a wall-clock instant: the k-th tick of a frame drawn at `now` with `acc` time
// in the accumulator stands for now - (acc - k*DT). Key presses carry their own event time stamps and
// are applied at the first tick whose instant is at or after the press. So a press lands on the same
// tick whatever the frame rate is (30, 60 or 144 Hz, or uneven frames), instead of on the next frame.

import { CFG } from '../config.js';

export const DT = 1 / CFG.tick.hz;
export const MAX_FRAME = 0.1;        // a longer frame (a hitch, a hidden tab) is clamped: the world slows instead of jumping
export const MAX_STEPS = 12;         // at most 0.1 s of ticks per frame

// Seconds since the last frame, clamped (lastSec = 0 means "first frame").
export function frameDt(lastSec, nowSec) { return Math.min(MAX_FRAME, lastSec ? nowSec - lastSec : 1 / 60); }

// Runs the ticks that are due. clk = {acc}. step(tickTimeMs) is called once per tick, in order.
export function advanceClock(clk, dt, nowMs, step) {
  clk.acc += dt;
  let n = 0;
  while (clk.acc >= DT && n < MAX_STEPS) {
    const tickMs = nowMs - (clk.acc - DT) * 1000;
    clk.acc -= DT; n++;
    step(tickMs);
  }
  if (n >= MAX_STEPS) clk.acc = 0;
  return n;
}

// Key state as a function of time. push() records an edge with its event time; advanceTo(t) applies
// every edge up to and including t. has(code) is the state as of the last advanceTo.
export class InputTimeline {
  // A press and release that both fall between two ticks still count as held for one tick (`tapped`),
  // so a very short tap is never lost.
  constructor() { this.queue = []; this.down = new Set(); this.tapped = new Set(); }
  push(tMs, code, isDown) {
    const q = this.queue;
    let i = q.length;
    while (i > 0 && q[i - 1].t > tMs) i--;            // keep the queue sorted by time (events can arrive slightly out of order)
    q.splice(i, 0, { t: tMs, code, isDown });
  }
  advanceTo(tMs) {
    const q = this.queue;
    this.tapped.clear();
    let i = 0, fresh = null;
    for (; i < q.length && q[i].t <= tMs; i++) {
      const { code, isDown } = q[i];
      if (isDown) { if (!this.down.has(code)) (fresh || (fresh = new Set())).add(code); this.down.add(code); }
      else { if (fresh && fresh.has(code)) this.tapped.add(code); this.down.delete(code); }
    }
    if (i) q.splice(0, i);
  }
  flush() { this.advanceTo(Infinity); }
  has(code) { return this.down.has(code) || this.tapped.has(code); }
  clear() { this.queue.length = 0; this.down.clear(); this.tapped.clear(); }
}
