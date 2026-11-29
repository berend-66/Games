// The "slightly clumsy" bot used by the jump solver and the tower prover (DESIGN.md 9.2).
// It drives the real stepPlayer with the real config. The bot is a small controller so that the
// same code can run a single isolated attempt (solver) or drive the real game loop (prover,
// window.__game.botClimb).

import { CFG } from '../config.js';
import { pose, toLocal, lowestTop } from './blocks.js';
import { newPlayer, stepPlayer } from './physics.js';

const S = CFG.solver;

export const POLICIES = [
  { sprint: true, hold: Infinity },
  { sprint: false, hold: Infinity },
  { sprint: false, hold: S.tapHoldTicks },
];
export const VARIANTS = ['nominal', 'early', 'late', 'left', 'right'];

const PA = {}, PB = {};

// A controller for one jump from block ia to block ib, launching at tick t0.
// Until t0 the bot stands on A, drifting back to its centre. From t0 + 1 on it runs the attempt.
export function makeCtl(blocks, ia, ib, t0, policy, variant) {
  const a = blocks[ia], b = blocks[ib];
  const lowB = lowestTop(b);
  return {
    blocks, ia, ib, t0, policy, variant, a, b,
    lat: variant === 'left' ? S.aimOffset : variant === 'right' ? -S.aimOffset : 0,
    margin: variant === 'early' ? S.earlyMargin : S.nominalMargin,
    lowB, minY: Math.min(lowestTop(a), lowB) - 6,
    trig: false, holdLeft: 0, lost: 0, settle: 0, jt: 0, jumpTick: -1, landTick: -1,
    status: 'wait',          // 'wait' | 'go' | 'ok' | 'fail'
    failReason: '',
  };
}

// Input for the step that will produce tick t. Sets ctl.status to 'ok' or 'fail' when done
// (then the returned input must not be used).
export function ctlInput(ctl, s, t) {
  const inp = { mx: 0, mz: 0, sprint: false, jump: false };
  const { a, b, ia, ib } = ctl;
  if (t <= ctl.t0) {                                      // wait on A, near its centre
    if (s.g !== ia) { ctl.status = 'fail'; ctl.failReason = 'not on A while waiting'; return inp; }
    const A = pose(a, t, PA);
    const dx = A.x - s.x, dz = A.z - s.z, d = Math.hypot(dx, dz);
    if (d > 0.15) { inp.mx = dx / d; inp.mz = dz / d; }
    return inp;
  }
  ctl.status = 'go';
  const B = pose(b, t, PB);
  inp.sprint = ctl.policy.sprint;
  const jumped = s.jumpedTick > ctl.t0;
  let tx = B.x, tz = B.z;
  if (s.g !== ib && ctl.lat) {
    const dx = B.x - s.x, dz = B.z - s.z, d = Math.hypot(dx, dz) || 1;
    tx += (-dz / d) * ctl.lat; tz += (dx / d) * ctl.lat;
  }
  const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz) || 1e-9;
  if (s.g === ib) {
    if (d > 0.15) { inp.mx = dx / d; inp.mz = dz / d; inp.sprint = false; }
    if (d < S.settleRadius) ctl.settle++; else ctl.settle = 0;
    if (ctl.settle >= S.settleTicks) { ctl.status = 'ok'; }
    return inp;
  } else if (s.g === ia && !jumped) {
    const A = pose(a, t, PA);
    inp.mx = dx / d; inp.mz = dz / d;
    const [lx, lz] = toLocal(A, s.x, s.z);
    if (ctl.variant !== 'late' && (Math.abs(lx) > A.hx - ctl.margin || Math.abs(lz) > A.hz - ctl.margin)) ctl.trig = true;
  } else if (s.g < 0) {
    if (!jumped && ctl.variant === 'late') { ctl.lost++; if (ctl.lost >= S.lateTicks) ctl.trig = true; }
    else if (!jumped) ctl.trig = true;
    const sp = Math.hypot(s.vx, s.vz);
    if (d < sp * S.brakeTime + S.brakeSlack) { if (sp > 0.5) { inp.mx = -s.vx / sp; inp.mz = -s.vz / sp; } }
    else { inp.mx = dx / d; inp.mz = dz / d; }
  } else {
    ctl.status = 'fail'; ctl.failReason = s.g === ia ? 'back on A' : 'landed elsewhere';
    return inp;
  }
  if (ctl.trig) {
    if (!jumped) { inp.jump = true; ctl.holdLeft = ctl.policy.hold; }
    else if (ctl.holdLeft > 0) inp.jump = true;
  }
  return inp;
}

// Bookkeeping after the step that produced tick t.
export function ctlAfterStep(ctl, s, t) {
  if (t <= ctl.t0) return;
  if (s.landed === ctl.ib && ctl.landTick < 0) ctl.landTick = t;
  if (s.jumpedTick === t) ctl.jumpTick = t;
  if (s.jumpedTick > ctl.t0) {
    ctl.jt++;
    if (ctl.holdLeft > 0) ctl.holdLeft--;
    if (s.g === ctl.ia && ctl.jt > 10) { ctl.status = 'fail'; ctl.failReason = 'back on A'; }
  }
  if (s.y < ctl.minY || (s.jumpedTick > ctl.t0 && s.vy < 0 && s.g < 0 && s.y < ctl.lowB - 1.0)) {
    ctl.status = 'fail'; ctl.failReason = 'fell';
  }
}

// One isolated attempt from rest on the centre of A at tick t0. Returns {ok, endTick, landTick, jumpTick}.
// endTick is the last tick simulated (the bot is at rest near B's centre at that tick).
export function attempt(blocks, ia, ib, t0, policy, variant, idxs) {
  const pa = pose(blocks[ia], t0, PA);
  const s = newPlayer(pa.x, pa.y, pa.z, ia);
  const ctl = makeCtl(blocks, ia, ib, t0, policy, variant);
  let t = t0;
  for (let n = 0; n < S.maxAttemptTicks; n++) {
    t++;
    const inp = ctlInput(ctl, s, t);
    if (ctl.status === 'ok') return { ok: true, endTick: t - 1, landTick: ctl.landTick, jumpTick: ctl.jumpTick };
    if (ctl.status === 'fail') return { ok: false, endTick: t, landTick: ctl.landTick, jumpTick: ctl.jumpTick };
    stepPlayer(s, inp, blocks, idxs, t);
    ctlAfterStep(ctl, s, t);
    if (ctl.status === 'fail') return { ok: false, endTick: t, landTick: ctl.landTick, jumpTick: ctl.jumpTick };
  }
  return { ok: false, endTick: t, landTick: ctl.landTick, jumpTick: ctl.jumpTick };
}
