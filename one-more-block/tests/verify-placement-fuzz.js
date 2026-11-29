// node tests/verify-placement-fuzz.js [placements=3000] [workers=4] [out.json]
// Fuzzes ONE MORE BLOCK's validator with random placements on generated towers, stacking accepted
// blocks into chains (so later placements start from moving and placed tops too).
//  - Accepted blocks must be reachable: the runner bot drives the jump through the real game loop
//    (stepRun) from the old top at a random time of the cycle, the whole tower re-proves end to end
//    with the block on top, it survives the storage round trip (appendPlaced re-validation), and
//    random clumsy take-offs anywhere inside its reported window land.
//  - Off-panel or tampered blocks must be refused by rule 2.
//  - Refused "unreachable" / "tight" blocks are checked against a stronger oracle (a perfect,
//    non-clumsy player trying every 3rd tick of the cycle with every policy) to measure how
//    conservative the refusals are; no accepted block may ever fail.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { CFG } from '../src/config.js';
import { generateTower, towerToJSON, towerFromJSON } from '../src/core/generator.js';
import { validatePlacement, validateBlock, makeBlock, pushPlaced, toStored, appendPlaced, KINDS, periodsFor, travelsFor } from '../src/core/placement.js';
import { isMoving, clearanceOk, everOverlap, pose } from '../src/core/blocks.js';
import { jumpIdxs, FULL_WINDOW } from '../src/core/solver.js';
import { attempt, POLICIES, VARIANTS } from '../src/core/bot.js';
import { proveTower, driveJump } from '../src/core/runner.js';
import { newRun, placeOn } from '../src/core/sim.js';
import { nearBlocks } from '../src/core/physics.js';
import { mulberry32 } from '../src/core/rng.js';
import { dailySeed, dailyId } from '../src/core/daily.js';

const PL = CFG.placement;
const TOWERS = [{ seed: 11, id: 'seed-b' }, { seed: 4242, id: 'seed-39u' }, { seed: dailySeed('2026-12-01'), id: dailyId('2026-12-01') },
  { seed: dailySeed('2027-01-15'), id: dailyId('2027-01-15') }, { seed: 90001, id: 'seed-1xhd' }, { seed: 7, id: 'seed-7' }];
const ORACLE_SAMPLE = 0.25;            // share of reachability refusals that get the perfect-player oracle
const MAX_CHAIN = 6;

function pick(R, a) { return a[Math.floor(R() * a.length)]; }
function gridVal(R, lo, hi, step) { const n = Math.round((hi - lo) / step); return +(lo + step * Math.floor(R() * (n + 1))).toFixed(4); }

// Random panel parameters. mode: 'panel' (legal choices), 'off' (continuous / off-grid values).
function randomParams(R, top, mode) {
  const kind = pick(R, KINDS);
  // Bias half the directions outward from the Needle (open air), the rest uniform.
  const out = Math.atan2(top.z, top.x);
  const dir = R() < 0.5 ? out + (R() - 0.5) * 2.4 : R() * 2 * Math.PI;
  const P = pick(R, periodsFor(kind));
  // half the gaps from the far end of the range, where reachability is decided
  const p = { dir, kind, gap: R() < 0.5 ? gridVal(R, PL.gapMin, PL.gapMax, PL.gapStep) : gridVal(R, 3.0, PL.gapMax, PL.gapStep), rise: gridVal(R, PL.riseMin, PL.riseMax, PL.riseStep),
    size: pick(R, PL.sizes), P, o: Math.floor(R() * P), A: pick(R, travelsFor(P)), axis: R() < 0.5 ? 'along' : 'across', D: pick(R, PL.drops) };
  if (mode === 'off') {
    const which = Math.floor(R() * 6);
    if (which === 0) p.gap = R() * 6;                              // continuous gap (off grid or out of range)
    if (which === 1) p.rise = -0.5 + R() * 2.5;
    if (which === 2) p.gap = pick(R, [0.75, 4.75, 5.0, 0.5]);
    if (which === 3) p.rise = pick(R, [0.2, 1.3, 0.25, 0.0]);
    if (which === 4) p.size = pick(R, [0.6, 0.9, 1.4]);
    if (which === 5) { if (isMoving({ kind })) p.P = pick(R, [1, 3, 6, 16]); else p.gap = 4.6; }
  }
  return p;
}
// A tampered version of a legal block (as if edited in local storage).
function tamper(R, b) {
  const t = { ...b };
  const which = Math.floor(R() * 7);
  if (which === 0) t.x += 0.01 + R() * 0.3;
  if (which === 1) t.y += 0.03 + R() * 0.2;
  if (which === 2) t.yaw += 0.1 + R();
  if (which === 3) t.hx = t.hz = 1.1;
  if (which === 4) t.depth = 0.5;
  if (which === 5) { t.kind = 'slider'; t.P = 4; t.o = 0; t.ax = 1; t.az = 0; t.A = 9; }
  if (which === 6) { t.kind = 'teleporter'; }
  return t;
}

// The perfect-player oracle: nominal variant only (no early/late/aim error), every policy, every
// 3rd tick of the cycle. Returns the longest run of good ticks in ms (0: nobody can make it).
function oracle(tower, b) {
  const ext = tower.blocks.concat([{ ...b, id: tower.blocks.length }]);
  const ia = tower.topId, ib = ext.length - 1;
  const idxs = jumpIdxs(ext, ia, ib, -1, ext.length);
  for (const k of nearBlocks(ext, b.x, b.y, b.z, PL.nearRadius, 8)) if (!idxs.includes(k)) idxs.push(k);
  const moving = isMoving(ext[ia]) || isMoving(b);
  let best = 0;
  for (const pol of POLICIES) {
    if (!moving) { if (attempt(ext, ia, ib, 0, pol, 'nominal', idxs).ok) return FULL_WINDOW; continue; }
    const good = []; for (let t = 0; t < 600; t += 3) good.push(attempt(ext, ia, ib, t, pol, 'nominal', idxs).ok ? 1 : 0);
    let run = 0, m = 0, all = good.every(Boolean);
    if (all) return FULL_WINDOW;
    for (let i = 0; i < 2 * good.length; i++) { if (good[i % good.length]) { run++; m = Math.max(m, run); } else run = 0; }
    best = Math.max(best, Math.round(Math.min(m, good.length) * 3 * 1000 / 120));
  }
  return best;
}

function fuzzTower(job) {
  const { seed, id, count, rngSeed } = job;
  const R = mulberry32(rngSeed);
  const base = generateTower(seed, id);
  const baseJSON = towerToJSON(base);
  const fresh = () => towerFromJSON(baseJSON);
  let tower = fresh(), chain = [];
  const res = { tower: id, tried: 0, byCode: {}, accepted: [], refusedReach: [], badAccepts: [], badRefusals: [], oracle: [], chainMax: 0, rule2: { tried: 0, refused: 0 }, tamper: { tried: 0, refused: 0 } };
  const bump = (c) => { res.byCode[c] = (res.byCode[c] || 0) + 1; };
  for (let n = 0; n < count; n++) {
    const top = tower.blocks[tower.topId];
    const roll = R();
    if (roll < 0.08 && chain.length) {
      // tampered stored block on top of the current chain: rule 2 (or later rules) must refuse it
      const legal = makeBlock(top, randomParams(R, top, 'panel'));
      const t = tamper(R, legal);
      const r = validateBlock(tower, t);
      res.tamper.tried++; if (!r.ok) res.tamper.refused++; else res.badAccepts.push({ why: 'tampered block accepted', t });
      continue;
    }
    const mode = roll < 0.2 ? 'off' : 'panel';
    const p = randomParams(R, top, mode);
    const name = R() < 0.04 ? pick(R, ['', '   ', 'x'.repeat(17), 'no<tags>', 'emoji \u{1F600}']) : pick(R, ['ann', 'Bob_2', 'zed-x', 'Q']);
    const t0 = performance.now();
    const r = validatePlacement(tower, p, name);
    const ms = performance.now() - t0;
    res.tried++; bump(r.code);
    if (mode === 'off') {
      const legal = p.gap >= PL.gapMin - 1e-9 && p.gap <= PL.gapMax + 1e-9 && Math.abs((p.gap - PL.gapMin) / PL.gapStep - Math.round((p.gap - PL.gapMin) / PL.gapStep)) < 1e-4
        && p.rise >= PL.riseMin - 1e-9 && p.rise <= PL.riseMax + 1e-9 && Math.abs((p.rise - PL.riseMin) / PL.riseStep - Math.round((p.rise - PL.riseMin) / PL.riseStep)) < 1e-4
        && (['breather', 'rotor'].includes(p.kind) || PL.sizes.some((s) => Math.abs(s - p.size) < 1e-9)) && (!isMoving({ kind: p.kind }) || periodsFor(p.kind).includes(p.P));
      if (!legal) { res.rule2.tried++; if (r.code === 'range' || r.code === 'limit') res.rule2.refused++; else res.badAccepts.push({ why: 'off-panel value not refused by rule 2', p, code: r.code }); }
    }
    if (r.code === 'unreachable' || r.code === 'tight') {
      const row = { kind: p.kind, code: r.code, w: r.windowMs, gap: p.gap, rise: p.rise, topKind: top.kind };
      if (R() < ORACLE_SAMPLE) { row.oracleMs = oracle(tower, r.block); res.oracle.push(row); }
      res.refusedReach.push(row);
      continue;
    }
    if (!r.ok) continue;
    // ---- accepted: everything below must hold
    const b = r.block, problems = [];
    for (let k = 0; k < tower.blocks.length; k++) if (k !== tower.topId && !clearanceOk(tower.blocks[k], b)) problems.push(`clearance vs ${k}`);
    if (everOverlap(top, b, CFG.world.overlapPad)) problems.push('touches the old top');
    // 1. the runner bot, through stepRun, from the old top at a random time of the cycle
    const t2 = towerFromJSON(baseJSON);
    if (chain.length) appendPlaced(t2, chain, { prove: false });
    const run = newRun(t2, { practice: true });
    run.tick = Math.floor(R() * 600) + 600;
    placeOn(run, t2.topId);
    const nb = pushPlaced(t2, b, r.sol, 'fuzz', t2.placedCount + 1);
    const drive = driveJump(run, run.player.g, nb.id, r.sol);
    if (!(drive.ok && run.player.g === nb.id)) problems.push('runner bot could not make the jump through stepRun');
    // 2. the whole tower re-proves with the block on top
    const proof = proveTower(t2);
    if (!proof.ok) problems.push(`tower proof failed at ${proof.failedAt}`);
    // 3. storage round trip: the stored chain re-validates on a fresh copy
    const stored = chain.concat([toStored(b, chain.length + 1, 'fuzz', '2026-11-29T00:00:00Z')]);
    const t3 = fresh(); const ap = appendPlaced(t3, stored, { prove: false });
    if (ap.accepted.length !== stored.length) problems.push(`storage round trip dropped ${ap.dropped.length}: ${ap.dropped.map((d) => d.reason).join(',')}`);
    // 4. clumsy take-offs at random ticks inside the reported window
    const ext = tower.blocks.concat([{ ...b, id: tower.blocks.length }]);
    const ia = tower.topId, ib = ext.length - 1;
    const idxs = jumpIdxs(ext, ia, ib, -1, ext.length);
    for (const k of nearBlocks(ext, b.x, b.y, b.z, PL.nearRadius, 8)) if (!idxs.includes(k)) idxs.push(k);
    let jt = 0, jf = 0;
    const ticks = [];
    if (r.sol.good) { for (let k = 0; k < 100; k++) if (r.sol.good[k]) { ticks.push(6 * k); if (r.sol.good[(k + 1) % 100]) for (let q = 1; q < 6; q++) ticks.push((6 * k + q) % 600); } }
    else for (let k = 0; k < 600; k++) ticks.push(k);
    for (let i = 0; i < 4; i++) { const t = pick(R, ticks) + 600; const v = pick(R, VARIANTS); jt++; if (!attempt(ext, ia, ib, t, POLICIES[r.sol.policy], v, idxs).ok) jf++; }
    // A miss here is a hole shorter than the solver's 50 ms sampling step; measured as a rate, not a defect
    // of the accept decision (tests/VERIFY.md). Every accepted block must still pass checks 1 to 3.
    res.accepted.push({ kind: b.kind, w: r.windowMs, topKind: top.kind, chain: chain.length, ms: Math.round(ms), jitterTried: jt, jitterFailed: jf });
    if (problems.length) res.badAccepts.push({ why: problems.join('; '), p, w: r.windowMs, chain: chain.length });
    // stack it with some probability, restart the chain when it gets long
    if (R() < 0.35) { chain.push(stored[stored.length - 1]); pushPlaced(tower, b, r.sol, 'fuzz', chain.length); res.chainMax = Math.max(res.chainMax, chain.length); }
    if (chain.length >= MAX_CHAIN && R() < 0.5) { tower = fresh(); chain = []; }
  }
  return res;
}

if (!isMainThread) {
  parentPort.on('message', (job) => { if (job === null) process.exit(0); parentPort.postMessage(fuzzTower(job)); });
} else {
  const N = Number(process.argv[2] || 3000), NW = Number(process.argv[3] || 4), OUT = process.argv[4] || '/tmp/omb-verify-fuzz.json';
  // split into jobs of ~100 placements, cycling through the towers
  const jobs = []; let left = N, j = 0;
  while (left > 0) { const c = Math.min(100, left); const t = TOWERS[j % TOWERS.length]; jobs.push({ ...t, count: c, rngSeed: 1000 + j }); left -= c; j++; }
  const results = []; const t0 = Date.now();
  await new Promise((resolve) => {
    let next = 0, live = 0; const self = fileURLToPath(import.meta.url);
    for (let w = 0; w < NW; w++) {
      const wk = new Worker(self); live++;
      const feed = () => wk.postMessage(next < jobs.length ? jobs[next++] : null);
      wk.on('message', (r) => { results.push(r); console.log(`... job ${results.length}/${jobs.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); feed(); });
      wk.on('exit', () => { if (--live === 0) resolve(); });
      wk.on('error', (e) => console.error('worker error', e));
      feed();
    }
  });
  const sum = (f) => results.reduce((a, r) => a + f(r), 0);
  const byCode = {}; for (const r of results) for (const [k, v] of Object.entries(r.byCode)) byCode[k] = (byCode[k] || 0) + v;
  const acc = results.flatMap((r) => r.accepted), orc = results.flatMap((r) => r.oracle), refR = results.flatMap((r) => r.refusedReach);
  const q = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1) + 0.5)]; };
  const accByKind = {}; for (const a of acc) { const k = accByKind[a.kind] || (accByKind[a.kind] = { n: 0, ws: [] }); k.n++; k.ws.push(a.w); }
  const S = {
    placements: sum((r) => r.tried), tamperedTried: sum((r) => r.tamper.tried), tamperedRefused: sum((r) => r.tamper.refused),
    offPanelTried: sum((r) => r.rule2.tried), offPanelRefusedByRule2: sum((r) => r.rule2.refused), byCode,
    accepted: acc.length, acceptedFromMovingTop: acc.filter((a) => !['still', 'rest'].includes(a.topKind)).length, acceptedOnPlacedChain: acc.filter((a) => a.chain > 0).length,
    longestChain: Math.max(...results.map((r) => r.chainMax)),
    acceptedByKind: Object.fromEntries(Object.entries(accByKind).map(([k, v]) => [k, { n: v.n, wMin: Math.min(...v.ws), wMedian: q(v.ws, 0.5), timed: v.ws.filter((w) => w < FULL_WINDOW).length }])),
    acceptedChecks: { runnerThroughStepRun: acc.length, jitterTakeoffs: sum((r) => r.accepted.reduce((a, x) => a + x.jitterTried, 0)), jitterMissed: sum((r) => r.accepted.reduce((a, x) => a + x.jitterFailed, 0)) },
    badAccepts: results.flatMap((r) => r.badAccepts).slice(0, 30), badAcceptCount: sum((r) => r.badAccepts.length),
    reachRefusals: refR.length,
    oracle: { checked: orc.length, perfectPlayerCouldMakeIt: orc.filter((o) => o.oracleMs > 0).length,
      perfectPlayerWindowOver350: orc.filter((o) => o.oracleMs >= 350).length,
      unreachableButPerfectOk: orc.filter((o) => o.code === 'unreachable' && o.oracleMs > 0).length,
      tightPerfectMedianMs: q(orc.filter((o) => o.code === 'tight').map((o) => o.oracleMs), 0.5),
      examples: orc.filter((o) => o.oracleMs >= 350).slice(0, 8) },
    validateMs: { median: q(acc.map((a) => a.ms), 0.5), max: Math.max(...acc.map((a) => a.ms)) },
    wallSeconds: Math.round((Date.now() - t0) / 1000),
  };
  fs.writeFileSync(OUT, JSON.stringify({ summary: S, results }));
  console.log(JSON.stringify(S, null, 1));
  const jitterRate = S.acceptedChecks.jitterMissed / Math.max(1, S.acceptedChecks.jitterTakeoffs);
  S.acceptedChecks.jitterMissRate = +jitterRate.toFixed(5);
  S.acceptedChecks.jitterMisses = results.flatMap((r) => r.accepted.filter((a) => a.jitterFailed).map((a) => ({ tower: r.tower, kind: a.kind, w: a.w, topKind: a.topKind })));
  const bad = S.badAcceptCount + (S.offPanelTried - S.offPanelRefusedByRule2) + (S.tamperedTried - S.tamperedRefused) + (jitterRate > 0.001 ? 1 : 0);
  console.log(`\n${bad ? 'FAIL' : 'PASS'} ${S.placements + S.tamperedTried} placements: ${S.accepted} accepted (all reached by the runner: ${S.badAcceptCount === 0}), ${S.reachRefusals} refused as unreachable/tight, ${S.offPanelRefusedByRule2}/${S.offPanelTried} off-panel and ${S.tamperedRefused}/${S.tamperedTried} tampered refused`);
  process.exit(bad ? 1 : 0);
}
