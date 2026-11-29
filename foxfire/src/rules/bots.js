// Bot policies (DESIGN 11.4): used by tests, the balance sim and window.__game.autoplay.
// A policy is (state, legal, opts) -> action. Bots only use information the player can see.
import { C } from './constants.js';
import { generator, xmur3 } from './rng.js';
import { TALE } from './tales.js';
import { SHADES } from './shades.js';
import { BOON } from './boons.js';
import { HARNESS_POLICIES, hThreshold } from './policies.js';
import {
  has, ghostIs, guttering, burn, canStepAt, flareDmg, slipChance, drainOf, banishReward, currentIntent, intentSight,
  shieldCost, canShield, restGain, restResult, wellResult, boonCost, taleRiskChance, wolfLow,
} from './derive.js';

const rngFor = (S) => generator(xmur3(`${S.seed}:bot:${S.steps}:${S.phase}:${S.standoff ? S.standoff.turn : ''}:${S.log.length}`));
const find = (legal, pred) => legal.find(pred);

// ---------- shared helpers ----------
function knownType(S, n) {
  if (n.revealed) return n.type;
  return null;
}
function taleScore(S, c, mode) {
  // expected oil value plus side benefits
  let v = 0, risk = false, find = 0, other = 0;
  const walk = (list, w) => {
    for (const e of list) {
      if (e.k === 'oil') v += w * (e.n > 0 ? e.n + (has(S, 'otter') ? 1 : 0) : e.n + (has(S, 'otter') && w === 1 ? 1 : 0));
      else if (e.k === 'find') find += w;
      else if (e.k === 'cap') other += w * e.n * 0.5;
      else if (e.k === 'weaken') other += w * 2.5;
      else if (e.k === 'reveal') other += w * 1;
      else if (e.k === 'mercy') other += w * 6;
      else if (e.k === 'offer') other += w * (S.pacts.length < 3 ? 4 : 1);
      else if (e.k === 'standoff') other -= w * 4;
      else if (e.k === 'risk') { risk = true; const p = taleRiskChance(S, e.p) / 100; walk(e.win, p); walk(e.lose, 1 - p); }
    }
  };
  walk(c.effects, 1);
  const findVal = mode === 'expert' ? 4 + (has(S, 'crow') ? 2 : 0) : 3;
  return { v, risk, find, total: v + find * findVal + other };
}

function waystoneOffersPick(S, offers, prefer) {
  if (prefer && prefer.length) return offers.find((o) => prefer.includes(o)) || null;
  return offers[0] || null;
}

// ---------- novice ----------
export function novice(S, legal, opts = {}) {
  const r = rngFor(S);
  switch (S.phase) {
    case 'gate': return opts.walkAlone ? find(legal, (a) => !a.spirit) : r.pick(legal.filter((a) => a.spirit)) || legal[0];
    case 'map': {
      const nodes = [...new Set(legal.map((a) => a.node))];
      let best = null, bs = -1e9;
      for (const id of nodes) {
        const n = S.map.nodes[id]; const t = knownType(S, n);
        const s = r() + (t === 'well' && S.oil < 14 ? 2 : 0) + (t === 'shade' && S.oil < 10 ? -1 : 0);
        if (s > bs) { bs = s; best = id; }
      }
      const b = guttering(S) || !canStepAt(S, 1) ? 0 : 1;
      return find(legal, (a) => a.node === best && a.brightness === b) || find(legal, (a) => a.node === best);
    }
    case 'standoff': {
      const slip = find(legal, (a) => a.act === 'slip');
      if (S.oil <= 8 && slip) return slip;
      return find(legal, (a) => a.act === 'flare') || slip || find(legal, (a) => a.act === 'hold');
    }
    case 'tale': return r.pick(legal);
    case 'well': return find(legal, (a) => a.choice === 'fill');
    case 'shrine': {
      for (const a of legal) if (a.boon && S.oil >= boonCost(S, a.boon) + 4) return a;
      return find(legal, (a) => !a.boon);
    }
    case 'spirit': return (!opts.noPacts && find(legal, (a) => a.accept && !a.release)) || find(legal, (a) => !a.accept);
    case 'waystone': return find(legal, (a) => a.choice === 'rest');
    case 'ghost': return find(legal, (a) => a.choice === 'accept');
    default: return legal[0];
  }
}

// ---------- casual ----------
function casualNodeValue(S, n, r) {
  const t = knownType(S, n);
  const low = S.oil < 0.4 * S.cap;
  let v;
  if (t === null) v = 2;
  else v = { well: low ? 12 : S.oil < S.cap - 6 ? 6 : 1, tale: 3, spirit: 4, shrine: S.oil > 16 ? 4 : 0, shade: S.oil > 14 ? 1 : -3 }[t] ?? 0;
  return v + r() * 3;
}
function casualStandoff(S, legal) {
  const st = S.standoff; const intent = currentIntent(st);
  const slip = find(legal, (a) => a.act === 'slip');
  const flare = find(legal, (a) => a.act === 'flare');
  const shield = find(legal, (a) => a.act === 'shield');
  const dmgR = flareDmg(S, 'R');
  const need = Math.ceil(st.dread / Math.max(1, dmgR)) * (has(S, 'toad') ? 3 : 2) + 2 * st.grasp;
  if (st.turn === 0 && slip && S.oil < 0.6 * need) return slip;
  if (S.oil <= 5 && slip) return slip;
  const seen = intentSight(S) > 0;
  if (seen && intent === 'L' && shield && st.dread > flareDmg(S, intent)) return shield;
  return flare || slip || find(legal, (a) => a.act === 'hold');
}
function casualTale(S, legal, r) {
  const t = TALE[S.encounter.taleId];
  const opts = legal.map((a) => ({ a, c: t.choices[a.choice], s: taleScore(S, t.choices[a.choice], 'casual') }));
  const safe = opts.filter((o) => !o.s.risk && o.s.v > 0).sort((x, y) => y.s.v - x.s.v)[0];
  if (S.oil < 10) return (safe || opts[0]).a;
  const giving = opts.filter((o) => o.s.find > 0 && o.s.v < 0 && S.oil + o.s.v >= 6);
  const gamble = opts.find((o) => o.s.risk);
  const roll = r();
  if (gamble && roll < 0.2) return gamble.a;
  if (giving.length && roll < 0.6) return giving[0].a;
  return (safe || opts[0]).a;
}
export function casual(S, legal, opts = {}) {
  const r = rngFor(S);
  switch (S.phase) {
    case 'gate': {
      if (opts.walkAlone) return find(legal, (a) => !a.spirit);
      const pref = opts.prefer && legal.find((a) => a.spirit && opts.prefer.includes(a.spirit));
      return pref || (opts.prefer ? find(legal, (a) => !a.spirit) : r.pick(legal.filter((a) => a.spirit)));
    }
    case 'map': {
      const nodes = [...new Set(legal.map((a) => a.node))];
      let best = null, bs = -1e9;
      for (const id of nodes) { const s = casualNodeValue(S, S.map.nodes[id], r); if (s > bs) { bs = s; best = id; } }
      const b = guttering(S) || !canStepAt(S, 1) ? 0 : 1;
      return find(legal, (a) => a.node === best && a.brightness === b) || find(legal, (a) => a.node === best);
    }
    case 'standoff': return casualStandoff(S, legal);
    case 'tale': return casualTale(S, legal, r);
    case 'taleResult': return legal[0];
    case 'well': return find(legal, (a) => a.choice === 'fill');
    case 'shrine': {
      const pref = ['reservoir', 'wick', 'salt', 'charm', 'seed'];
      for (const id of pref) { const a = find(legal, (x) => x.boon === id); if (a && S.oil >= boonCost(S, id) + 10) return a; }
      return find(legal, (a) => !a.boon);
    }
    case 'spirit': {
      if (opts.prefer && !opts.prefer.includes(S.encounter.spiritId)) return find(legal, (a) => !a.accept);
      if (opts.noPacts) return find(legal, (a) => !a.accept);
      return find(legal, (a) => a.accept && !a.release) || find(legal, (a) => !a.accept);
    }
    case 'waystone': {
      const offer = opts.noPacts ? null : waystoneOffersPick(S, S.encounter.offers, opts.prefer);
      if (offer && S.pacts.length < 3 && S.oil >= 0.4 * S.cap) { const a = find(legal, (x) => x.choice === 'commune' && x.spirit === offer && !x.release); if (a) return a; }
      if (S.oil + restGain(S) <= S.cap || S.oil < 12) return find(legal, (a) => a.choice === 'rest');
      return find(legal, (a) => a.choice === 'trim');
    }
    case 'ghost': return find(legal, (a) => a.choice === 'accept');
    case 'threshold': return hThreshold(S, legal); // the Threshold sheet shows the forecast; a casual player follows it
    default: return legal[0];
  }
}

// ---------- expert: casual routing + per-target light + exact standoff expectimax ----------
export function standoffSearch(S) {
  const st = S.standoff;
  const cyc = st.cycle;
  const normalCost = has(S, 'toad') ? 3 : 2;
  const sCost = shieldCost(S);
  const shieldOK = canShield(S);
  const reward = banishReward(S);
  const bossBonus = st.boss ? 12 : 0;
  const hare = has(S, 'hare') ? 2 : 0;
  const quiet = ghostIs(S, 'quietFeet');
  const deathVal = S.mercy > 0 ? (st.boss ? 4 - 9 + 0 : 4 - 9) : -40;
  const memo = new Map();
  const dmgC = new Map();
  const dmg = (intent, oil) => { const k = intent + (wolfLow(S, oil) ? 'l' : 'h'); if (!dmgC.has(k)) dmgC.set(k, flareDmg(S, intent, oil)); return dmgC.get(k); };
  const slip = (intent, fails, oil) => slipChance(S, intent, fails, oil) / 100;
  const grasp = st.grasp;
  const drain = (intent) => (intent === 'R' ? grasp : intent === 'L' ? 2 * grasp : 0);
  const win = (oil) => Math.min(S.cap, oil + reward) + bossBonus;
  function acts(s, oil, intent) {
    const a = [];
    if (s.ff || oil > normalCost) a.push('flare');
    if (shieldOK && (sCost === 0 || oil > sCost)) a.push('shield');
    if (slip(intent, s.fails, oil) > 0) a.push('slip');
    if (s.feint) a.push('feint');
    if (s.screech && intent !== 'W') a.push('screech');
    if (s.threads > 0) a.push('unravel');
    if (s.blaze) a.push('lastBlaze');
    a.push('hold');
    return a;
  }
  function after(s, oil, intent, shielded) {
    let n = shielded ? 0 : drain(intent);
    let salt = s.salt;
    if (n > 0 && salt) { n = 0; salt = false; }
    const o2 = oil - n;
    if (o2 <= 0) return deathVal;
    const t = s.turn + 1;
    if (t >= (st.boss ? C.longDark.turns : C.maxTurns)) return o2;
    return V({ ...s, i: s.i + 1, turn: t, salt, forced: null }, o2);
  }
  function Q(s, oil, a, intent) {
    switch (a) {
      case 'flare': { const d = s.dread - dmg(intent, oil); const o = oil - (s.ff ? 0 : normalCost); const ns = { ...s, ff: false, dread: d }; return d <= 0 ? win(o) : after(ns, o, intent, false); }
      case 'lastBlaze': { const d = s.dread - 2 * dmg(intent, oil); const ns = { ...s, blaze: false, dread: d }; return d <= 0 ? win(oil) : after(ns, oil, intent, false); }
      case 'shield': return after(s, oil - sCost, intent, true);
      case 'slip': {
        const c = slip(intent, s.fails, oil);
        const fo = quiet ? oil - 1 : oil;
        const failV = fo <= 0 ? deathVal : after({ ...s, fails: s.fails + 1 }, fo, intent, false);
        return c * (oil + hare) + (1 - c) * failV;
      }
      case 'feint': return oil + hare;
      case 'screech': return V({ ...s, screech: false, forced: 'W' }, oil);
      case 'unravel': { const d = s.dread - s.threads; const ns = { ...s, dread: d, threads: 0 }; return d <= 0 ? win(oil) : after(ns, oil, intent, false); }
      default: return after(s, oil, intent, false);
    }
  }
  function V(s, oil) {
    const key = `${s.dread}|${s.i % cyc.length}|${s.turn}|${Math.min(s.fails, 9)}|${oil}|${+s.salt}${+s.ff}${+s.feint}${+s.screech}${+s.blaze}|${s.threads}|${s.forced || ''}`;
    if (memo.has(key)) return memo.get(key);
    const intent = s.forced || cyc[s.i % cyc.length];
    let best = -1e9;
    for (const a of acts(s, oil, intent)) best = Math.max(best, Q(s, oil, a, intent));
    memo.set(key, best);
    return best;
  }
  const s0 = { dread: st.dread, i: st.i, turn: st.turn, fails: st.fails, salt: st.salt, ff: st.firstFlareFree,
    feint: has(S, 'fox') && S.charges.feint > 0, screech: has(S, 'owl') && S.charges.screech > 0,
    blaze: ghostIs(S, 'lastBlaze') && S.charges.lastBlaze > 0, threads: has(S, 'spider') ? S.threads : 0, forced: st.forcedIntent };
  const intent = currentIntent(st);
  const out = {};
  for (const a of acts(s0, S.oil, intent)) out[a] = Q(s0, S.oil, a, intent);
  return out;
}

function expertNode(S, id, style, r) {
  const n = S.map.nodes[id];
  const t = knownType(S, n);
  const low = S.oil < 0.4 * S.cap;
  const fx = n.foxSeen && n.foxfire && !n.foxTaken;
  const gut = guttering(S);
  const val = (tp) => ({ well: low ? 12 : S.oil < S.cap - 6 ? 6 : 1, tale: 3, spirit: S.pacts.length < 3 ? 4 : 2, shrine: S.oil > 16 ? 4 : 0 }[tp] ?? 0);
  const stagNeed = has(S, 'stag') && S.regionCounters.shadeNodes < 1;
  const foxNeed = has(S, 'fox') ? Math.max(0, 2 - S.regionCounters.dimSteps) : 0;
  const stepsLeft = 6 - (S.row + 1);
  let score, b;
  if (t === 'shade') {
    const fight = S.oil > 14 || stagNeed;
    if (style === 'dim') { score = stagNeed ? 3 : -3; b = 0; }
    else if (style === 'bright' || style === 'adaptive') { score = fight ? (style === 'bright' ? 5 : 2.5) : -2; b = fight && S.oil > 12 ? 2 : (gut ? 0 : 1); if (!fight) b = 0; }
    else { score = fight ? 0 : -3; b = 1; }
    if (stagNeed) score += 4;
  } else {
    score = t === null ? 2 : val(t);
    if (style === 'dim') b = 0;
    else if (style === 'bright') b = S.oil > 18 ? 2 : 1;
    else b = 1;
    // nobody who cannot slip walks blind onto a possible shade
    if (t === null && (has(S, 'moth') || S.oil <= 10) && b === 0 && !gut) b = 1;
    if (fx && style !== 'bright') { score += 5; b = 0; }
  }
  if (gut) b = 0;
  if (foxNeed > 0 && (stepsLeft <= foxNeed + 1 || t !== 'shade')) b = 0;
  return { score: score + r() * 0.5, b };
}

export function expert(S, legal, opts = {}) {
  const r = rngFor(S);
  const style = opts.style || 'adaptive';
  switch (S.phase) {
    case 'map': {
      const nodes = [...new Set(legal.map((a) => a.node))];
      let best = null, bs = -1e9, bb = 1;
      for (const id of nodes) { const { score, b } = expertNode(S, id, style, r); if (score > bs) { bs = score; best = id; bb = b; } }
      let a = find(legal, (x) => x.node === best && x.brightness === bb);
      for (let b = bb; !a && b >= 0; b--) a = find(legal, (x) => x.node === best && x.brightness === b);
      return a || find(legal, (x) => x.node === best);
    }
    case 'standoff': {
      const q = standoffSearch(S);
      let best = null, bv = -1e9;
      for (const a of legal) if (q[a.act] !== undefined && q[a.act] > bv + 1e-9) { bv = q[a.act]; best = a; }
      return best || legal[0];
    }
    case 'tale': {
      const t = TALE[S.encounter.taleId];
      let best = legal[0], bv = -1e9;
      for (const a of legal) {
        const s = taleScore(S, t.choices[a.choice], 'expert');
        let v = s.total;
        if (S.oil < 9 && s.risk) v -= 3;
        if (S.oil + s.v < 5) v -= 6;
        if (v > bv) { bv = v; best = a; }
      }
      return best;
    }
    case 'well': {
      const fill = wellResult(S) - S.oil;
      const scry = Math.min(S.cap, S.oil + C.scry) - S.oil + (S.row < 3 ? 2 : 0);
      return find(legal, (a) => a.choice === (fill >= scry ? 'fill' : 'scry'));
    }
    case 'shrine': {
      const pref = style === 'dim' ? ['boots', 'reservoir', 'seed', 'flask', 'salt'] : style === 'bright' ? ['wick', 'charm', 'salt', 'glass', 'reservoir'] : ['reservoir', 'salt', 'wick', 'seed', 'charm', 'flask'];
      for (const id of pref) { const a = find(legal, (x) => x.boon === id); if (a && S.oil >= boonCost(S, id) + 9) return a; }
      return find(legal, (a) => !a.boon);
    }
    case 'waystone': {
      const offer = opts.noPacts ? null : waystoneOffersPick(S, S.encounter.offers, opts.prefer);
      if (offer && S.pacts.length < 3 && S.oil >= 10) { const a = find(legal, (x) => x.choice === 'commune' && x.spirit === offer && !x.release); if (a) return a; }
      if (restResult(S) - S.oil >= 4) return find(legal, (a) => a.choice === 'rest');
      return find(legal, (a) => a.choice === 'trim');
    }
    default: return casual(S, legal, opts);
  }
}

export const POLICIES = {
  novice: (S, L, o) => novice(S, L, o),
  casual: (S, L, o) => casual(S, L, o),
  expert: (S, L, o) => expert(S, L, o),
  hunter: (S, L, o) => expert(S, L, { ...o, style: 'bright' }),
  sneak: (S, L, o) => expert(S, L, { ...o, style: 'dim' }),
  steady: (S, L, o) => expert(S, L, { ...o, style: 'steady' }),
  ...HARNESS_POLICIES,
};
