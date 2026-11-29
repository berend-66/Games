// Threshold forecast: an exact search over the Long Dark standoff (every action except the luck-based
// Slip), using the same modifier functions as the engine. Pure and deterministic.
//
//   thresholdForecast(S) -> { dread, grasp, turns, need: [d, s, b], banish: [d, s, b], best, bestB, have, short }
//     need[b]   least oil on arrival that survives to dawn at light b (null if more than the search limit)
//     banish[b] least oil on arrival that banishes it at light b (null if not possible)
//     best      the smallest need over the three lights; bestB the light it is at
//     short     how much oil is missing now (0 if what you hold is enough)
//
// tests/forecast.test.js checks it against a search through the real applyStandoff.
import { C } from './constants.js';
import { has, owns, ghostIs, flareCost, flareDmg, shieldCost, drainOf, longDarkDread, longDarkGrasp } from './derive.js';

const LIMIT = 70;
const cache = new Map();

function keyOf(S) {
  return [S.pacts.slice().sort().join('.'), S.boons.slice().sort().join('.'), S.ghostPact ? S.ghostPact.id : '', S.cap, S.mercy,
    longDarkDread(S), longDarkGrasp(S), S.threads || 0, S.charges ? S.charges.screech : 0, S.charges ? S.charges.lastBlaze : 0].join('|');
}

// One light: returns a function oil -> 0 dead, 1 outlast, 2 banish (with a memo shared over every oil value).
function solverFor(S, b) {
  const L = C.longDark;
  const G = longDarkGrasp(S);
  const st = {
    shadeId: 'longdark', great: false, dread: longDarkDread(S), maxDread: 0, grasp: G, cycle: L.cycle, i: 0, turn: 0, fails: 0,
    salt: owns(S, 'salt'), firstFlareFree: has(S, 'boar'), forcedIntent: null, boss: true, brightness: b,
  };
  const F = { pacts: S.pacts, boons: S.boons, ghostPact: S.ghostPact, cap: S.cap, standoff: st, oil: 0, charges: {}, threads: 0, discoveries: S.discoveries };
  const owl = has(S, 'owl'), spider = has(S, 'spider'), blazeOn = ghostIs(S, 'lastBlaze');
  const memo = new Map();
  const len = L.cycle.length;
  // state: dread, turn, i, oil, ff, forced, screech, threads, salt, mercy, blaze
  function go(dread, turn, i, oil, ff, forced, screech, threads, salt, mercy, blaze) {
    // the memo key packed into one integer (much cheaper than building a string for every state visited);
    // a state outside the packed ranges falls back to a string key
    const flags = (ff ? 16 : 0) + (forced ? 8 : 0) + (screech ? 4 : 0) + (salt ? 2 : 0) + (blaze ? 1 : 0);
    const k = (dread | 0) === dread && (oil | 0) === oil && dread >= 0 && dread < 1024 && turn < 32 && i < 64 && oil >= 0 && oil < 256 && threads < 32 && mercy < 4
      ? ((((((dread * 32 + turn) * 64 + i) * 256 + oil) * 32 + flags) * 32 + threads) * 4 + mercy)
      : dread + ',' + turn + ',' + i + ',' + oil + ',' + flags + ',' + threads + ',' + mercy;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    memo.set(k, 0); // guards cycles (there are none: every non-screech action advances the turn)
    st.firstFlareFree = ff; st.dread = dread; st.grasp = G;
    const intent = forced ? 'W' : L.cycle[i % len];
    let best = 0;
    const resolve = (d2, oil2, shielded, ff2, threads2, blaze2, flareW) => {
      if (d2 <= 0) return 2;
      let o = oil2, m = mercy, sl = salt;
      if (!shielded) {
        let n = drainOf({ grasp: G }, intent);
        if (n > 0 && sl) { sl = false; n = 0; }
        if (n > 0) {
          o -= n;
          if (o <= 0) { if (m > 0) { m--; o = Math.min(S.cap, C.mercyOil); } else return 0; }
        }
      }
      const t2 = turn + 1 + (flareW ? L.waverDawn : 0);
      if (t2 >= L.turns) return 1;
      return go(d2, t2, i + 1, o, ff2, false, screech, threads2, sl, m, blaze2);
    };
    // flare
    const fc = flareCost(F);
    if (fc === 0 || oil > fc) {
      const d = flareDmg(F, intent, oil);
      best = Math.max(best, resolve(dread - d, oil - fc, false, false, threads, blaze, intent === 'W'));
    }
    if (best < 2) {
      const sc = shieldCost(F);
      if (sc === 0 || oil > sc) best = Math.max(best, resolve(dread, oil - sc, true, ff, threads, blaze, false));
    }
    if (best < 2) best = Math.max(best, resolve(dread, oil, false, ff, threads, blaze, false));
    if (best < 2 && owl && screech && intent !== 'W') best = Math.max(best, go(dread, turn, i, oil, ff, true, false, threads, salt, mercy, blaze));
    if (best < 2 && spider && threads > 0) best = Math.max(best, resolve(dread - threads, oil, false, ff, 0, blaze, false));
    if (best < 2 && blazeOn && blaze) {
      st.firstFlareFree = ff;
      const d = 2 * flareDmg(F, intent, oil);
      best = Math.max(best, resolve(dread - d, oil, false, ff, threads, false, intent === 'W'));
    }
    memo.set(k, best);
    return best;
  }
  const d0 = longDarkDread(S);
  const screech0 = owl && (!S.charges || S.charges.screech > 0);
  const threads0 = spider ? (S.threads || 0) : 0;
  const blaze0 = blazeOn && (!S.charges || S.charges.lastBlaze > 0);
  const fromArrival = (oil) => go(d0, 0, 0, oil, has(S, 'boar'), false, screech0, threads0, owns(S, 'salt'), S.mercy || 0, blaze0);
  fromArrival.go = go;
  return fromArrival;
}

// During the Long Dark standoff: the outcome (0 dead, 1 outlast, 2 banish) of each legal action other
// than Slip and Feint, with perfect play afterwards. Used by the heuristic bot; also a test oracle.
export function bossActionValues(S, solver = null) {
  const st = S.standoff;
  if (!st || !st.boss) return {};
  const L = C.longDark;
  solver = solver || solverFor(S, st.brightness);
  const go = solver.go;
  const intent = st.forcedIntent || st.cycle[st.i % st.cycle.length];
  const ff = st.firstFlareFree, screech = has(S, 'owl') && S.charges.screech > 0, threads = has(S, 'spider') ? S.threads : 0;
  const blaze = ghostIs(S, 'lastBlaze') && S.charges.lastBlaze > 0;
  const F = { pacts: S.pacts, boons: S.boons, ghostPact: S.ghostPact, cap: S.cap, standoff: { ...st }, oil: S.oil };
  const resolve = (d2, oil2, shielded, ff2, threads2, blaze2, flareW) => {
    if (d2 <= 0) return 2;
    let o = oil2, m = S.mercy, sl = st.salt;
    if (!shielded) {
      let n = drainOf({ grasp: st.grasp }, intent);
      if (n > 0 && sl) { sl = false; n = 0; }
      if (n > 0) { o -= n; if (o <= 0) { if (m > 0) { m--; o = Math.min(S.cap, C.mercyOil); } else return 0; } }
    }
    const t2 = st.turn + 1 + (flareW ? L.waverDawn : 0);
    if (t2 >= L.turns) return 1;
    return go(d2, t2, st.i + 1, o, ff2, false, screech, threads2, sl, m, blaze2);
  };
  const out = {};
  const fc = flareCost(F);
  if (fc === 0 || S.oil > fc) out.flare = resolve(st.dread - flareDmg(F, intent), S.oil - fc, false, false, threads, blaze, intent === 'W');
  const sc = shieldCost(F);
  if (sc === 0 || S.oil > sc) out.shield = resolve(st.dread, S.oil - sc, true, ff, threads, blaze, false);
  out.hold = resolve(st.dread, S.oil, false, ff, threads, blaze, false);
  if (screech && intent !== 'W') out.screech = go(st.dread, st.turn, st.i, S.oil, ff, true, false, threads, st.salt, S.mercy, blaze);
  if (threads > 0) out.unravel = resolve(st.dread - threads, S.oil, false, ff, 0, blaze, false);
  if (blaze) out.lastBlaze = resolve(st.dread - 2 * flareDmg(F, intent), S.oil, false, ff, threads, false, intent === 'W');
  return out;
}

// The forecast while the Long Dark fight is under way: solved from the fight as it stands (Dread, turn,
// cycle position, oil, Mercy, charges), not from a fresh arrival.
//   { inFight: true, value: 0 dead | 1 outlast | 2 banish (best legal action, perfect play after),
//     short: least extra oil that would make outlasting possible (0 if it already is; null if beyond 70) }
const fightCache = new Map();
export function bossForecast(S) {
  const st = S.standoff;
  if (!st || !st.boss) return null;
  const key = keyOf(S) + '#' + [st.dread, st.turn, st.i, st.forcedIntent || '', st.firstFlareFree ? 1 : 0, st.salt ? 1 : 0, st.brightness, S.oil, S.mercy, S.threads || 0, S.charges.screech, S.charges.lastBlaze].join(',');
  let f = fightCache.get(key);
  if (f) return { ...f };
  const solver = solverFor(S, st.brightness);
  const best = (oil) => Math.max(0, ...Object.values(bossActionValues({ ...S, oil }, solver)));
  const value = best(S.oil);
  let short = 0;
  if (value === 0) { short = null; for (let k = 1; k <= LIMIT; k++) if (best(S.oil + k) >= 1) { short = k; break; } }
  f = { inFight: true, value, short };
  if (fightCache.size > 200) fightCache.clear();
  fightCache.set(key, f);
  return { ...f };
}

export function thresholdForecast(S) {
  const key = keyOf(S);
  let f = cache.get(key);
  if (!f) {
    const need = [], banish = [];
    for (const b of [0, 1, 2]) {
      const v = solverFor(S, b);
      let n = null, ban = null;
      for (let oil = 1; oil <= LIMIT && (n === null || ban === null); oil++) {
        const r = v(oil);
        if (r >= 1 && n === null) n = oil;
        if (r === 2 && ban === null) ban = oil;
      }
      need.push(n); banish.push(ban);
    }
    let bestB = 1;
    for (const b of [0, 1, 2]) if (need[b] !== null && (need[bestB] === null || need[b] < need[bestB])) bestB = b;
    f = { dread: longDarkDread(S), grasp: longDarkGrasp(S), turns: C.longDark.turns, need, banish, best: need[bestB], bestB };
    if (cache.size > 400) cache.clear();
    cache.set(key, f);
  }
  const short = f.best === null ? Infinity : Math.max(0, f.best - S.oil);
  return { ...f, need: f.need.slice(), banish: f.banish.slice(), have: S.oil, short };
}
