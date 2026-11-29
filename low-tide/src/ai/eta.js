// Tide-time reachability (DESIGN 9.2). For a unit type and a set of target hexes, E[t][h] is the
// earliest number of turns in which a unit of that type that starts its turn at h in round t can stand
// on a target, moving through hexes passable at T[t] and ending each turn on a hex that is safe at
// T[t+1]. Other units are ignored. 9 = unreachable. All rounds are computed at once (backward DP).
import { CONFIG } from '../rules/config.js';
import { makeGrid } from '../rules/hex.js';

const UNREACH = 9;

export class EtaContext {
  // towers/blocked are taken from the root state of a search and kept fixed for the whole search.
  constructor(state) {
    this.R = state.map.radius;
    this.g = makeGrid(this.R);
    this.elev = state.map.elev;
    this.tide = state.tide;
    this.rounds = state.tide.length;
    this.tower = new Uint8Array(this.g.N);
    this.blocked = new Uint8Array(this.g.N); // any building blocks skiffs
    for (const k in state.buildings) { this.blocked[+k] = 1; if (state.buildings[k].type === 'tower') this.tower[+k] = 1; }
    this.reachCache = new Map();
    this.tables = new Map();
    this.escapeCache = new Map();
  }

  passable(type, h, lvl) {
    if (type === 'skiff') return this.elev[h] <= lvl && !this.blocked[h];
    return this.elev[h] > lvl || this.tower[h] === 1;
  }
  safe(type, h, lvl) {
    if (type === 'skiff') return true;
    return this.elev[h] > lvl || this.tower[h] === 1;
  }

  // For each hex, the hexes reachable within one move at this level (ignoring units).
  reachLists(type, lvl) {
    const key = type + lvl;
    let r = this.reachCache.get(key);
    if (r) return r;
    const g = this.g, mv = CONFIG.units[type].move;
    r = new Array(g.N);
    const seen = new Int32Array(g.N).fill(-1);
    for (const h of g.cells) {
      const out = [h];
      if (type === 'skiff' && !this.passable('skiff', h, lvl)) { r[h] = out; continue; } // beached
      seen[h] = h;
      let frontier = [h];
      for (let step = 0; step < mv; step++) {
        const nf = [];
        for (const x of frontier) for (const n of g.nb[x]) {
          if (seen[n] === h || !this.passable(type, n, lvl)) continue;
          seen[n] = h; out.push(n); nf.push(n);
        }
        frontier = nf;
      }
      r[h] = out;
    }
    this.reachCache.set(key, r);
    return r;
  }

  table(type, targets) {
    const key = type + '|' + targets.join(',');
    let E = this.tables.get(key);
    if (E) return E;
    const g = this.g, N = g.N, T = this.tide, rounds = this.rounds;
    E = new Uint8Array((rounds + 2) * N).fill(UNREACH);
    const isT = new Uint8Array(N);
    for (const t of targets) isT[t] = 1;
    for (const h of g.cells) if (isT[h]) E[(rounds + 1) * N + h] = 0;
    for (let t = rounds; t >= 1; t--) {
      const lvl = T[t - 1], nl = t < rounds ? T[t] : lvl;
      const reach = this.reachLists(type, lvl);
      const base = t * N, nb = (t + 1) * N;
      for (const h of g.cells) {
        if (isT[h]) { E[base + h] = 0; continue; }
        let best = UNREACH;
        const list = reach[h];
        for (let k = 0; k < list.length; k++) {
          const h2 = list[k];
          if (isT[h2]) { best = 1; break; }
          if (this.safe(type, h2, nl)) { const v = 1 + E[nb + h2]; if (v < best) best = v; }
        }
        E[base + h] = best;
      }
    }
    this.tables.set(key, E);
    return E;
  }

  eta(type, targets, round, hex) {
    if (round > this.rounds + 1) return UNREACH;
    return this.table(type, targets)[round * this.g.N + hex];
  }

  // Hexes a land unit survives a Spring tide on: Crags and Stilt Towers.
  springSafe() {
    if (!this.springList) { this.springList = []; for (const h of this.g.cells) if (this.elev[h] > CONFIG.springLevel || this.tower[h]) this.springList.push(h); }
    return this.springList;
  }

  // escape[h] = from h at round t a unit can reach a hex safe at T[t+1] (DESIGN two-step strand check).
  escape(type, t) {
    const key = type + t;
    let e = this.escapeCache.get(key);
    if (e) return e;
    const g = this.g;
    e = new Uint8Array(g.N).fill(1);
    if (t >= 1 && t < this.rounds) {
      const lvl = this.tide[t - 1], nl = this.tide[t];
      const reach = this.reachLists(type, lvl);
      for (const h of g.cells) { let ok = 0; for (const h2 of reach[h]) if (this.safe(type, h2, nl)) { ok = 1; break; } e[h] = ok; }
    }
    this.escapeCache.set(key, e);
    return e;
  }
}

const ctxCache = new Map();
// Reuse contexts between turns when the map, tide and building set are unchanged.
export function etaContextFor(state) {
  const parts = [state.seed, state.mode, state.map.radius];
  for (const k in state.buildings) parts.push(k + (state.buildings[k].type === 'tower' ? 't' : 'b'));
  const key = parts.join('.');
  let c = ctxCache.get(key);
  if (!c) { if (ctxCache.size > 24) ctxCache.clear(); c = new EtaContext(state); ctxCache.set(key, c); }
  return c;
}
