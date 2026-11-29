import { CONFIG } from './config.js';
import { makeGrid } from './hex.js';
import { generateMap, tutorialMap, tutorialMap2 } from './mapgen.js';
import { tideTable } from './tide.js';

export const TUTORIAL_TIDE = [1, 0, 0, 1, 2, 3, 3, 2];
export const TUTORIAL2_TIDE = [2, 3, 3, 2, 1, 0, 0, 1];

export function makeUnit(state, type, owner, pos, ready = false) {
  const u = { id: state.nextId++, type, owner, pos, hp: CONFIG.units[type].hp, moved: !ready, done: !ready, cargo: 0, aboard: 0 };
  state.units.push(u);
  return u;
}

function emptyStats(rounds) {
  return { earned: [0, 0], lostCombat: [0, 0], drowned: [0, 0], recruited: [0, 0], beaconHistory: [] };
}

// createGame({ seed, mode }) -> state. Mode 'tutorial' builds the fixed scenario.
export function createGame(opts = {}) {
  const seed = (opts.seed ?? 1) >>> 0;
  const mode = opts.mode || 'random';
  // tutorial scenarios: 'crossing' (part 1) and 'highwater' (part 2: combat, boats, the capital win)
  const scenario = mode === 'tutorial' ? (opts.scenario === 'highwater' ? 'highwater' : 'crossing') : undefined;
  let map, tide;
  if (scenario === 'highwater') { map = tutorialMap2(); tide = TUTORIAL2_TIDE.slice(); }
  else if (mode === 'tutorial') { map = tutorialMap(); tide = TUTORIAL_TIDE.slice(); }
  else { map = generateMap(seed); tide = tideTable(seed); }
  const state = {
    v: 1, seed, mode,
    map: { radius: map.radius, elev: map.elev, caps: map.caps, beacons: map.beacons, beds: map.beds, shape: map.shape },
    tide, round: 1, turn: 0,
    shells: [CONFIG.startShells, CONFIG.startShells + CONFIG.secondPlayerShells],
    units: [], buildings: {}, bedsEmpty: [],
    nextId: 1, winner: -1, winReason: '',
    stats: emptyStats(),
  };
  if (scenario) state.scenario = scenario;
  const g = makeGrid(map.radius);
  for (const b of map.beacons) state.buildings[b] = { type: 'beacon', owner: -1 };
  state.buildings[map.caps[0]] = { type: 'capital', owner: 0 };
  state.buildings[map.caps[1]] = { type: 'capital', owner: 1 };
  if (scenario === 'highwater') {
    // ids: 1 Coral Warden, 2 Coral Runner, 3 Violet Runner; 4 = the recruited Skiff
    state.shells = [3, 3];
    makeUnit(state, 'warden', 0, g.index(-2, 1), true);
    makeUnit(state, 'runner', 0, g.index(-2, 0), true);
    makeUnit(state, 'runner', 1, g.index(-1, 0), true);
  } else if (mode === 'tutorial') {
    state.shells = [6, 6];
    makeUnit(state, 'warden', 0, g.index(-3, 2), true);
    makeUnit(state, 'runner', 0, g.index(-2, 1), true);
    makeUnit(state, 'warden', 1, g.index(3, -2), true);
    makeUnit(state, 'runner', 1, g.index(2, -1), true);
  } else {
    const O = g.index(0, 0);
    const c0 = map.caps[0];
    const adj = g.nb[c0].slice().sort((a, b) => g.dist(a, O) - g.dist(b, O) || a - b);
    const r0 = adj[0];
    for (let p = 0; p < 2; p++) {
      makeUnit(state, 'warden', p, map.caps[p], true);
      makeUnit(state, 'runner', p, p === 0 ? r0 : g.mirror(r0), true);
    }
  }
  startTurnEffects(state, null);
  return state;
}

// Start-of-turn steps a-d for state.turn (DESIGN 2.3). Exported for apply.js.
export function startTurnEffects(state, events) {
  const p = state.turn, caps = state.map.caps;
  const occ = state.units.find((u) => u.pos === caps[1 - p] && !u.aboard && u.owner === p && u.type !== 'skiff');
  if (occ) {
    state.winner = p; state.winReason = 'capital';
    if (events) events.push({ type: 'gameOver', winner: p, reason: 'capital' });
    return;
  }
  const inv = state.units.find((u) => u.pos === caps[p] && !u.aboard && u.owner !== p);
  if (inv && CONFIG.militia > 0) {
    inv.hp -= CONFIG.militia;
    if (events) events.push({ type: 'militia', unit: inv.id, hex: inv.pos, damage: CONFIG.militia, killed: inv.hp <= 0 });
    if (inv.hp <= 0) { state.units = state.units.filter((u) => u.id !== inv.id); state.stats.lostCombat[inv.owner]++; if (events) events.push({ type: 'died', unit: inv.id, hex: inv.pos, owner: inv.owner, unitType: inv.type }); }
  }
  if (CONFIG.heal) {
    for (const u of state.units) {
      if (u.owner !== p || u.aboard) continue;
      const b = state.buildings[u.pos], max = CONFIG.units[u.type].hp;
      if (b && b.owner === p && (b.type === 'tower' || b.type === 'capital') && u.hp < max) {
        const amt = Math.min(CONFIG.heal, max - u.hp); u.hp += amt;
        if (events) events.push({ type: 'healed', unit: u.id, hex: u.pos, amount: amt });
      }
    }
  }
  const inc = incomeTotal(state, p);
  state.shells[p] += inc; state.stats.earned[p] += inc;
  if (events) events.push({ type: 'income', player: p, amount: inc });
  for (const u of state.units) if (u.owner === p) { u.moved = false; u.done = false; }
  if (events) events.push({ type: 'turnStart', player: p, round: state.round });
}

export function incomeTotal(state, p) {
  const lvl = state.tide[state.round - 1];
  let n = CONFIG.capitalIncome;
  if (CONFIG.catchUpIncome) { const b = [0, 0]; for (const h of state.map.beacons) { const o = state.buildings[h] ? state.buildings[h].owner : -1; if (o >= 0) b[o]++; } if (b[p] < b[1 - p]) n += CONFIG.catchUpIncome; }
  for (const k in state.buildings) {
    const b = state.buildings[k];
    if (b.owner === p && b.type === 'village' && state.map.elev[k] > lvl) n += CONFIG.villageIncome;
  }
  return n;
}

const SCRATCH_STATS = { earned: [0, 0], lostCombat: [0, 0], drowned: [0, 0], recruited: [0, 0], beaconHistory: null };

// Deep copy except the immutable map. light=true shares a scratch stats object (AI search).
export function cloneState(s, light = false) {
  const units = new Array(s.units.length);
  for (let i = 0; i < s.units.length; i++) { const u = s.units[i]; units[i] = { id: u.id, type: u.type, owner: u.owner, pos: u.pos, hp: u.hp, moved: u.moved, done: u.done, cargo: u.cargo, aboard: u.aboard }; }
  const buildings = {};
  for (const k in s.buildings) { const b = s.buildings[k]; buildings[k] = { type: b.type, owner: b.owner }; }
  return {
    v: s.v, seed: s.seed, mode: s.mode, map: s.map, tide: s.tide, round: s.round, turn: s.turn,
    shells: [s.shells[0], s.shells[1]], units, buildings, bedsEmpty: s.bedsEmpty.slice(),
    nextId: s.nextId, winner: s.winner, winReason: s.winReason, ...(s.scenario ? { scenario: s.scenario } : {}),
    stats: light ? SCRATCH_STATS : {
      earned: s.stats.earned.slice(), lostCombat: s.stats.lostCombat.slice(), drowned: s.stats.drowned.slice(),
      recruited: (s.stats.recruited || [0, 0]).slice(),
      beaconHistory: s.stats.beaconHistory ? s.stats.beaconHistory.map((x) => x.slice()) : [],
    },
  };
}

const TYPE_CODE = { runner: 1, warden: 2, skiff: 3 };
const BLD_CODE = { capital: 1, village: 2, tower: 3, shipyard: 4, beacon: 5 };

// Deterministic 2x32-bit hash of everything that matters for play.
export function hashState(s) {
  let h1 = 0x811c9dc5 ^ s.round, h2 = 0x9e3779b9 ^ (s.turn * 7919);
  const mix = (v) => { h1 = Math.imul(h1 ^ v, 0x01000193); h2 = Math.imul(h2 ^ v, 0x5bd1e995) ^ (h2 >>> 13); };
  mix(s.round); mix(s.turn); mix(s.shells[0]); mix(s.shells[1]); mix(s.winner + 2);
  for (const u of s.units) {
    mix(u.id); mix(TYPE_CODE[u.type] | (u.owner << 2)); mix(u.pos); mix(u.hp);
    mix((u.moved ? 1 : 0) | (u.done ? 2 : 0)); mix(u.cargo); mix(u.aboard);
  }
  mix(0xffff);
  for (const k in s.buildings) { const b = s.buildings[k]; mix(+k); mix(BLD_CODE[b.type] * 4 + b.owner + 1); }
  mix(0xfffe);
  for (const b of s.bedsEmpty) mix(b);
  return (h1 >>> 0).toString(36) + ':' + (h2 >>> 0).toString(36);
}

export const serialize = (s) => JSON.stringify(s);
export const deserialize = (str) => JSON.parse(str);
