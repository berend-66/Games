// Headless match runner on the real rules and AI modules (used by ladder, fairness, balance and property tests).
// playMatch({ seed, policies: [coral, violet], nodes, salt, check }) -> per-game record (plain JSON).
// A policy is 'easy' | 'medium' | 'hard' | 'random' | the name of a strategy bot in STRATEGIES | a profile object.
import * as L from '../../src/rules/index.js';
import { chooseTurn } from '../../src/ai/search.js';
import { PROFILES } from '../../src/ai/profiles.js';
import { STRATEGIES } from './strategies.mjs';

// Node budgets that approximate the shipped time budgets (300 / 800 / 2500 ms) on this machine
// (about 50k evals per second). Node budgets make every run reproducible and independent of CPU load.
export const DEFAULT_NODES = { easy: 1e9, medium: 40000, hard: 120000 };

export function resolvePolicy(p) {
  if (typeof p === 'object') return { name: p.name || 'custom', profile: p };
  if (p === 'random') return { name: 'random', profile: null };
  if (PROFILES[p]) return { name: p, profile: PROFILES[p] };
  if (STRATEGIES[p]) return { name: p, profile: STRATEGIES[p] };
  throw new Error('unknown policy ' + p);
}

function nodeBudgetFor(profile, nodes) {
  const base = profile.base || profile.name;
  if (nodes && typeof nodes === 'object') return nodes[base] ?? nodes[profile.name] ?? DEFAULT_NODES[base] ?? 40000;
  if (typeof nodes === 'number') return nodes;
  return DEFAULT_NODES[base] ?? 40000;
}

// Uniform random legal atomic actions; ends the turn with probability 0.2 per step (or when nothing else is legal).
function randomTurn(s, rnd) {
  const acts = [];
  for (let k = 0; k < 60; k++) {
    const legal = L.legalActions(s).filter((a) => a.t !== 'endTurn');
    if (!legal.length || rnd() < 0.2) break;
    const a = legal[Math.floor(rnd() * legal.length)];
    acts.push(a);
    s = L.applyAction(s, a).state;
  }
  return acts;
}

const blank = () => ({
  recruited: { runner: 0, warden: 0, skiff: 0 }, built: { village: 0, tower: 0, shipyard: 0 },
  seized: { beacon: 0, village: 0, tower: 0, shipyard: 0 }, harvests: 0, attacks: 0, kills: 0,
  lostCombat: 0, drowned: 0, drownedSpring: 0, earned: 0, actions: 0, turns: 0, maxNodes: 0, firstCentre: 0,
  actsByRound: [], shellsEnd: 0,
});

// variant (experiments only): { shells: [coral, violet] } overrides the starting shells after createGame.
export function playMatch({ seed, policies, nodes = null, salt = 0, check = null, mode = 'random', maxRounds = 99, variant = null }) {
  let s = L.createGame({ seed, mode });
  if (variant && variant.shells) { const inc = L.incomeTotal(s, 0); s.shells = [variant.shells[0] + inc, variant.shells[1]]; }
  const pol = policies.map(resolvePolicy);
  const rnd = L.mulberry32((seed * 2654435761 + salt * 97 + 13) >>> 0);
  const side = [blank(), blank()];
  const centre = s.map.beacons[4];
  let centreFirst = -1, capitalRound = 0, illegal = 0;
  const beaconHist = [];
  while (s.winner < 0 && s.round <= maxRounds) {
    const p = s.turn, pp = pol[p];
    let acts;
    if (!pp.profile) acts = randomTurn(s, rnd);
    else {
      const r = chooseTurn(s, pp.profile, { nodes: nodeBudgetFor(pp.profile, nodes), salt });
      acts = r.actions;
      if (r.nodes > side[p].maxNodes) side[p].maxNodes = r.nodes;
    }
    side[p].turns++; side[p].actions += acts.length; side[p].actsByRound[s.round - 1] = acts.length;
    for (const a of acts) {
      if (!L.isLegal(s, a)) { illegal++; break; }
      const before = check ? s : null;
      const res = L.applyAction(s, a);
      if (check) check(before, a, res);
      s = res.state;
      tally(res.events, side, s, centre, (o) => { if (centreFirst < 0) centreFirst = o; });
    }
    const before = check ? s : null;
    const res = L.applyAction(s, { t: 'endTurn' });
    if (check) check(before, { t: 'endTurn' }, res);
    s = res.state;
    tally(res.events, side, s, centre, () => {});
    if (s.turn === 0 || s.winner >= 0) beaconHist.push(L.beaconCount(s));
    if (s.winner >= 0 && s.winReason === 'capital') capitalRound = s.round;
  }
  for (let p = 0; p < 2; p++) { side[p].earned = s.stats.earned[p]; side[p].shellsEnd = s.shells[p]; }
  return {
    seed, salt, policies: pol.map((x) => x.name), winner: s.winner, reason: s.winReason, rounds: s.round,
    capitalRound, beacons: L.beaconCount(s), holdings: [L.holdings(s, 0), L.holdings(s, 1)], centreFirst,
    springRounds: s.tide.map((v, i) => (v === 4 ? i + 1 : 0)).filter(Boolean), shape: s.map.shape,
    unitsEnd: [0, 1].map((p) => s.units.filter((u) => u.owner === p).length), side, illegal, beaconHist,
    hash: L.hashState(s),
  };
}

function tally(events, side, s, centre, onCentre) {
  for (const e of events) {
    switch (e.type) {
      case 'recruited': side[e.owner].recruited[e.kind]++; break;
      case 'built': side[e.owner].built[e.kind]++; break;
      case 'seized': side[e.owner].seized[e.building]++; if (e.building === 'beacon' && e.hex === centre) onCentre(e.owner); break;
      case 'harvested': side[e.player].harvests++; break;
      case 'attacked': side[s.turn].attacks++; if (e.killed) side[s.turn].kills++; break;
      case 'died': if (e.cause === 'combat' || !e.cause) side[e.owner].lostCombat++; break;
      case 'drowned': side[e.owner].drowned++; if (s.tide[s.round - 1] === 4) side[e.owner].drownedSpring++; break;
      default: break;
    }
  }
}

// Small helpers for the report scripts.
export const pct = (a, b) => (b ? +(100 * a / b).toFixed(1) : 0);
// Wilson 95% interval for a proportion, in percent.
export function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [+(100 * (c - h)).toFixed(1), +(100 * (c + h)).toFixed(1)];
}
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const median = (xs) => { if (!xs.length) return 0; const t = xs.slice().sort((a, b) => a - b); return t[t.length >> 1]; };
