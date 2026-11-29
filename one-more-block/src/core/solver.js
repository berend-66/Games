// Jump solver (DESIGN.md 9.2): sweeps take-off time over the 8-beat cycle and measures the
// longest stretch, in ms, during which every clumsy variant of the bot still makes the jump.

import { CFG } from '../config.js';
import { isMoving, sweptRadius, lowestBottom, lowestTop } from './blocks.js';
import { attempt, POLICIES, VARIANTS } from './bot.js';

const S = CFG.solver;
const MS_PER_SLOT = (S.sweepStepTicks / CFG.tick.hz) * 1000;     // 50 ms
export const FULL_WINDOW = Math.round(S.sweepSlots * MS_PER_SLOT); // 5000 ms

const lerp = (a, b, t) => a + (b - a) * t;
export const roundTo25 = (x) => Math.round(x / 25) * 25;
export function wMin(d) { return roundTo25(lerp(S.wMinBottom, S.wMinTop, d)); }
export function wMax(d) {
  if (d < S.wMaxFrom) return Infinity;
  return lerp(S.wMaxStart, S.wMaxEnd, (d - S.wMaxFrom) / (1 - S.wMaxFrom));
}

export function robustAt(blocks, ia, ib, t0, policy, idxs) {
  for (const v of VARIANTS) if (!attempt(blocks, ia, ib, t0, policy, v, idxs).ok) return false;
  return true;
}

function longestCircularRun(good) {
  const n = good.length;
  let any = 0;
  for (let k = 0; k < n; k++) any += good[k];
  if (any === n) return n;
  let run = 0, best = 0;
  for (let k = 0; k < 2 * n; k++) {
    if (good[k % n]) { run++; if (run > best) best = run; } else run = 0;
  }
  return Math.min(best, n);
}

// Returns {w, policy, good}. w in ms; good is a Uint8Array(100) of robust launch slots
// (slot k = launch tick 6k mod 600), or null when neither block moves.
export function jumpWindow(blocks, ia, ib, idxs, needMs = Infinity) {
  const a = blocks[ia], b = blocks[ib];
  if (!isMoving(a) && !isMoving(b)) {
    for (let p = 0; p < POLICIES.length; p++) {
      if (robustAt(blocks, ia, ib, 0, POLICIES[p], idxs)) return { w: FULL_WINDOW, policy: p, good: null };
    }
    return { w: 0, policy: 0, good: null };
  }
  let best = { w: 0, policy: 0, good: new Uint8Array(S.sweepSlots) };
  for (let p = 0; p < POLICIES.length; p++) {
    const good = new Uint8Array(S.sweepSlots);
    for (let k = 0; k < S.sweepSlots; k++) good[k] = robustAt(blocks, ia, ib, k * S.sweepStepTicks, POLICIES[p], idxs) ? 1 : 0;
    const w = Math.round(longestCircularRun(good) * MS_PER_SLOT);
    if (w > best.w) best = { w, policy: p, good };
    if (best.w >= needMs) break;
  }
  return best;
}

// Indices the solver collides with for a jump A -> B: A, B, the block before A (if given), and
// every other block (among the first `limit`) that could be touched near the segment A-B.
export function jumpIdxs(blocks, ia, ib, prevA = -1, limit = blocks.length, extra = []) {
  const out = [ia, ib];
  if (prevA >= 0 && prevA !== ia && prevA !== ib) out.push(prevA);
  const a = blocks[ia], b = blocks[ib];
  const yLo = Math.min(lowestTop(a), lowestTop(b)) - 6.5, yHi = Math.max(a.y, b.y) + 4;
  const ax = a.x, az = a.z, ex = b.x - ax, ez = b.z - az, L2 = ex * ex + ez * ez || 1;
  const consider = (k) => {
    if (out.includes(k)) return;
    const o = blocks[k];
    if (o.y < yLo || lowestBottom(o) > yHi) return;
    const u = Math.max(0, Math.min(1, ((o.x - ax) * ex + (o.z - az) * ez) / L2));
    const d = Math.hypot(o.x - (ax + ex * u), o.z - (az + ez * u));
    if (d <= sweptRadius(o) + Math.max(sweptRadius(a), sweptRadius(b)) + 1.0) out.push(k);
  };
  for (let k = 0; k < limit; k++) consider(k);
  for (const k of extra) consider(k);
  return out;
}

export function describeWindow(w) { return w >= FULL_WINDOW ? 'any time' : `${w} ms window`; }
