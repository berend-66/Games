// ONE MORE BLOCK: placing a new block on top of a tower (DESIGN.md 2.8, 9.3).
// Every refusal message is the exact text from the design.

import { CFG } from '../config.js';
import { isMoving, everOverlap, clearanceOk, pose } from './blocks.js';
import { jumpWindow, jumpIdxs, FULL_WINDOW } from './solver.js';
import { nearBlocks } from './physics.js';
import { placedDegree } from './melody.js';
import { proveTower } from './runner.js';
import { nightTicksFor } from './scoring.js';

const PL = CFG.placement, T = CFG.tower, SV = CFG.solver, W = CFG.world;
export const LIMITS = PL;
export const KINDS = ['still', 'slider', 'sinker', 'breather', 'rotor'];

export const MESSAGES = {
  limit: 'This tower is finished - it already carries 64 added blocks.',
  range: 'Out of range - keep the gap 1 to 4.5 m and the rise 0.3 to 1.2 m.',
  clearance: 'Too close to the tower - it needs 3.4 m of clear air.',
  touch: 'Too close to the block you stand on - move it farther out.',
  unreachable: 'No jump lands there - bring it closer or lower.',
  tight: (w) => `Too tight - the timing window is ${w} ms and it must be at least 350 ms.`,
  blocks: 'It would block the jump before it.',
  name: 'Sign it with 1 to 16 letters or digits.',
};

const EPS = 1e-6;
const onGrid = (v, min, step) => Math.abs((v - min) / step - Math.round((v - min) / step)) < 1e-4;
const inSet = (v, set) => set.some((x) => Math.abs(x - v) < 1e-6);

export function sanitizeName(name) {
  const n = String(name == null ? '' : name).trim();
  if (n.length < 1 || n.length > PL.nameMax) return null;
  if (!/^[A-Za-z0-9 _-]+$/.test(n)) return null;
  return n;
}

export function defaultParams(top, dir = 0) {
  return { dir, gap: PL.gapDefault, rise: 0.6, kind: 'still', size: 1.0, P: 4, o: 0, A: 2.5, axis: 'across', D: 1.2 };
}

// How far a block's swept footprint reaches from its base centre in direction (cx, cz), over the cycle.
const CYC = CFG.tick.perBeat * CFG.tick.cycleBeats;
const PX = {};
function sweptSupport(b, cx, cz) {
  const step = isMoving(b) ? 3 : CYC;
  let best = -Infinity;
  for (let t = 0; t < CYC; t += step) {
    const p = pose(b, t, PX);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const v = (p.x - b.x) * cx + (p.z - b.z) * cz + Math.abs(p.hx * (c * cx + s * cz)) + Math.abs(p.hz * (-s * cx + c * cz));
    if (v > best) best = v;
  }
  return best;
}
// Centre distance for an edge-to-edge gap (a block placed at the origin with yaw = dir).
function centreDistance(top, nb, dir, gap) {
  const cx = Math.cos(dir), cz = Math.sin(dir);
  return sweptSupport(top, cx, cz) + gap + sweptSupport({ ...nb, x: 0, z: 0 }, -cx, -cz);
}

export function periodsFor(kind) { return kind === 'rotor' ? PL.rotorPeriods : PL.periods; }
export function travelsFor(P) { return PL.travels.filter((a) => a <= 0.75 * P + EPS); }

// Builds the block from the panel's parameters (without validating them).
export function makeBlock(top, p) {
  const b = {
    kind: p.kind, role: 'placed', x: 0, z: 0, y: top.y + p.rise,
    yaw: p.dir, depth: PL.depth, hx: p.size, hz: p.size, section: 7,
  };
  if (p.kind === 'breather') b.hx = b.hz = T.breatherHalf;
  if (p.kind === 'rotor') { b.hx = T.rotorHalf[0]; b.hz = T.rotorHalf[1]; }
  if (isMoving(b)) { b.P = p.P; b.o = p.o; }
  if (p.kind === 'slider') {
    const a = p.axis === 'along' ? p.dir : p.dir + Math.PI / 2;
    b.ax = Math.cos(a); b.az = Math.sin(a); b.A = p.A;
  }
  if (p.kind === 'sinker') b.D = p.D;
  const dist = p.gap != null ? centreDistance(top, b, p.dir, p.gap) : p.dist;   // p.dist: legacy callers
  b.x = top.x + dist * Math.cos(p.dir); b.z = top.z + dist * Math.sin(p.dir);
  return b;
}

// Cheap sanity check of the motion fields before they are used to sweep the block.
function inSetShape(b) {
  if (!isMoving(b)) return true;
  if (!inSet(b.P, periodsFor(b.kind)) || !Number.isInteger(b.o)) return false;
  if (b.kind === 'slider' && !(isFinite(b.A) && isFinite(b.ax) && isFinite(b.az))) return false;
  if (b.kind === 'sinker' && !isFinite(b.D)) return false;
  return true;
}

// Rule 2 for an already-built (possibly untrusted) block. legacy: a v1 block, whose distance was
// centre to centre (2.5 to 7 m) instead of the edge-to-edge gap.
function inRange(top, b, legacy = false) {
  if (!KINDS.includes(b.kind)) return false;
  for (const k of ['x', 'y', 'z', 'hx', 'hz', 'yaw', 'depth']) if (typeof b[k] !== 'number' || !isFinite(b[k])) return false;
  const dist = Math.hypot(b.x - top.x, b.z - top.z), rise = b.y - top.y;
  const dir = Math.atan2(b.z - top.z, b.x - top.x);
  if (rise < PL.riseMin - EPS || rise > PL.riseMax + EPS || !onGrid(rise, PL.riseMin, PL.riseStep)) return false;
  if (Math.abs(b.depth - PL.depth) > EPS) return false;
  if (legacy) {
    if (dist < PL.distMin - EPS || dist > PL.distMax + EPS || !onGrid(dist, PL.distMin, PL.distStep)) return false;
  } else if (!inSetShape(b)) return false;
  else {
    const gap = dist - (centreDistance(top, b, dir, 0));
    if (gap < PL.gapMin - EPS || gap > PL.gapMax + EPS || !onGrid(gap, PL.gapMin, PL.gapStep)) return false;
  }
  const dyaw = Math.atan2(Math.sin(b.yaw - dir), Math.cos(b.yaw - dir));
  if (Math.abs(dyaw) > 1e-3) return false;
  if (b.kind === 'breather') { if (Math.abs(b.hx - T.breatherHalf) > EPS || Math.abs(b.hz - T.breatherHalf) > EPS) return false; }
  else if (b.kind === 'rotor') { if (Math.abs(b.hx - T.rotorHalf[0]) > EPS || Math.abs(b.hz - T.rotorHalf[1]) > EPS) return false; }
  else if (!inSet(b.hx, PL.sizes) || Math.abs(b.hx - b.hz) > EPS) return false;
  if (isMoving(b)) {
    if (!inSet(b.P, periodsFor(b.kind))) return false;
    if (!Number.isInteger(b.o) || b.o < 0 || b.o > b.P - 1) return false;
  }
  if (b.kind === 'slider') {
    if (!inSet(b.A, travelsFor(b.P))) return false;
    if (typeof b.ax !== 'number' || typeof b.az !== 'number' || Math.abs(Math.hypot(b.ax, b.az) - 1) > 1e-3) return false;
    const along = Math.abs(b.ax * Math.cos(dir) + b.az * Math.sin(dir));
    if (along > 1e-3 && Math.abs(along - 1) > 1e-3) return false;
  }
  if (b.kind === 'sinker' && !inSet(b.D, PL.drops)) return false;
  return true;
}

function idxsFor(blocks, ia, ib, prevA) {
  const set = jumpIdxs(blocks, ia, ib, prevA);
  const a = blocks[ia], b = blocks[ib];
  for (const k of nearBlocks(blocks, a.x, a.y, a.z, PL.nearRadius, 8)) if (!set.includes(k)) set.push(k);
  for (const k of nearBlocks(blocks, b.x, b.y, b.z, PL.nearRadius, 8)) if (!set.includes(k)) set.push(k);
  return set;
}

function requirementFor(tower, topId) {
  const top = tower.blocks[topId];
  const prevId = tower.route[tower.route.indexOf(topId) - 1];
  const moving = isMoving(top) || isMoving(tower.blocks[prevId]);
  if (top.role === 'placed') return moving ? Math.max(SV.placedMinWindow, top.sol ? top.sol.need || 0 : 0) : 1;
  return moving ? (top.sol && top.sol.need) || SV.wMinTop : 1;
}

// Rule 6 on its own. In practice rules 3 (clearance) and the no-touch rule refuse any block close
// enough to matter first; this stays as a last line of defence for untrusted data.
export function blocksPreviousJump(tower, b) {
  const blocks = tower.blocks, topId = tower.topId;
  const ri = tower.route.indexOf(topId);
  const prevId = ri > 0 ? tower.route[ri - 1] : -1;
  if (prevId < 0) return false;
  const ext = blocks.concat([{ ...b, id: blocks.length }]);
  const ni = blocks.length;
  const ids = idxsFor(ext, prevId, topId, ri > 1 ? tower.route[ri - 2] : -1);
  if (!ids.includes(ni)) return false;
  const need = requirementFor(tower, topId);
  return jumpWindow(ext, prevId, topId, ids, need).w < need;
}

// Rules 1 to 3 and the no-touch rule: everything except the solver. Cheap.
export function geometryCheck(tower, b, legacy = false) {
  if (tower.placedCount >= PL.maxPlaced) return { ok: false, code: 'limit', message: MESSAGES.limit, windowMs: 0 };
  const topId = tower.topId, top = tower.blocks[topId];
  if (!inRange(top, b, legacy)) return { ok: false, code: 'range', message: MESSAGES.range, windowMs: 0 };
  const blocks = tower.blocks;
  for (let k = 0; k < blocks.length; k++) {
    if (k === topId) continue;
    if (!clearanceOk(blocks[k], b)) return { ok: false, code: 'clearance', message: MESSAGES.clearance, windowMs: 0 };
  }
  if (everOverlap(top, b, W.overlapPad)) return { ok: false, code: 'touch', message: MESSAGES.touch, windowMs: 0 };
  return { ok: true };
}

// Rules 1 to 6 for a built block. On success also returns the block's proof `sol`.
export function validateBlock(tower, b, legacy = false) {
  const g = geometryCheck(tower, b, legacy);
  if (!g.ok) return g;
  const blocks = tower.blocks, topId = tower.topId;
  // Rules 4 and 5: jump from the old top onto the new block.
  const ext = blocks.concat([{ ...b, id: blocks.length }]);
  const ni = blocks.length;
  const ri = tower.route.indexOf(topId);
  const prevId = ri > 0 ? tower.route[ri - 1] : -1;
  const res = jumpWindow(ext, topId, ni, idxsFor(ext, topId, ni, prevId), SV.placedMinWindow);
  if (res.w <= 0) return { ok: false, code: 'unreachable', message: MESSAGES.unreachable, windowMs: 0 };
  if (res.w < SV.placedMinWindow) return { ok: false, code: 'tight', message: MESSAGES.tight(res.w), windowMs: res.w };
  // Rule 6: the jump into the old top must still work with the new block as an obstacle.
  if (blocksPreviousJump(tower, b)) return { ok: false, code: 'blocks', message: MESSAGES.blocks, windowMs: res.w };
  return { ok: true, code: 'ok', message: res.w >= FULL_WINDOW ? 'Reachable - any time' : `Reachable - ${res.w} ms window`,
    windowMs: res.w, sol: { w: res.w, policy: res.policy, good: res.good, need: SV.placedMinWindow } };
}

// "Nearest valid spot": when the panel's choice is refused, look for the nearest gap / rise that is
// accepted. Too far ('unreachable', 'tight'): bisect the gap down at the same rise, then the rise
// down. Too close ('clearance', 'touch', 'blocks'): step the gap outward. Cheap geometry is checked
// before every solver run; at most `budget` solver runs. Returns {gap, rise, windowMs} or null.
export function suggestPlacement(tower, params, code, budget = 8) {
  const top = tower.blocks[tower.topId];
  const grid = (lo, hi, step) => { const out = [], n = Math.round((hi - lo) / step); for (let i = 0; i <= n; i++) out.push(+(lo + i * step).toFixed(4)); return out; };
  const gaps = grid(PL.gapMin, PL.gapMax, PL.gapStep), rises = grid(PL.riseMin, PL.riseMax, PL.riseStep);
  const g0 = params.gap ?? PL.gapDefault, r0 = params.rise;
  let runs = 0;
  const test = (gap, rise) => {
    const b = makeBlock(top, { ...params, gap, rise });
    if (!geometryCheck(tower, b).ok) return null;
    if (runs >= budget) return null;
    runs++;
    const r = validateBlock(tower, b);
    return r.ok ? { gap, rise, windowMs: r.windowMs } : null;
  };
  // largest value in `list` (ascending) for which f succeeds, assuming success is monotone
  const bisect = (list, f) => {
    let lo = 0, hi = list.length - 1, best = null;
    while (lo <= hi && runs < budget) {
      const mid = (lo + hi) >> 1, r = f(list[mid]);
      if (r) { best = r; lo = mid + 1; } else hi = mid - 1;
    }
    return best;
  };
  if (code === 'unreachable' || code === 'tight') {
    const r = bisect(gaps.filter((g) => g < g0 - 1e-6), (g) => test(g, r0));
    if (r) return r;
    const lowRises = rises.filter((x) => x < r0 - 1e-6);
    return bisect(lowRises, (x) => test(g0, x))
      || test(PL.gapMin, PL.riseMin);
  }
  for (const g of gaps) if (g > g0 + 1e-6) { const r = test(g, r0); if (r) return r; if (runs >= budget) break; }
  return null;
}

export function validatePlacement(tower, params, name) {
  const b = makeBlock(tower.blocks[tower.topId], params);
  const r = validateBlock(tower, b);
  if (!r.ok) return { ...r, block: b };
  if (sanitizeName(name) === null) return { ok: false, code: 'name', message: MESSAGES.name, windowMs: r.windowMs, block: b };
  return { ...r, block: b };
}

// Adds a validated block to the tower (mutates it). `author` must already be sanitised.
export function pushPlaced(tower, b, sol, author, seq) {
  const id = tower.blocks.length;
  const blk = { ...b, id, role: 'placed', section: 7, author, seq, degree: placedDegree(author, seq), sol, next: -1 };
  tower.blocks[tower.topId].next = id;
  tower.blocks.push(blk);
  tower.route.push(id);
  tower.topId = id;
  tower.placedCount += 1;
  return blk;
}

// The storage form of a placed block (DESIGN.md 8.5 PlacedBlock).
export function toStored(b, seq, author, placedAt) {
  const o = { v: 2, seq, kind: b.kind, x: b.x, y: b.y, z: b.z, hx: b.hx, hz: b.hz, yaw: b.yaw, depth: b.depth, author, placedAt };
  if (isMoving(b)) { o.P = b.P; o.o = b.o; }
  if (b.kind === 'slider') { o.ax = b.ax; o.az = b.az; o.A = b.A; }
  if (b.kind === 'sinker') o.D = b.D;
  return o;
}

function fromStored(s) {
  const b = { kind: s.kind, role: 'placed', x: +s.x, y: +s.y, z: +s.z, hx: +s.hx, hz: +s.hz, yaw: +s.yaw, depth: +s.depth, section: 7 };
  if (s.kind !== 'still') { b.P = +s.P; b.o = +s.o; }
  if (s.kind === 'slider') { b.ax = +s.ax; b.az = +s.az; b.A = +s.A; }
  if (s.kind === 'sinker') b.D = +s.D;
  return b;
}

// Re-validates untrusted stored blocks in order and appends the valid prefix (mutates tower).
export function appendPlaced(tower, stored, opts = {}) {
  const accepted = [], dropped = [];
  const list = (stored || []).slice().sort((a, b) => (a && b ? a.seq - b.seq : 0));
  let bad = false;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (bad) { dropped.push({ block: s, reason: 'after an invalid block' }); continue; }
    const author = s ? sanitizeName(s.author) : null;
    if (!s || s.seq !== tower.placedCount + 1 || author === null) { bad = true; dropped.push({ block: s, reason: 'bad seq or author' }); continue; }
    const b = fromStored(s);
    const r = validateBlock(tower, b, s.v === 1);
    if (!r.ok) { bad = true; dropped.push({ block: s, reason: r.code }); continue; }
    pushPlaced(tower, b, r.sol, author, s.seq);
    accepted.push(s);
  }
  if (accepted.length && opts.prove !== false) reprove(tower, accepted, dropped);
  return { tower, accepted, dropped };
}

// Re-runs the end-to-end proof with the placed blocks; truncates at the first block the runner
// cannot reach (should not happen: every placed jump already has a >= 350 ms window).
export function reprove(tower, accepted = [], dropped = []) {
  for (;;) {
    const proof = proveTower(tower);
    if (proof.ok) {
      tower.parTicks = proof.parTicks; tower.nightTicks = nightTicksFor(tower.baseParTicks || proof.parTicks, tower.placedCount);
      tower.launches = proof.launches;
      return proof;
    }
    const at = tower.blocks.findIndex((b) => b.id === proof.failedAt);
    if (at < 0 || tower.blocks[at].role !== 'placed') return proof;
    const cut = tower.blocks.splice(at);
    tower.route = tower.route.filter((id) => id < at);
    tower.topId = tower.route[tower.route.length - 1];
    tower.blocks[tower.topId].next = -1;
    tower.placedCount = tower.blocks.filter((b) => b.role === 'placed').length;
    for (const c of cut) { dropped.push({ block: c, reason: 'runner' }); const i = accepted.findIndex((s) => s.seq === c.seq); if (i >= 0) accepted.splice(i, 1); }
  }
}
