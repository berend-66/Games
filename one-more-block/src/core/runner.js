// The simulated runner (DESIGN.md 9.4). It drives the REAL game loop (sim.js stepRun) with the
// solver's bot, one route jump after another, without ever resetting the player. A tower is
// proven when this continuous run lands on the top block.

import { CFG } from '../config.js';
import { makeCtl, ctlInput, ctlAfterStep, POLICIES } from './bot.js';
import { newRun, stepRun, snapshotRun, restoreRun } from './sim.js';

const S = CFG.solver;
const SLOTS = S.sweepSlots, STEP = S.sweepStepTicks;

// Launch ticks to try, in order, for a jump whose sweep is `good`, starting no earlier than t.
export function launchCandidates(good, t, max = 6) {
  if (!good) return [t, t + 37, t + 75, t + 150];
  const out = [];
  let k = Math.ceil(t / STEP);
  // Prefer slots in the interior of a good run (both neighbours good), then any good slot.
  for (let i = 0; i < 2 * SLOTS && out.length < max; i++, k++) {
    const g = (j) => good[((j % SLOTS) + SLOTS) % SLOTS];
    if (g(k) && g(k + 1) && g(k - 1)) { out.push(k * STEP); k += 8; i += 8; }
  }
  k = Math.ceil(t / STEP);
  for (let i = 0; i < SLOTS && out.length < max; i++, k++) if (good[k % SLOTS] && !out.includes(k * STEP)) out.push(k * STEP);
  return out;
}

// Drive `run` from block `fromId` (the player must stand on it) to `toId` using `sol`.
// Returns {ok, events}. On failure the run is restored to its state before the call.
export function driveJump(run, fromId, toId, sol, collect) {
  const blocks = run.tower.blocks;
  const snap = snapshotRun(run);
  const cands = launchCandidates(sol && sol.good ? sol.good : null, run.tick);
  for (const t0 of cands) {
    const ctl = makeCtl(blocks, fromId, toId, t0, POLICIES[sol ? sol.policy : 0] || POLICIES[0], 'nominal');
    const events = [];
    let ok = false;
    const limit = t0 + S.maxAttemptTicks + 10;
    while (run.tick < limit) {
      const t = run.tick + 1;
      const inp = ctlInput(ctl, run.player, t);
      if (ctl.status === 'ok') { ok = true; break; }
      if (ctl.status === 'fail') break;
      inp.yaw = Math.atan2(blocks[toId].z - run.player.z, blocks[toId].x - run.player.x);
      const ev = stepRun(run, inp);
      for (const e of ev) events.push(e);
      if (ev.some((e) => e.type === 'fall' || e.type === 'night')) break;
      if (run.mode === 'won' && run.player.g === toId) { ok = true; break; }
      ctlAfterStep(ctl, run.player, run.tick);
      if (ctl.status === 'fail') break;
    }
    if (ok) { if (collect) collect.push({ from: fromId, to: toId, t0 }); return { ok: true, events, t0 }; }
    restoreRun(run, snap);
  }
  return { ok: false, events: [] };
}

// Drive along the route from the player's current block to route position `toRouteIdx`.
export function driveRoute(run, toBlockId, launches) {
  const tower = run.tower, blocks = tower.blocks;
  const events = [];
  let cur = run.player.g;
  if (cur < 0) return { ok: false, failedAt: -1, events, reason: 'airborne' };
  if (blocks[cur].role === 'rest') {
    const j = blocks[cur].junctionOf;
    const r = driveJump(run, cur, j, blocks[cur].backSol, launches);
    if (!r.ok) return { ok: false, failedAt: j, events };
    events.push(...r.events); cur = j;
  }
  let ri = tower.route.indexOf(cur);
  const target = toBlockId == null ? tower.topId : toBlockId;
  const ti = tower.route.indexOf(target);
  if (ri < 0 || ti < 0) return { ok: false, failedAt: target, events, reason: 'not on route' };
  while (ri < ti) {
    const a = tower.route[ri], b = tower.route[ri + 1];
    const r = driveJump(run, a, b, blocks[b].sol, launches);
    if (!r.ok) return { ok: false, failedAt: b, events };
    events.push(...r.events);
    ri++;
  }
  return { ok: true, events, ticks: run.tick };
}

export function proveTower(tower) {
  const run = newRun(tower, { practice: true });
  const launches = [];
  const r = driveRoute(run, tower.topId, launches);
  if (!r.ok) return { ok: false, failedAt: r.failedAt, parTicks: 0, launches };
  return { ok: run.mode === 'won', parTicks: run.winTick, failedAt: -1, launches };
}
