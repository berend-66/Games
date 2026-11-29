// Tower generator (DESIGN.md 9.1). Deterministic from a 32-bit seed. Every route jump is measured
// by the solver and must clear a difficulty-dependent timing window; the finished tower is then
// climbed end to end by the simulated runner through the real game loop.

import { CFG } from '../config.js';
import { subStream } from './rng.js';
import { isMoving, everOverlap, clearanceOk } from './blocks.js';
import { jumpWindow, jumpIdxs, wMin, wMax } from './solver.js';
import { walkMelody } from './melody.js';
import { proveTower } from './runner.js';
import { nightTicksFor } from './scoring.js';

const W = CFG.world, T = CFG.tower, SV = CFG.solver;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const TOTAL = T.sections.reduce((a, b) => a + b, 0);    // 45 route blocks

function drawKind(R, odds) {
  let x = R();
  for (let k = 0; k < odds.length; k++) { x -= odds[k]; if (x <= 0 && odds[k] > 0) return T.kinds[k]; }
  for (let k = odds.length - 1; k >= 0; k--) if (odds[k] > 0) return T.kinds[k];
  return 'still';
}
// Blocks are yawed so that local x runs along the route (tangent) and local z points at the Needle.
// A rotor is spaced along its LONG half so that it is only in reach end-on (it turns a quarter per period).
const alongHalf = (b) => (b.kind === 'rotor' ? b.hz : b.hx);
const routeYaw = (theta, dir) => theta + dir * Math.PI / 2;

export function towerIdForSeed(seed) { return 'seed-' + (seed >>> 0).toString(36); }

function polar(theta, r) { return [Math.cos(theta) * r, Math.sin(theta) * r]; }

// Repair: if a layout cannot be completed or proven, the same seed is laid out again with a salted
// random stream (deterministic, so every player still gets the same tower for a seed). Never needed
// in the 500-tower verification run (tests/VERIFY.md); it exists so a daily tower can never fail to appear.
export const LAYOUT_ATTEMPTS = 4;
// opts.sections: a shorter plan (e.g. the first climb's [6, 6]); its difficulty follows the bottom
// of a full tower, because a slot's difficulty d is measured against the full 45-block tower.
export function* generateTowerSteps(seed, id, opts = {}) {
  let lastErr = null;
  const sections = opts.sections || T.sections;
  if (!Array.isArray(sections) || !sections.length || sections.length > T.sections.length || sections.some((n) => !(n >= 2 && n <= 12))) throw new Error('bad sections plan');
  for (let salt = 0; salt < LAYOUT_ATTEMPTS; salt++) {
    try {
      if (opts.failFirst > salt) throw new Error(`tower ${seed >>> 0}: forced failure (test)`);
      const tower = yield* layoutSteps(seed, id, salt, sections);
      tower.layoutSalt = salt;
      if (salt > 0) tower.repairedFrom = String(lastErr && lastErr.message);
      return tower;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function* layoutSteps(seed, id, salt, SECTIONS) {
  const COUNT = SECTIONS.reduce((a, b) => a + b, 0);
  seed = seed >>> 0;
  const R = subStream(seed, salt ? 'layout#' + salt : 'layout');
  const dir = R() < 0.5 ? 1 : -1;
  let theta = R() * 2 * Math.PI, r = W.radiusStart;
  const blocks = [];
  const [sx, sz] = polar(theta, r);
  blocks.push({ id: 0, kind: 'rest', role: 'start', x: sx, y: W.startY, z: sz, hx: W.restHalf, hz: W.restHalf,
    yaw: routeYaw(theta, dir), depth: W.restDepth, section: 1, degree: 0, next: -1 });
  const route = [0], rests = [];
  const stats = { retries: 0, fallbacks: 0, clearance: 0, overlap: 0, restSide: 0, slots: [] };
  const used = new Set(['still']);
  let routePrev = 0, routePrevPrev = -1;
  const slotList = [];
  for (let s = 0; s < SECTIONS.length; s++) for (let j = 0; j < SECTIONS[s]; j++) slotList.push([s, j]);
  const sectionUsed = SECTIONS.map(() => new Set());
  const snaps = [];
  let backtracks = 0;
  stats.backtracks = 0;

  for (let slot = 0; slot < slotList.length;) {
    const [s, j] = slotList[slot];
    const odds = T.kindOdds[s];
    snaps[slot] = { theta, r, nBlocks: blocks.length, nRoute: route.length, nRests: rests.length, routePrev, routePrevPrev,
      used: new Set(used), sectionUsed: new Set(sectionUsed[s]), nStats: stats.slots.length };
    {
      const d = slot / (TOTAL - 1);
      const last = j === SECTIONS[s] - 1;
      const summit = last && s === SECTIONS.length - 1;
      const junction = last && !summit;
      const slotKind = last || slot === 0 ? 'still' : drawKind(R, odds);
      let ez = (!used.has(slotKind) && !sectionUsed[s].has(slotKind)) ? 0.2 : 0;
      let cl = 0, easy = 0, push = 0, shrinkA = 1;
      const prev = blocks[routePrev];
      let accepted = null;
      for (let tries = 0; tries < SV.maxTries && !accepted; tries++) {
        const kind = summit ? 'rest' : tries >= SV.fallbackFrom ? 'still' : slotKind;
        if (tries === SV.fallbackFrom && slotKind !== 'still') stats.fallbacks++;
        const e = clamp(ez, -0.5, 0.9);
        const b = { kind, role: summit ? 'summit' : 'route', section: s + 1, slot, d };
        b.depth = cl > 0 ? 1.4 : lerp(1.4, 2.6, R());
        const half = lerp(1.2, 0.8, d) + 0.2 * R();
        b.hx = b.hz = half;
        if (kind === 'rotor') { b.hx = T.rotorHalf[0]; b.hz = T.rotorHalf[1]; }
        if (kind === 'breather') { b.hx = b.hz = T.breatherHalf; }
        if (junction) { b.hx = b.hz = W.junctionHalf; }
        if (summit) { b.hx = b.hz = W.restHalf; b.depth = W.restDepth; }
        const rise = Math.min(1.2, 0.15 * Math.max(0, cl - 1) +
          Math.max(0.2, lerp(0.55, 1.0, d) * (0.7 + 0.4 * R()) * (1 - Math.max(0, e))));
        // A sinker is a riser: `rise` is to its LOW top; its home top is out of reach when up.
        let D = 0;
        if (kind === 'sinker') D = Math.max(lerp(T.riserDrop[0], T.riserDrop[1], R()), T.riserHome - rise);
        const reach = T.reach[0] - T.reach[1] * rise;          // measured robust sprint reach (tests/verify-solver.js)
        let gap = clamp(reach * lerp(0.35, 0.85, d) * (0.9 + 0.15 * R()) * (1 - e), 0.8, reach - 0.1) + push;
        // Rotor: side-on its near end is (hz - hx) farther away; make that out of reach.
        if (kind === 'rotor') gap = Math.max(gap, Math.min(reach - 0.1, reach - (T.rotorHalf[1] - T.rotorHalf[0]) + T.rotorSideMargin));
        const nr = clamp(r + (2 * R() - 1) * W.radiusStep, W.radiusMin, W.radiusMax);
        const along = alongHalf(prev) + gap + alongHalf(b);
        const nth = theta + dir * along / ((r + nr) / 2);
        [b.x, b.z] = polar(nth, nr);
        b.y = prev.y + rise + D; b.yaw = routeYaw(nth, dir);
        if (kind === 'sinker') b.D = D;
        if (isMoving(b)) {
          b.P = kind === 'rotor' ? (R() < 0.5 ? 2 : 4) : [2, 4, 4, 8][Math.floor(R() * 4)];
          b.o = Math.floor(R() * b.P) + (d > 0.6 && R() < 0.4 ? 0.5 : 0);
          if (kind === 'slider') {
            const k = Math.floor(R() * 3);
            const ang = k === 0 ? nth : k === 1 ? nth + Math.PI / 2 : R() * 2 * Math.PI;
            b.ax = Math.cos(ang); b.az = Math.sin(ang);
            b.A = Math.min(5, lerp(1.5, 0.75 * b.P, R() * lerp(0.4, 1, d)) * (1 - e)) * shrinkA;
            b.A = Math.max(0.6, b.A);
          }
        }
        // Consecutive blocks must never touch (my addition to DESIGN.md: sliders and rotors sweep).
        if (everOverlap(prev, b, W.overlapPad)) { stats.overlap++; push += 0.35; shrinkA *= 0.8; stats.retries++; continue; }
        // Rule C: headroom against every earlier block except the previous one.
        let bad = false;
        for (let k = 0; k < blocks.length && !bad; k++) if (k !== routePrev && !clearanceOk(blocks[k], b)) bad = true;
        let rest = null;
        if (!bad && junction) {
          for (const side of [-1, 1]) {
            const [rx, rz] = polar(nth, nr + side * (W.junctionHalf + W.restGap + W.restHalf));
            const cand = { kind: 'rest', role: 'rest', x: rx, y: b.y, z: rz, hx: W.restHalf, hz: W.restHalf,
              yaw: routeYaw(nth, dir), depth: W.restDepth, section: s + 1, degree: 0, next: -1 };
            let ok = true;
            for (let k = 0; k < blocks.length && ok; k++) if (!clearanceOk(blocks[k], cand)) ok = false;
            if (ok) { rest = cand; if (side > 0) stats.restSide++; break; }
          }
          if (!rest) bad = true;
        }
        if (bad) { stats.clearance++; cl++; stats.retries++; continue; }
        // Measure the jump into b.
        const bi = blocks.length;
        b.id = bi; blocks.push(b);
        let ri = -1;
        if (rest) { ri = bi + 1; rest.id = ri; blocks.push(rest); }
        const idxs = jumpIdxs(blocks, routePrev, bi, routePrevPrev, blocks.length);
        const moving = isMoving(b) || isMoving(prev);
        const need = moving ? wMin(d) : 1;
        const res = jumpWindow(blocks, routePrev, bi, idxs, moving ? wMin(d) : Infinity);
        const tooEasy = isMoving(b) && res.w > wMax(d) && easy < SV.maxEasyRerolls;
        let okRest = true;
        if (res.w >= need && !tooEasy && rest) {
          const ia = jumpIdxs(blocks, bi, ri, routePrev, blocks.length);
          const go = jumpWindow(blocks, bi, ri, ia, SV.restMinWindow);
          const back = jumpWindow(blocks, ri, bi, ia, SV.restMinWindow);
          okRest = go.w >= SV.restMinWindow && back.w >= SV.restMinWindow;
          if (okRest) { rest.sol = { w: go.w, policy: go.policy, good: go.good }; rest.backSol = { w: back.w, policy: back.policy, good: back.good }; }
        }
        if (res.w < need || !okRest) {
          blocks.length = bi; ez += 0.08; stats.retries++; continue;
        }
        if (tooEasy) { blocks.length = bi; ez -= SV.easyStep; easy++; stats.retries++; continue; }
        b.sol = { w: res.w, policy: res.policy, good: res.good, need: wMin(d) };
        accepted = b;
        if (rest) { rest.junctionOf = bi; b.restOf = ri; rests.push(ri); }
        theta = nth; r = nr;
      }
      if (!accepted) {
        // Backtrack: throw away the previous slot and lay it out again (the random stream moves on,
        // so it comes out differently). Deterministic for a given seed.
        if (slot > 1 && backtracks < 12) {
          backtracks++; stats.backtracks++;
          slot--;
          const sn = snaps[slot];
          theta = sn.theta; r = sn.r; blocks.length = sn.nBlocks; route.length = sn.nRoute; rests.length = sn.nRests;
          routePrev = sn.routePrev; routePrevPrev = sn.routePrevPrev;
          used.clear(); for (const k of sn.used) used.add(k);
          sectionUsed[slotList[slot][0]] = new Set(sn.sectionUsed);
          stats.slots.length = sn.nStats;
          blocks[routePrev].next = -1;
                    continue;
        }
        throw new Error(`tower ${seed}: could not place route slot ${slot}`);
      }
      if (accepted.kind !== 'still' && accepted.kind !== 'rest') sectionUsed[s].add(accepted.kind);
      used.add(slotKind);
      stats.slots.push({ kind: accepted.kind, w: accepted.sol.w });
      blocks[routePrev].next = accepted.id;
      routePrevPrev = routePrev; routePrev = accepted.id;
      route.push(accepted.id);
      slot++;
      yield { progress: 0.9 * slot / COUNT };
    }
  }
  // Melody: one fixed note per route block.
  const degrees = walkMelody(subStream(seed, 'melody'), SECTIONS, T.melodyBase);
  for (let i = 1; i < route.length; i++) blocks[route[i]].degree = degrees[i - 1];
  blocks[route[route.length - 1]].next = -1;
  const summitId = route[route.length - 1];
  const tower = {
    v: 1, generatorVersion: T.generatorVersion, seed, id: id || towerIdForSeed(seed), blocks, route,
    sections: SECTIONS.slice(),
    generatedRouteLength: route.length, rests, startId: 0, summitId, topId: summitId,
    parTicks: 0, nightTicks: CFG.scoring.nightMaxSeconds * CFG.tick.hz, placedCount: 0, stats,
  };
  yield { progress: 0.92 };
  const proof = proveTower(tower);
  if (!proof.ok) throw new Error(`tower ${seed}: runner failed at block ${proof.failedAt}`);
  tower.parTicks = proof.parTicks;
  tower.baseParTicks = proof.parTicks;
  tower.nightTicks = nightTicksFor(proof.parTicks);
  tower.launches = proof.launches;
  yield { progress: 1 };
  return tower;
}

export function generateTower(seed, id, opts) {
  const it = generateTowerSteps(seed, id, opts);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

// Serialise for the local cache: good[] sweeps become '0'/'1' strings.
export function towerToJSON(tower) {
  const enc = (sol) => sol && { ...sol, good: sol.good ? Array.from(sol.good).join('') : null };
  return JSON.stringify({
    ...tower, launches: undefined,
    blocks: tower.blocks.filter((b) => b.role !== 'placed').map((b) => ({ ...b, sol: enc(b.sol), backSol: enc(b.backSol) })),
    route: tower.route.slice(0, tower.generatedRouteLength), placedCount: 0, topId: tower.summitId,
    parTicks: tower.baseParTicks, nightTicks: nightTicksFor(tower.baseParTicks),
  });
}
// Serialise a tower WITH its placed blocks (for handing a re-validated tower between threads and for
// the in-memory cache). towerFromJSON reads both forms.
export function towerToFullJSON(tower) {
  const enc = (sol) => sol && { ...sol, good: sol.good ? Array.from(sol.good).join('') : null };
  return JSON.stringify({ ...tower, launches: undefined, blocks: tower.blocks.map((b) => ({ ...b, sol: enc(b.sol), backSol: enc(b.backSol) })) });
}
export function towerFromJSON(str) {
  const t = JSON.parse(str);
  const dec = (sol) => sol && { ...sol, good: typeof sol.good === 'string' ? Uint8Array.from(sol.good, (c) => (c === '1' ? 1 : 0)) : null };
  for (const b of t.blocks) { b.sol = dec(b.sol); b.backSol = dec(b.backSol); }
  return t;
}
