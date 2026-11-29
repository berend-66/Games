// Policy bots for the balance harness (tests/balance.js) and window.__game.autoplay.
// A policy is (state, legal, opts) -> action. Bots only use what the player can see on screen:
// revealed node types, revealed details, visible intents, the previews in `legal`.
//
//   heuristic  the "sensible player": pact-aware (synergies, demands, abilities), adaptive light
//              ("flash, then creep"), plans each fight before committing, shields visible Looms.
//   dim / steady / bright   the heuristic with its light fixed (fallback to a cheaper light only
//              when the fixed one is unaffordable). These isolate the brightness policy.
//   greedy     myopic: takes every pact, fights every shade it meets for the reward, picks the tale
//              option with the best expected oil, Steady light.
//   cautious   risk-averse: Steady light, routes around known shades, escapes standoffs first,
//              never gambles, only takes forgiving pacts.
import { C } from './constants.js';
import { generator, xmur3 } from './rng.js';
import { TALE, choiceCost } from './tales.js';
import { SHADES, REGION_SHADES, shadeStats } from './shades.js';
import {
  has, owns, guttering, burn, canStepAt, flareDmg, slipChance, banishReward, currentIntent, intentSight,
  shieldCost, canShield, restResult, wellResult, boonCost, taleRiskChance, foxfireGain, computeCap, lastLamp, tierOf,
} from './derive.js';
import { outsOf } from './sight.js';
import { thresholdForecast, bossActionValues } from './forecast.js';

const rngFor = (S, salt) => generator(xmur3(`${S.seed}:${salt}:${S.steps}:${S.phase}:${S.standoff ? S.standoff.turn : ''}:${S.log.length}`));
const pick = (legal, f) => legal.find(f);

// ---------------- pact knowledge ----------------
// Rough worth of each pact to a sensible player, before synergy. Kept close to the measured
// single-pact results in tests/BALANCE.md so the bot's picks mean something.
export const PACT_VALUE = { toad: 5, crow: 5, owl: 5, otter: 4, hare: 4, heron: 4, boar: 4, moth: 4, spider: 4, wolf: 3, stag: 4, fox: 3, bat: 3 };
const SYN = [
  ['fox', 'bat'], ['fox', 'hare'], ['bat', 'hare'], ['moth', 'boar'], ['moth', 'heron'], ['boar', 'heron'],
  ['toad', 'otter'], ['toad', 'crow'], ['otter', 'crow'], ['stag', 'heron'], ['stag', 'owl'], ['heron', 'owl'],
  ['wolf', 'spider'], ['wolf', 'fox'], ['spider', 'fox'], ['owl', 'fox'], ['owl', 'crow'], ['fox', 'crow'],
];
const CONF = [['moth', 'hare'], ['moth', 'fox'], ['moth', 'bat'], ['boar', 'stag'], ['toad', 'moth'], ['toad', 'boar'], ['bat', 'boar'], ['toad', 'wolf']];
export function pactSetValue(ids) {
  let v = 0;
  for (const p of ids) v += PACT_VALUE[p] || 0;
  for (const [a, b] of SYN) if (ids.includes(a) && ids.includes(b)) v += 2;
  for (const [a, b] of CONF) if (ids.includes(a) && ids.includes(b)) v -= 4;
  return v;
}
// Best way to take `id` (null = do not take it): returns { take, release, gain }.
function pactChoice(S, id) {
  if (!id) return { take: false, gain: -1e9 };
  const cur = pactSetValue(S.pacts);
  if (S.pacts.length < C.maxPacts) return { take: true, release: null, gain: pactSetValue([...S.pacts, id]) - cur };
  let best = { take: false, gain: 0 };
  for (const r of S.pacts) {
    const g = pactSetValue([...S.pacts.filter((p) => p !== r), id]) - cur;
    if (g > best.gain) best = { take: true, release: r, gain: g };
  }
  return best;
}
// Which light the pacts ask for.
function lean(S) {
  const dim = ['fox', 'hare'].filter((p) => has(S, p)).length;
  const bright = ['moth', 'boar'].filter((p) => has(S, p)).length;
  return dim > bright ? 'dim' : bright > dim ? 'bright' : 'any';
}

// ---------------- fight planning ----------------
// A standoff-like record for a shade the player is thinking of walking into.
function hypoStandoff(S, shadeId, great, b) {
  const base = shadeStats(shadeId, great, S.tier);
  const sh = SHADES[shadeId];
  return {
    shadeId, great, dread: Math.max(1, base.dread - 3 * S.weaken), grasp: base.grasp + (sh.trait === 'lightfed' && b === 2 ? 1 : 0),
    cycle: sh.cycle, i: 0, turn: 0, fails: 0, salt: owns(S, 'salt'), firstFlareFree: has(S, 'boar'), forcedIntent: null,
    boss: false, brightness: b,
  };
}
// Deterministic walk-through of "flare, shield visible Looms" from the given standoff state.
// Returns { ok, spend } where spend is oil paid plus oil drained until the banish.
export function planFight(S, st, seen) {
  const S2 = S.standoff === st ? S : { ...S, standoff: st };
  const len = st.cycle.length;
  let dread = st.dread, i = st.i, turn = st.turn, salt = st.salt, ff = st.firstFlareFree, spend = 0;
  let forced = st.forcedIntent;
  let screech = has(S, 'owl') && S.charges.screech > 0;
  const fcN = has(S, 'toad') ? C.flareCostToad : C.flareCost;
  const sc = shieldCost(S2), shieldOK = canShield(S);
  const maxT = st.boss ? C.longDark.turns : C.maxTurns;
  while (turn < maxT) {
    let intent = forced || st.cycle[i % len];
    forced = null;
    if (seen && intent === 'L' && screech) { screech = false; intent = 'W'; }
    const d = flareDmg(S2, seen ? intent : 'R', S.oil - spend);
    const cost = ff ? 0 : fcN;
    if (d >= dread) return { ok: true, spend: spend + cost };
    let drain = intent === 'R' ? st.grasp : intent === 'L' ? 2 * st.grasp : 0;
    if (seen && intent === 'L' && shieldOK && dread > 0) { spend += sc; drain = 0; }
    else { spend += cost; ff = false; dread -= d; }
    if (drain && salt) { salt = false; drain = 0; }
    spend += drain;
    i++; turn++;
  }
  return { ok: false, spend };
}

// Oil a sensible player wants in hand at the Threshold: what the forecast (shown to the player on
// waystones and on the Threshold node) says it takes, plus a small margin.
export function bossNeed(S) {
  const f = thresholdForecast(S);
  return f.best === null ? 60 : f.best + 1;
}
// In the last region, a sensible player stops spending once the Threshold budget is at risk.
function saving(S) { return S.region >= C.regions - 1 && S.oil < bossNeed(S) + 3; }

// ---------------- shared evaluators ----------------
function taleEval(S, c) {
  let oil = 0, risk = false, worst = 0, side = 0;
  const otter = has(S, 'otter');
  const walk = (list, w, inRisk) => {
    let o = 0;
    for (const e of list) {
      if (e.k === 'oil') { const n = e.n > 0 ? e.n + (otter ? 1 : 0) : e.n + (otter && !inRisk ? 1 : 0); oil += w * n; o += n; }
      else if (e.k === 'find') side += w * (3 + (has(S, 'crow') ? 2 : 0));
      else if (e.k === 'cap') side += w * e.n * 0.4;
      else if (e.k === 'weaken') side += w * 2.5;
      else if (e.k === 'reveal') side += w * (S.row < 3 ? 1.5 : 0.5);
      else if (e.k === 'mercy') side += w * 6;
      else if (e.k === 'offer') side += w * (S.pacts.length < C.maxPacts ? 3 : 0.5);
      else if (e.k === 'standoff') side -= w * 5;
      else if (e.k === 'risk') {
        risk = true;
        const p = taleRiskChance(S, e.p) / 100;
        walk(e.win, p, true);
        worst = Math.min(worst, walk(e.lose, 1 - p, true));
      }
    }
    return o;
  };
  const o0 = walk(c.effects, 1, false);
  if (!risk) worst = Math.min(0, o0);
  return { oil, risk, worst, side, total: oil + side, cost: choiceCost(c) };
}
function regionShadeGuess(S, g) {
  const ids = REGION_SHADES[Math.min(g, 4)];
  return ids;
}
// Value of fighting a known shade node at light b: { fight, net, spend }.
function shadeNodeValue(S, n, b) {
  const ids = n.detail && n.shadeId ? [n.shadeId] : regionShadeGuess(S, n.region);
  const great = n.detail ? !!n.great : false;
  let net = 0, spend = 0, ok = true;
  for (const id of ids) {
    const st = hypoStandoff(S, id, great, b);
    const plan = planFight(S, st, intentSightAt(S, b) > 0);
    const S2 = { ...S, standoff: st };
    const rw = banishReward(S2);
    ok = ok && plan.ok;
    spend += plan.spend / ids.length;
    net += (rw - plan.spend) / ids.length;
  }
  return { ok, net, spend };
}
function intentSightAt(S, b) { return has(S, 'owl') ? 2 : [0, 1, 2][b]; }
function unknownRisk(S, g) { return C.shadeWeight[Math.min(g, 4)] / 100; }

// ---------------- heuristic (and the fixed-light variants) ----------------
function hNodeValue(S, id, cfg, r) {
  const n = S.map.nodes[id];
  const t = n.revealed ? n.type : null;
  const oilAfter = S.oil - 1;
  const stagNeed = has(S, 'stag') && S.regionCounters.shadeNodes < 1;
  let v = 0, fightOK = false;
  if (t === 'well') v = 0.8 * Math.max(0, Math.min(S.cap, Math.max(oilAfter + 8, tierOf(S).wellFloor)) - oilAfter) + 0.5;
  else if (t === 'tale') v = 3;
  else if (t === 'spirit') v = S.pacts.length < C.maxPacts ? 4 : 1.5;
  else if (t === 'shrine') v = S.oil >= 14 ? 3 : 0.5;
  else if (t === 'shade') {
    const b = S.oil >= 14 ? 2 : 1;
    const f = shadeNodeValue(S, n, b);
    fightOK = f.ok && S.oil - burn(S, b) - f.spend >= 4;
    v = fightOK ? 1.5 + 0.6 * f.net + (S.met.shades.includes(n.shadeId) ? 0 : 1.5) : -4 - S.region * 0.5;
    if (stagNeed) v += 6;
    if (cfg.cautious) v -= 8;
    if (cfg.greedy) v = fightOK ? 5 + f.net : 2;
  } else {
    const p = unknownRisk(S, n.region);
    v = 2.5 - p * (cfg.cautious ? 10 : 6);
  }
  if (n.foxSeen && n.foxfire && !n.foxTaken && (cfg.light === undefined || cfg.light === 0)) v += foxfireGain(S) * 0.8;
  if (!cfg.greedy && saving(S)) { if (t === 'shade') v -= 6; else if (t === 'well') v *= 1.5; else if (t === 'shrine') v = 0; }
  // one step of lookahead over known follow-ups
  let la = 0;
  for (const o of outsOf(S, n)) {
    const m = S.map.nodes[o];
    if (!m || !m.revealed || m.type === 'waystone' || m.type === 'threshold') continue;
    const w = m.type === 'well' ? 3 : m.type === 'tale' || m.type === 'spirit' ? 2 : m.type === 'shade' ? (cfg.greedy ? 1 : -1) : 1;
    la = Math.max(la, w);
  }
  return { v: v + 0.4 * la + r() * 0.6, t, fightOK };
}
function hLight(S, id, info, cfg) {
  const n = S.map.nodes[id];
  if (cfg.light !== undefined) {
    for (let b = cfg.light; b >= 0; b--) if (canStepAt(S, b)) return b;
    return 0;
  }
  if (n.type === 'threshold') return 0; // the light for the Long Dark is chosen at the Threshold itself
  if (n.type === 'waystone') return 0;
  if (guttering(S)) return 0;
  const t = info.t;
  const foxNeed = has(S, 'fox') ? Math.max(0, 2 - S.regionCounters.dimSteps) : 0;
  const stepsLeft = C.rows - S.row - 1; // steps left in this region before the waystone
  if (t === 'shade') {
    if (info.fightOK) {
      // pick the light that makes the fight cheapest overall
      let best = 1, bc = 1e9;
      for (const b of [1, 2]) {
        if (!canStepAt(S, b)) continue;
        const f = shadeNodeValue(S, n, b);
        const c = burn(S, b) + f.spend + (f.ok ? 0 : 20);
        if (c < bc) { bc = c; best = b; }
      }
      return best;
    }
    return 0; // walking in to escape: Dim gives the best Slip
  }
  const outsUnknown = outsOf(S, n).some((o) => { const m = S.map.nodes[o]; return m && !m.revealed && m.type !== 'waystone' && m.type !== 'threshold'; });
  const foxHere = n.foxSeen && n.foxfire && !n.foxTaken;
  if (t !== null && (foxHere || (foxNeed > 0 && (foxNeed >= stepsLeft || !outsUnknown)))) return 0;
  if (!outsUnknown) return 0; // nothing new to see: creep
  const L = lean(S);
  if (L === 'dim' && t !== null && S.oil > 8) return 0;
  // flash: a Bright step shows two rows, so the next step can creep
  if (canStepAt(S, 2) && S.oil >= (L === 'bright' ? 12 : 16) && S.row <= 2) return 2;
  return canStepAt(S, 1) ? 1 : 0;
}
function hMap(S, legal, cfg) {
  const r = rngFor(S, 'h');
  const nodes = [...new Set(legal.map((a) => a.node))];
  let best = null, bv = -1e9, binfo = null;
  for (const id of nodes) { const info = hNodeValue(S, id, cfg, r); if (info.v > bv) { bv = info.v; best = id; binfo = info; } }
  let b = hLight(S, best, binfo, cfg);
  let a = pick(legal, (x) => x.node === best && x.brightness === b);
  for (let k = b; !a && k >= 0; k--) a = pick(legal, (x) => x.node === best && x.brightness === k);
  return a || pick(legal, (x) => x.node === best);
}
function hStandoff(S, legal, cfg) {
  const st = S.standoff;
  const A = (x) => pick(legal, (a) => a.act === x);
  const seen = intentSight(S) > 0;
  const intent = currentIntent(st);
  const k = seen ? intent : null;
  const flare = A('flare'), shield = A('shield'), slip = A('slip');
  const ch = slip ? slip.preview.chance : 0;
  const d = flare ? flareDmg(S, k || 'R') : 0;
  if (A('unravel') && S.threads >= st.dread) return A('unravel');
  if (flare && d >= st.dread) return flare;
  if (A('lastBlaze') && 2 * flareDmg(S, k || 'R') >= st.dread) return A('lastBlaze');
  const drainNow = k === 'R' ? st.grasp : k === 'L' ? 2 * st.grasp : k === 'W' ? 0 : 2 * st.grasp;
  // never let a known drain empty the lantern if a shield can stop it
  if (shield && S.oil <= drainNow + 1 && drainNow > 0) return shield;
  if (cfg.greedy) return flare || slip || shield || A('hold');
  const plan = planFight(S, st, seen);
  const reserve = st.boss ? 2 : cfg.cautious ? 8 : saving(S) ? Math.max(4, bossNeed(S)) : 4;
  let fight = plan.ok && S.oil - plan.spend >= reserve;
  if (st.boss) {
    // the forecast's own search: take the action with the best guaranteed outcome
    const vals = bossActionValues(S);
    const order = ['flare', 'lastBlaze', 'unravel', 'screech', 'shield', 'hold'];
    let bestV = -1, bestA = null;
    for (const x of order) if (vals[x] !== undefined && A(x) && vals[x] > bestV) { bestV = vals[x]; bestA = x; }
    if (bestV >= 1) {
      // outlast lines: prefer keeping oil (shield or hold) unless banishing is also guaranteed
      if (bestV === 1) for (const x of ['hold', 'shield', 'screech', 'flare', 'unravel', 'lastBlaze']) if (vals[x] === 1 && A(x)) return A(x);
      return A(bestA);
    }
    // no guaranteed line: hope (a Hare's Slip, or the longest possible stand)
    if (slip && (k === 'W' || ch >= 20)) return slip;
  }
  if (st.boss && fight) {
    // banish only if it is no dearer than enduring the rest of the night
    let rest = 0;
    const sc = shieldCost(S);
    for (let t = st.turn, i = st.i; t < C.longDark.turns; t++, i++) {
      const q = t === st.turn ? intent : st.cycle[i % st.cycle.length];
      if (q === 'L') rest += Math.min(sc, 2 * st.grasp); else if (q === 'R') rest += st.grasp;
    }
    if (plan.spend > rest + 2 && S.oil - rest >= 2) fight = false;
  }
  if (cfg.cautious && !st.boss) fight = fight && (plan.spend <= banishReward(S) || ch < 20);
  if (!slip && !A('feint') && !st.boss) fight = true; // cannot run: fight as well as possible
  if (fight) {
    if (k === 'L' && A('screech')) return A('screech');
    if (k === 'L' && shield) return shield;
    if (A('unravel') && S.threads >= 5) return A('unravel');
    if (flare) return flare;
  }
  if (st.boss) {
    // outlast: block what can be blocked, try a free Slip on a Waver
    if (k === 'W') return slip || A('hold');
    if (shield && (k !== null || S.oil > 3)) return shield;
    return slip || A('hold');
  }
  if (A('feint')) return A('feint');
  if (k === 'L' && A('screech') && slip) return A('screech');
  if (slip && (k === 'W' || ch >= 45)) return slip;
  if (k === 'L' && shield) return shield;
  if (slip && ch >= 25) return slip;
  if (k === 'R' && st.grasp >= 2 && shield && !slip) return shield;
  return slip || shield || (flare && S.oil > 6 ? flare : null) || A('hold');
}
function hTale(S, legal, cfg) {
  const t = TALE[S.encounter.taleId];
  let best = legal[0], bv = -1e9;
  for (const a of legal) {
    const e = taleEval(S, t.choices[a.choice]);
    let v;
    if (cfg.greedy) v = e.oil + 0.01 * e.side;
    else if (cfg.cautious) v = e.risk ? -100 : e.oil * 1.2 + e.side * 0.5 - (e.cost > 0 && S.oil < 14 ? 100 : 0);
    else {
      v = e.total;
      if (e.risk && S.oil < 10) v -= 3;
      if (S.oil + e.worst <= 2) v -= 20;
      if (e.cost > 0 && S.oil - e.cost < 6) v -= 4;
      if (e.cost > 0 && saving(S)) v -= 10;
    }
    if (v > bv) { bv = v; best = a; }
  }
  return best;
}
function hShrine(S, legal, cfg) {
  const L = cfg.light === 0 ? 'dim' : cfg.light === 2 ? 'bright' : lean(S);
  const pref = cfg.cautious ? ['salt', 'boots', 'reservoir', 'seed']
    : L === 'dim' ? ['boots', 'reservoir', 'salt', 'seed', 'flask']
      : L === 'bright' ? ['wick', 'glass', 'salt', 'charm', 'reservoir']
        : ['reservoir', 'salt', 'wick', 'flask', 'seed', 'charm'];
  const margin = cfg.cautious ? 10 : cfg.greedy ? 3 : 8;
  if (!cfg.greedy && saving(S)) return pick(legal, (a) => !a.boon);
  for (const id of pref) { const a = pick(legal, (x) => x.boon === id); if (a && S.oil >= boonCost(S, id) + margin) return a; }
  return pick(legal, (a) => !a.boon);
}
// At the Threshold: pick the light from the forecast; give the pacts back only if that is the way through.
export function hThreshold(S, legal, cfg = {}) {
  const f = thresholdForecast(S);
  const face = (b) => pick(legal, (a) => a.choice === 'face' && a.brightness === b);
  if (cfg.light !== undefined) return face(cfg.light);
  const ban = [0, 1, 2].filter((b) => f.banish[b] !== null && S.oil >= f.banish[b]);
  if (ban.length) return face(ban[ban.length - 1]);
  if (f.best !== null && S.oil >= f.best) return face(f.bestB);
  const gb = pick(legal, (a) => a.choice === 'giveback');
  if (gb) {
    const T = { ...S, pacts: [] };
    T.cap = computeCap(T);
    T.oil = Math.min(T.cap, S.oil + C.givebackOil * S.pacts.length);
    const g = thresholdForecast(T);
    if (g.best !== null && T.oil >= g.best) return gb;
  }
  return face(f.bestB);
}
const SAFE_PACTS = ['toad', 'owl', 'hare', 'otter', 'crow', 'heron'];
function wantPact(S, id, cfg, opts) {
  if (opts.noPacts) return { take: false };
  if (opts.prefer) return opts.prefer.includes(id) ? pactChoice(S, id) : { take: false };
  if (cfg.greedy) return S.pacts.length < C.maxPacts ? { take: true, release: null, gain: 1 } : { take: false };
  if (cfg.cautious && !SAFE_PACTS.includes(id)) return { take: false };
  const c = pactChoice(S, id);
  return c.take && c.gain >= 2 ? c : { take: false };
}
function heuristicCore(S, legal, opts, cfg) {
  switch (S.phase) {
    case 'gate': {
      if (opts.walkAlone) return pick(legal, (a) => !a.spirit);
      let best = null, bv = cfg.greedy ? -1 : 2.5;
      for (const a of legal) if (a.spirit) {
        const w = wantPact(S, a.spirit, cfg, opts);
        const v = w.take ? (cfg.greedy ? 1 : PACT_VALUE[a.spirit]) : -1e9;
        if (v > bv) { bv = v; best = a; }
      }
      return best || pick(legal, (a) => !a.spirit);
    }
    case 'map': return hMap(S, legal, cfg);
    case 'standoff': return hStandoff(S, legal, cfg);
    case 'tale': return hTale(S, legal, cfg);
    case 'taleResult': return legal[0];
    case 'well': {
      const fill = wellResult(S) - S.oil;
      const scry = Math.min(S.cap, S.oil + C.scry) - S.oil + (cfg.greedy ? 0 : S.row < 2 ? 2 : 0);
      return pick(legal, (a) => a.choice === (fill >= scry ? 'fill' : 'scry'));
    }
    case 'shrine': return hShrine(S, legal, cfg);
    case 'spirit': {
      const w = wantPact(S, S.encounter.spiritId, cfg, opts);
      if (w.take) { const a = pick(legal, (x) => x.accept && (x.release || null) === (w.release || null)); if (a) return a; }
      return pick(legal, (a) => !a.accept);
    }
    case 'waystone': {
      let bestOffer = null, bg = -1e9;
      for (const id of S.encounter.offers) { const w = wantPact(S, id, cfg, opts); if (w.take && (w.gain ?? 1) > bg) { bg = w.gain ?? 1; bestOffer = { id, ...w }; } }
      const restGainNow = restResult(S) - S.oil;
      const lastStone = S.region >= C.regions - 2;
      if (bestOffer && S.oil >= (cfg.cautious ? 14 : 10) && (restGainNow < 5 || bg >= 4 || cfg.greedy) && !(lastStone && !cfg.greedy && restGainNow >= 3)) {
        const a = pick(legal, (x) => x.choice === 'commune' && x.spirit === bestOffer.id && (x.release || null) === (bestOffer.release || null));
        if (a) return a;
      }
      // the forecast says how much lantern the Threshold wants: trim while the lantern is too small for it
      const f = thresholdForecast(S);
      const smallLamp = f.best !== null && S.cap < f.best + 4 && !lastLamp(S);
      if (cfg.cautious || lastLamp(S) || restGainNow >= 5 || (!smallLamp && restGainNow >= 3)) return pick(legal, (a) => a.choice === 'rest');
      return pick(legal, (a) => a.choice === 'trim');
    }
    case 'ghost': return pick(legal, (a) => a.choice === 'accept');
    case 'threshold': return hThreshold(S, legal, cfg);
    default: return legal[0];
  }
}

export const heuristic = (S, L, o = {}) => heuristicCore(S, L, o, {});
export const alwaysDim = (S, L, o = {}) => heuristicCore(S, L, o, { light: 0 });
export const alwaysSteady = (S, L, o = {}) => heuristicCore(S, L, o, { light: 1 });
export const alwaysBright = (S, L, o = {}) => heuristicCore(S, L, o, { light: 2 });
export const greedy = (S, L, o = {}) => heuristicCore(S, L, o, { greedy: true, light: 1 });
export const cautious = (S, L, o = {}) => heuristicCore(S, L, o, { cautious: true, light: 1 });

export const HARNESS_POLICIES = {
  heuristic, 'always-dim': alwaysDim, 'always-steady': alwaysSteady, 'always-bright': alwaysBright,
  greedy, cautious,
};
