import { CONFIG } from './config.js';
import { makeGrid } from './hex.js';

export const gridOf = (s) => makeGrid(s.map.radius);
export const level = (s) => s.tide[s.round - 1];
export const nextLevel = (s) => (s.round < s.tide.length ? s.tide[s.round] : null);
export const unitById = (s, id) => { for (const u of s.units) if (u.id === id) return u; return null; };

let occBuf = new Int16Array(0);
// hex -> index into s.units of the unit standing there (passengers excluded), -1 if empty.
export function occupancy(s) {
  const N = gridOf(s).N;
  if (occBuf.length !== N) occBuf = new Int16Array(N);
  occBuf.fill(-1);
  for (let k = 0; k < s.units.length; k++) { const u = s.units[k]; if (!u.aboard) occBuf[u.pos] = k; }
  return occBuf;
}
export function unitAt(s, hex) { for (const u of s.units) if (u.pos === hex && !u.aboard) return u; return null; }

export const isTower = (s, i) => { const b = s.buildings[i]; return !!b && b.type === 'tower'; };
// Land units may stand on dry hexes and on any Stilt Tower.
export const landOk = (s, i, lvl) => s.map.elev[i] > lvl || isTower(s, i);
export const skiffOk = (s, i, lvl) => s.map.elev[i] >= 0 && s.map.elev[i] <= lvl && !s.buildings[i];
export const isBeached = (s, u) => u.type === 'skiff' && s.map.elev[u.pos] > level(s);
export const isLand = (u) => u.type !== 'skiff';
export const isBed = (s, i) => s.map.beds.includes(i);
export const bedFull = (s, i) => isBed(s, i) && !s.bedsEmpty.includes(i);

export function countOwned(s, p, type) {
  let n = 0; for (const k in s.buildings) { const b = s.buildings[k]; if (b.owner === p && b.type === type) n++; } return n;
}
export const unitCount = (s, p) => { let n = 0; for (const u of s.units) if (u.owner === p) n++; return n; };

function zocAt(s, occ, hex, p) {
  const g = gridOf(s);
  for (const n of g.nb[hex]) { const k = occ[n]; if (k >= 0) { const e = s.units[k]; if (e.owner !== p && e.type === 'warden') return true; } }
  return false;
}

// Movement range. Map hex -> { cost, prev, stop, board }. stop = legal destination.
export function reachable(s, unitId) {
  const res = new Map();
  const u = unitById(s, unitId);
  if (!u || u.moved || u.done || s.winner >= 0) return res;
  const g = gridOf(s), lvl = level(s), occ = occupancy(s);
  if (u.aboard) {
    const boat = unitById(s, u.aboard);
    // a passenger lands on a dry, empty hex next to its boat, but never straight onto the enemy capital
    const ecap = s.map.caps[1 - u.owner];
    for (const n of g.nb[boat.pos]) if (n !== ecap && landOk(s, n, lvl) && occ[n] < 0) res.set(n, { cost: 1, prev: boat.pos, stop: true, board: false });
    return res;
  }
  if (u.type === 'skiff' && s.map.elev[u.pos] > lvl) return res; // beached
  const mv = CONFIG.units[u.type].move;
  const cost = new Map([[u.pos, 0]]);
  const queue = [u.pos];
  for (let qi = 0; qi < queue.length; qi++) {
    const x = queue[qi], c = cost.get(x);
    if (c >= mv) continue;
    if (u.type === 'warden' && x !== u.pos && zocAt(s, occ, x, u.owner)) continue;
    for (const n of g.nb[x]) {
      if (cost.has(n) || res.has(n)) continue;
      const k = occ[n], o = k >= 0 ? s.units[k] : null;
      if (o && o.owner !== u.owner) continue;
      if (u.type === 'skiff') {
        if (!skiffOk(s, n, lvl)) continue;
        cost.set(n, c + 1); queue.push(n);
        res.set(n, { cost: c + 1, prev: x, stop: !o, board: false });
      } else {
        if (o && o.type === 'skiff') {
          // an empty own Skiff can be boarded; a Skiff on dry ground can also be walked past (DESIGN 2.4)
          if (!o.cargo) res.set(n, { cost: c + 1, prev: x, stop: true, board: true });
          if (landOk(s, n, lvl)) { cost.set(n, c + 1); queue.push(n); if (o.cargo) res.set(n, { cost: c + 1, prev: x, stop: false, board: false }); }
          continue;
        }
        if (!landOk(s, n, lvl)) continue;
        cost.set(n, c + 1); queue.push(n);
        res.set(n, { cost: c + 1, prev: x, stop: !o, board: false });
      }
    }
  }
  return res;
}

export function pathTo(s, unitId, to, reach = reachable(s, unitId)) {
  const u = unitById(s, unitId); const path = [to]; let x = to; let guard = 0;
  while (reach.has(x) && x !== u.pos && guard++ < 20) { x = reach.get(x).prev; path.push(x); }
  if (path[path.length - 1] !== u.pos) path.push(u.pos);
  return path.reverse();
}

export function canAct(s, u) { return !!u && !u.done && !u.aboard && u.owner === s.turn && s.winner < 0; }

// Enemy units adjacent to fromHex that unit could attack.
export function attackTargets(s, unitId, fromHex) {
  const u = unitById(s, unitId); if (!u || u.done || u.aboard) return [];
  const from = fromHex ?? u.pos; const g = gridOf(s);
  const out = [];
  for (const n of g.nb[from]) for (const e of s.units) if (e.pos === n && !e.aboard && e.owner !== u.owner) out.push(e);
  return out;
}

export function damageOf(s, att, attHex, def) {
  const ea = att.type === 'skiff' ? -1 : s.map.elev[attHex];
  const ed = def.type === 'skiff' ? -1 : s.map.elev[def.pos];
  let d = CONFIG.units[att.type].atk;
  const notes = [];
  if (ea > ed && !(def.type === 'skiff' && att.type !== 'skiff' && ea < CONFIG.skiffHighGround)) { d += 1; notes.push('high ground +1'); }
  const b = s.buildings[def.pos];
  if (def.type !== 'skiff' && b && b.type === 'tower' && b.owner === def.owner) { d -= 1; notes.push('tower cover -1'); }
  if (d < 1) d = 1;
  return { damage: d, notes };
}

export function previewAttack(s, unitId, targetId, fromHex) {
  const a = unitById(s, unitId), d = unitById(s, targetId);
  const from = fromHex ?? a.pos;
  const { damage, notes } = damageOf(s, a, from, d);
  const kills = damage >= d.hp;
  const counter = kills ? 0 : Math.max(0, CONFIG.units[d.type].atk - 1);
  return { damage, kills, counter, attackerDies: counter >= a.hp, targetHp: d.hp, attackerHp: a.hp, notes, cargoLost: kills && d.cargo ? 1 : 0 };
}

export function territory(s, p) {
  const g = gridOf(s); const t = new Set();
  for (const i of g.within(s.map.caps[p], CONFIG.territoryCapital)) t.add(i);
  for (const k in s.buildings) {
    const b = s.buildings[k];
    if (b.owner === p && b.type === 'tower') for (const i of g.within(+k, CONFIG.territoryTower)) t.add(i);
  }
  return t;
}

// Capital income for p: the base plus the catch-up bonus while p holds fewer lit beacons (CONFIG.catchUpIncome).
export function capitalIncomeOf(s, p) {
  let c = CONFIG.capitalIncome;
  if (CONFIG.catchUpIncome) { const b = [0, 0]; for (const h of s.map.beacons) { const o = s.buildings[h] ? s.buildings[h].owner : -1; if (o >= 0) b[o]++; } if (b[p] < b[1 - p]) c += CONFIG.catchUpIncome; }
  return c;
}
export function income(s, p) {
  const lvl = level(s); let villages = 0, flooded = 0;
  for (const k in s.buildings) {
    const b = s.buildings[k];
    if (b.owner === p && b.type === 'village') { if (s.map.elev[k] > lvl) villages++; else flooded++; }
  }
  const v = villages * CONFIG.villageIncome, cap = capitalIncomeOf(s, p);
  return { capital: cap, villages: v, flooded, total: cap + v };
}

// Income paid at the start of p's next turn (at that round's tide), or null when p gets no more turns.
export function incomeNext(s, p) {
  const r = p > s.turn ? s.round : s.round + 1;
  if (r > s.tide.length) return null;
  const lvl = s.tide[r - 1]; let villages = 0, flooded = 0;
  for (const k in s.buildings) {
    const b = s.buildings[k];
    if (b.owner === p && b.type === 'village') { if (s.map.elev[k] > lvl) villages++; else flooded++; }
  }
  const cap = capitalIncomeOf(s, p);
  return { round: r, capital: cap, villages: villages * CONFIG.villageIncome, flooded, total: cap + villages * CONFIG.villageIncome };
}

// Tide steps until a land unit on hex would be underwater (1 = at the next step); Infinity if never before the end.
export function floodsIn(s, hex) {
  for (let r = s.round + 1; r <= s.tide.length; r++) if (!landOk(s, hex, s.tide[r - 1])) return r - s.round;
  return Infinity;
}

export function floodForecast(s, roundsAhead = 1) {
  const g = gridOf(s), lvl = level(s);
  const r2 = s.round + roundsAhead;
  if (r2 > s.tide.length) return { flooding: [], surfacing: [], level: null };
  const nl = s.tide[r2 - 1];
  const flooding = [], surfacing = [];
  for (const i of g.cells) {
    const e = s.map.elev[i];
    if (e > lvl && e <= nl) flooding.push(i);
    else if (e <= lvl && e > nl) surfacing.push(i);
  }
  return { flooding, surfacing, level: nl };
}

// Land units of player that drown at the next tide step if left where they are.
export function doomedUnits(s, p) {
  const nl = nextLevel(s); if (nl === null) return [];
  const out = [];
  for (const u of s.units) {
    if (u.owner !== p || u.type === 'skiff' || u.aboard) continue;
    if (landOk(s, u.pos, nl)) continue;
    let canEscape = false;
    if (s.turn === p && !u.moved && !u.done) {
      for (const [h, info] of reachable(s, u.id)) if (info.stop && (info.board || landOk(s, h, nl))) { canEscape = true; break; }
    }
    out.push({ unitId: u.id, hex: u.pos, type: u.type, canEscapeThisTurn: canEscape });
  }
  return out;
}

export function beaconCount(s) {
  const c = [0, 0];
  for (const b of s.map.beacons) { const o = s.buildings[b].owner; if (o >= 0) c[o]++; }
  return c;
}

export function holdings(s, p) {
  let v = s.shells[p];
  for (const u of s.units) if (u.owner === p) v += CONFIG.units[u.type].cost;
  for (const k in s.buildings) { const b = s.buildings[k]; if (b.owner === p && CONFIG.buildings[b.type]) v += CONFIG.buildings[b.type].cost; }
  return v;
}

// Hexes where a runner/warden may be recruited.
export function recruitSpots(s, p, kind) {
  const g = gridOf(s), lvl = level(s), occ = occupancy(s);
  if (kind === 'skiff') {
    const out = new Set();
    for (const k in s.buildings) {
      const b = s.buildings[k];
      if (b.owner === p && b.type === 'shipyard') for (const n of g.nb[+k]) if (skiffOk(s, n, lvl) && occ[n] < 0) out.add(n);
    }
    return [...out].sort((a, b) => a - b);
  }
  const cap = s.map.caps[p];
  const spots = [cap, ...g.nb[cap]];
  if (CONFIG.recruitAtTower) {
    const seen = new Set(spots);
    for (const k in s.buildings) {
      const b = s.buildings[k];
      if (b.owner === p && b.type === 'tower') for (const i of [+k, ...g.nb[+k]]) if (!seen.has(i)) { seen.add(i); spots.push(i); }
    }
  }
  return spots.filter((i) => landOk(s, i, lvl) && occ[i] < 0);
}

export function buildSpots(s, p, kind) {
  const g = gridOf(s), lvl = level(s), occ = occupancy(s);
  const terr = territory(s, p), out = [];
  for (const i of terr) {
    if (s.buildings[i] || isBed(s, i)) continue;
    const e = s.map.elev[i];
    if (e <= lvl) continue;
    // no enemy unit; and never under a (beached) Skiff, since Skiffs may not share a hex with a building
    const k = occ[i]; if (k >= 0 && (s.units[k].owner !== p || s.units[k].type === 'skiff')) continue;
    if (kind === 'village' && e >= 2 && e <= 4) out.push(i);
    if (kind === 'shipyard' && e >= 1 && e <= 4 && g.nb[i].some((n) => s.map.elev[n] === 0)) out.push(i);
  }
  return out.sort((a, b) => a - b);
}

// Why a recruit/build is unavailable (null if available somewhere).
export function buildBlocker(s, p, kind) {
  const isUnit = !!CONFIG.units[kind];
  const cost = isUnit ? CONFIG.units[kind].cost : CONFIG.buildings[kind].cost;
  if (s.shells[p] < cost) return `Needs ${cost} shells`;
  if (isUnit && unitCount(s, p) >= CONFIG.unitCap) return `Unit cap ${CONFIG.unitCap} reached`;
  if (!isUnit && countOwned(s, p, kind) >= CONFIG.buildings[kind].limit) return `Limit: ${CONFIG.buildings[kind].limit} owned`;
  if (kind === 'skiff' && countOwned(s, p, 'shipyard') === 0) return 'Build a Shipyard first';
  const spots = isUnit ? recruitSpots(s, p, kind) : buildSpots(s, p, kind);
  if (!spots.length) return kind === 'skiff' ? 'No open water beside your Shipyard' : 'No legal hex';
  return null;
}

export function canTower(s, u) {
  if (!canAct(s, u) || u.type === 'skiff') return false;
  const e = s.map.elev[u.pos];
  return e >= 1 && e <= 4 && !s.buildings[u.pos] && !isBed(s, u.pos) && s.shells[u.owner] >= CONFIG.buildings.tower.cost && countOwned(s, u.owner, 'tower') < CONFIG.buildings.tower.limit;
}
export function canSeize(s, u) {
  if (!canAct(s, u) || u.type === 'skiff') return false;
  const b = s.buildings[u.pos];
  return !!b && b.type !== 'capital' && b.owner !== u.owner && (b.type === 'beacon' || b.owner >= 0);
}
export function canHarvest(s, u) {
  if (!canAct(s, u) || u.type === 'skiff') return false;
  return bedFull(s, u.pos) && s.map.elev[u.pos] > level(s);
}

// Every legal atomic action for the side to move (always includes endTurn while the game runs).
export function legalActions(s) {
  if (s.winner >= 0) return [];
  const p = s.turn, out = [];
  for (const u of s.units) {
    if (u.owner !== p || u.done) continue;
    if (!u.moved) for (const [h, info] of reachable(s, u.id)) if (info.stop) out.push({ t: 'move', unit: u.id, to: h });
    if (u.aboard) continue;
    for (const e of attackTargets(s, u.id)) out.push({ t: 'attack', unit: u.id, target: e.id });
    if (canSeize(s, u)) out.push({ t: 'seize', unit: u.id });
    if (canHarvest(s, u)) out.push({ t: 'harvest', unit: u.id });
    if (canTower(s, u)) out.push({ t: 'tower', unit: u.id });
  }
  for (const kind of ['runner', 'warden', 'skiff']) if (!buildBlocker(s, p, kind)) for (const at of recruitSpots(s, p, kind)) out.push({ t: 'recruit', kind, at });
  for (const kind of ['village', 'shipyard']) if (!buildBlocker(s, p, kind)) for (const at of buildSpots(s, p, kind)) out.push({ t: 'build', kind, at });
  out.push({ t: 'endTurn' });
  return out;
}

export function isLegal(s, a) {
  if (!a || s.winner >= 0) return false;
  const p = s.turn;
  switch (a.t) {
    case 'endTurn': return true;
    case 'move': { const u = unitById(s, a.unit); if (!u || u.owner !== p) return false; const r = reachable(s, a.unit).get(a.to); return !!r && r.stop; }
    case 'attack': { const u = unitById(s, a.unit); if (!canAct(s, u)) return false; return attackTargets(s, a.unit).some((e) => e.id === a.target); }
    case 'seize': return canSeize(s, unitById(s, a.unit));
    case 'harvest': return canHarvest(s, unitById(s, a.unit));
    case 'tower': return canTower(s, unitById(s, a.unit));
    case 'recruit': return ['runner', 'warden', 'skiff'].includes(a.kind) && !buildBlocker(s, p, a.kind) && recruitSpots(s, p, a.kind).includes(a.at);
    case 'build': return ['village', 'shipyard'].includes(a.kind) && !buildBlocker(s, p, a.kind) && buildSpots(s, p, a.kind).includes(a.at);
    default: return false;
  }
}
