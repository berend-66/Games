import { makeGrid } from './hex.js';
import { mulberry32 } from './rng.js';
import { CONFIG } from './config.js';

// DESIGN 9.1. Returns { radius, elev, caps, beacons, beds, shape, attempt }.
// elev has one entry per grid index; invalid cells are -1.
export function generateMap(seed0, radius = 6) {
  const g = makeGrid(radius);
  const O = g.index(0, 0);
  const ring5 = g.ring(O, 5);
  for (let attempt = 0; attempt < 200; attempt++) {
    const rnd = mulberry32((seed0 + 7919 * attempt) >>> 0);
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const c1 = pick(ring5), c2 = g.mirror(c1);
    const flank = g.cells.filter((i) => Math.abs(g.dist(i, c1) - g.dist(i, c2)) <= 1 && g.dist(i, O) >= 4 && g.dist(i, O) <= 5 && g.dist(i, c1) >= 5);
    if (!flank.length) continue;
    const s1 = pick(flank), s2 = g.mirror(s1);
    const homes = g.cells.filter((i) => g.dist(i, c1) === 3 && g.dist(i, O) >= 5 && g.dist(i, s1) >= 4 && g.dist(i, s2) >= 4);
    if (!homes.length) continue;
    const h1 = pick(homes), h2 = g.mirror(h1);
    const el = new Array(g.N).fill(-1);
    for (const i of g.cells) el[i] = 0;
    const raise = (i, v) => { if (v > el[i]) el[i] = v; const m = g.mirror(i); if (v > el[m]) el[m] = v; };
    for (const i of g.cells) {
      const x = rnd(), y = rnd(), z = rnd(), w = rnd();
      const d = g.dist(i, c1);
      if (d === 0) raise(i, 5); else if (d === 1) raise(i, 4); else if (d === 2) raise(i, x < 0.7 ? 3 : 2);
      else if (d === 3) raise(i, x < 0.25 ? 2 : x < 0.45 ? 1 : 0);
      const dh = g.dist(i, h1);
      if (dh === 0) raise(i, 5); else if (dh === 1) raise(i, y < 0.4 ? 3 : y < 0.8 ? 2 : 1);
      const ds = g.dist(i, s1);
      if (ds === 0) raise(i, 5); else if (ds === 1) raise(i, z < 0.5 ? 3 : 2); else if (ds === 2 && z < 0.3) raise(i, 1);
      const dc = g.dist(i, O);
      if (dc === 0) raise(i, 5); else if (dc === 1) raise(i, w < 0.4 ? 4 : 3); else if (dc === 2) { if (w < 0.3) raise(i, 2); else if (w < 0.55) raise(i, 1); }
    }
    const bar = (a, b) => { for (const i of g.line(a, b)) raise(i, rnd() < 0.15 ? 2 : 1); };
    bar(c1, O);
    const shape = rnd() < 0.5 ? 'star' : 'ring';
    bar(s1, O);
    if (shape === 'ring') bar(c1, s1);
    for (const i of [c1, c2, h1, h2, s1, s2, O]) el[i] = 5;
    const cand = g.cells.filter((i) => el[i] === 1 && g.dist(i, c1) < g.dist(i, c2) && g.dist(i, c1) >= 3);
    const beds = [];
    for (let k = 0; k < 40 && beds.length < 6 && cand.length; k++) {
      const b = pick(cand);
      if (beds.every((x) => g.dist(x, b) >= 2)) { beds.push(b, g.mirror(b)); }
    }
    if (beds.length < 6) continue;
    const map = { radius, elev: el, caps: [c1, c2], beacons: [h1, h2, s1, s2, O], beds, shape, attempt };
    if (!validateMap(map)) continue;
    return map;
  }
  throw new Error('map generation failed for seed ' + seed0);
}

export function dryPath(map, level, a, b) {
  const g = makeGrid(map.radius), el = map.elev;
  if (el[a] <= level) return false;
  const seen = new Uint8Array(g.N); seen[a] = 1; const st = [a];
  while (st.length) {
    const x = st.pop(); if (x === b) return true;
    for (const n of g.nb[x]) if (!seen[n] && el[n] > level) { seen[n] = 1; st.push(n); }
  }
  return false;
}

export const dryCount = (map, level) => makeGrid(map.radius).cells.filter((i) => map.elev[i] > level).length;

export function validateMap(map) {
  const g = makeGrid(map.radius), el = map.elev;
  const [c1, c2] = map.caps; const [h1, , s1, s2, O] = map.beacons;
  if (!dryPath(map, 0, c1, c2) || !dryPath(map, 0, c1, s1) || !dryPath(map, 0, c1, s2) || !dryPath(map, 0, c1, h1)) return false;
  if (dryPath(map, 2, c1, c2) || dryPath(map, 2, c1, O)) return false;
  const home = g.within(c1, 2);
  if (home.filter((i) => el[i] >= 3).length < 8) return false;
  if (!home.some((i) => el[i] >= 2 && g.nb[i].some((n) => el[n] === 0))) return false;
  const d0 = dryCount(map, 0);
  if (d0 < 50 || d0 > 84) return false;
  // fairness (tests/fairness.mjs): when a Warden needs 4+ rounds to reach the centre Crag, the first player
  // won 82% of mirrored AI games (60% otherwise), so such maps are rejected.
  if (tideEta(map, c1, O, CONFIG.units.warden.move) > 3) return false;
  return true;
}

// Tide-time ETA on an empty board (no units, no towers): the earliest round (1-based) in which a unit with the
// given move, standing on `from` at the start of round 1, can stand on `to`, moving only over hexes dry at each
// round's level and ending every round on a hex that stays dry at the next round's level. 99 = not by round 12.
export function tideEta(map, from, to, move, horizon = 12) {
  const g = makeGrid(map.radius), el = map.elev, cyc = CONFIG.baseCycle;
  const lv = (r) => cyc[(r - 1) % cyc.length];
  let cur = new Set([from]);
  for (let r = 1; r <= horizon; r++) {
    const L0 = lv(r), L1 = lv(r + 1);
    const seen = new Set(cur); let fr = [...cur];
    for (let k = 0; k < move; k++) {
      const nf = [];
      for (const x of fr) for (const n of g.nb[x]) if (!seen.has(n) && el[n] > L0) { seen.add(n); nf.push(n); }
      fr = nf;
    }
    if (seen.has(to)) return r;
    cur = new Set([...seen].filter((h) => el[h] > L1));
    if (!cur.size) return 99;
  }
  return 99;
}

// Structural fairness features (DESIGN 13.x): how far the contested centre beacon is in tide time.
// The two sides are mirror images, so the only asymmetry is turn order; races that take longer favour the side
// that moves first more (measured in tests/fairness.mjs, see tests/BALANCE.md).
export function mapFairness(map) {
  const g = makeGrid(map.radius), O = g.index(0, 0), c1 = map.caps[0];
  const r0 = g.nb[c1].slice().sort((a, b) => g.dist(a, O) - g.dist(b, O) || a - b)[0];
  return {
    wardenToCentre: tideEta(map, c1, O, CONFIG.units.warden.move),
    runnerToCentre: tideEta(map, r0, O, CONFIG.units.runner.move),
    wardenToEnemyCapital: tideEta(map, c1, map.caps[1], CONFIG.units.warden.move),
  };
}

// Tutorial "First Crossing" (DESIGN 3.6): radius 4, hand-authored.
const TUT_ROWS = [
  [0, 0, 0, 0, 0],
  [0, 0, 0, 2, 3, 0],
  [0, 0, 0, 1, 3, 5, 3],
  [0, 2, 0, 0, 1, 2, 3, 0],
  [0, 3, 2, 1, 5, 1, 1, 0, 0],
  [3, 4, 3, 1, 1, 0, 0, 0],
  [4, 5, 3, 2, 0, 0, 0],
  [3, 4, 2, 0, 0, 0],
  [0, 0, 0, 0, 0],
];

// Tutorial part 2, "High Water": two islands split by deep water (radius 4). Coral west, Violet east.
const TUT2_ROWS = [
  [0, 0, 2, 3, 0],
  [0, 0, 5, 3, 3, 0],
  [0, 0, 1, 2, 3, 4, 2],
  [2, 3, 1, 0, 0, 4, 5, 2],
  [3, 4, 5, 4, 1, 0, 1, 2, 0],
  [4, 5, 4, 3, 0, 0, 0, 0],
  [3, 4, 3, 2, 0, 0, 0],
  [2, 3, 1, 0, 0, 0],
  [0, 1, 0, 0, 0],
];
export function tutorialMap2() {
  const R = 4, g = makeGrid(R);
  const el = new Array(g.N).fill(-1);
  for (let r = -R; r <= R; r++) {
    const row = TUT2_ROWS[r + R]; const q0 = Math.max(-R, -R - r);
    row.forEach((v, k) => { el[g.index(q0 + k, r)] = v; });
  }
  return {
    radius: R, elev: el,
    caps: [g.index(-3, 1), g.index(3, -1)],
    beacons: [g.index(1, -3)],
    beds: [],
    shape: 'tutorial2', attempt: 0,
  };
}

export function tutorialMap() {
  const R = 4, g = makeGrid(R);
  const el = new Array(g.N).fill(-1);
  for (let r = -R; r <= R; r++) {
    const row = TUT_ROWS[r + R]; const q0 = Math.max(-R, -R - r);
    row.forEach((v, k) => { el[g.index(q0 + k, r)] = v; });
  }
  return {
    radius: R, elev: el,
    caps: [g.index(-3, 2), g.index(3, -2)],
    beacons: [g.index(0, 0)],
    beds: [g.index(0, 1), g.index(1, -1)],
    shape: 'tutorial', attempt: 0,
  };
}
