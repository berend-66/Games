// Block motion: an analytic, exactly periodic function of the integer tick (DESIGN.md 2.4).
// Times are handled in half-ticks so that half-beat offsets stay integral and pose(b, t)
// is bit-identical to pose(b, t + 600) for every kind.

import { CFG } from '../config.js';

const TPB = CFG.tick.perBeat;          // 75 ticks per beat
const HALF_TPB = TPB * 2;              // 150 half-ticks per beat

export const ease = (x) => x * x * (3 - 2 * x);
export const prof = (u) => (u < 0.25 ? ease(4 * u) : u < 0.5 ? 1 : u < 0.75 ? 1 - ease(4 * (u - 0.5)) : 0);

export function isMoving(b) { return b.kind !== 'still' && b.kind !== 'rest'; }

// Phase of a moving block: u in [0,1) within its period, n = period count (integer).
export function phase(b, tick) {
  const periodH = HALF_TPB * b.P;
  const h = 2 * tick - Math.round(HALF_TPB * b.o);
  const m = ((h % periodH) + periodH) % periodH;
  return { u: m / periodH, n: Math.floor(h / periodH) };
}

// phase(b, tick).u without the object (the renderer calls it for every moving block every frame).
export function phaseU(b, tick) {
  const periodH = HALF_TPB * b.P;
  const h = 2 * tick - Math.round(HALF_TPB * b.o);
  return (((h % periodH) + periodH) % periodH) / periodH;
}

export function pose(b, tick, out) {
  const o = out || {};
  o.x = b.x; o.y = b.y; o.z = b.z; o.hx = b.hx; o.hz = b.hz; o.yaw = b.yaw || 0; o.depth = b.depth;
  if (b.kind === 'still' || b.kind === 'rest') return o;
  const periodH = HALF_TPB * b.P;
  const h = 2 * tick - Math.round(HALF_TPB * b.o);
  const m = ((h % periodH) + periodH) % periodH;
  const u = m / periodH;
  switch (b.kind) {
    case 'slider': { const s = (prof(u) - 0.5) * b.A; o.x += b.ax * s; o.z += b.az * s; break; }
    case 'sinker': o.y -= b.D * prof(u); break;
    case 'rotor': {
      // The plank is symmetric under a half turn, so the period count is taken mod 2: this keeps
      // the pose exactly periodic over the 8-beat cycle without changing the occupied rectangle.
      const n = Math.floor(h / periodH) & 1;
      o.yaw += (Math.PI / 2) * (n + ease(Math.min(1, 4 * u)));
      break;
    }
    case 'breather': { const k = 1 - (1 - CFG.tower.breatherCore) * prof(u); o.hx *= k; o.hz *= k; break; }
  }
  return o;
}

// Rotate (x - p.x, z - p.z) by -p.yaw.
export function toLocal(p, x, z) {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const dx = x - p.x, dz = z - p.z;
  return [dx * c + dz * s, -dx * s + dz * c];
}
// Rotate by +p.yaw and add (p.x, p.z).
export function toWorld(p, lx, lz) {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return [p.x + lx * c - lz * s, p.z + lx * s + lz * c];
}

export function sweptRadius(b) {
  let r = Math.hypot(b.hx, b.hz) + (b.kind === 'slider' ? (b.A || 0) / 2 : 0);
  return r;
}
export function lowestTop(b) { return b.y - (b.kind === 'sinker' ? b.D || 0 : 0); }
export function lowestBottom(b) { return lowestTop(b) - b.depth; }

// Oriented-rectangle overlap test (separating axes), each rectangle grown by pad.
function corners(p, pad) {
  const hx = p.hx + pad, hz = p.hz + pad, out = [];
  for (const [a, b] of [[hx, hz], [-hx, hz], [-hx, -hz], [hx, -hz]]) out.push(toWorld(p, a, b));
  return out;
}
export function rectsOverlap(p, q, pad = 0) {
  const A = corners(p, pad / 2), B = corners(q, pad / 2);
  for (const r of [p, q]) {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    for (const [ax, az] of [[c, s], [-s, c]]) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of A) { const d = x * ax + z * az; if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const [x, z] of B) { const d = x * ax + z * az; if (d < b0) b0 = d; if (d > b1) b1 = d; }
      if (a1 < b0 || b1 < a0) return false;
    }
  }
  return true;
}

// Do two blocks ever come within `pad` metres of each other horizontally over the cycle?
export function everOverlap(a, b, pad) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > sweptRadius(a) + sweptRadius(b) + pad) return false;
  const cyc = CFG.tick.perBeat * CFG.tick.cycleBeats;
  const step = isMoving(a) || isMoving(b) ? 3 : cyc;
  const pa = {}, pb = {};
  for (let t = 0; t < cyc; t += step) {
    if (rectsOverlap(pose(a, t, pa), pose(b, t, pb), pad)) return true;
  }
  return false;
}

// Rule C of DESIGN.md 9.1: blocks whose swept footprints are near each other need vertical air.
export function clearanceOk(a, b) {
  const W = CFG.world;
  if (Math.hypot(a.x - b.x, a.z - b.z) >= sweptRadius(a) + sweptRadius(b) + W.clearancePad) return true;
  const [lo, hi] = a.y <= b.y ? [a, b] : [b, a];
  return lowestBottom(hi) - lo.y >= W.clearance;
}

// Footprint shape used by the collision code at full size (for rendering and solvers).
export function fullHalf(b) { return [b.hx, b.hz]; }
