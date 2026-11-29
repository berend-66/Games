// Headless simulation harness: plays complete runs through the real rules modules with a bot policy
// and records everything tests/balance.js reports. Pure Node, no DOM.
//
//   import { playInstrumented, aggregate } from './harness.js';
//   const rec = playInstrumented('seed-1', 'heuristic', { build: ['owl'] });
import { newRun, legalActions, applyAction, setOfferHook } from '../src/rules/engine.js';
import { POLICIES } from '../src/rules/bots.js';
import { SPIRIT_IDS } from '../src/rules/spirits.js';
import { generator, xmur3 } from '../src/rules/rng.js';
import { C } from '../src/rules/constants.js';

export { SPIRIT_IDS };
export const randomTrio = (i) => generator(xmur3('trio' + i)).shuffle(SPIRIT_IDS).slice(0, 3);

// Builds are assembled through the game's own encounters: the engine's offer hook makes the Dusk Gate
// offer the first pact and every later offer (waystones, tale offers) lead with the next unheld one.
// Spirit nodes keep their own spirit. Nothing in the state is rewritten mid-run.
// opts: { build: [ids], only: bool (decline every pact outside the build), walkAlone, noPacts, legacy, maxActions,
//         tier, firstRun, forceGhost (accept any ghost pact offered) }
export function playInstrumented(seed, policy, opts = {}) {
  const pol = typeof policy === 'function' ? policy : POLICIES[policy];
  if (!pol) throw new Error('unknown policy ' + policy);
  const bopts = {};
  if (opts.walkAlone) bopts.walkAlone = true;
  if (opts.noPacts) bopts.noPacts = true;
  if (opts.build) bopts.prefer = opts.build;
  // the planned build is offered first, through the engine's offer hook (never set by the game)
  const plan = opts.build ? opts.build.slice() : null;
  setOfferHook(plan ? (S) => plan.filter((p) => !S.pacts.includes(p)) : null);
  let S = newRun(seed, { mode: 'random', legacy: opts.legacy || [], tier: opts.tier || 0, firstRun: !!opts.firstRun });
  const R = {
    seed, won: false, fate: null, deathRegion: null, score: 0, oilEnd: 0, steps: 0, actions: 0,
    arrive: [], leave: [], minFrac: 1, below30: false, below30Region: null, behind: false,
    lights: [0, 0, 0], enc: {}, shades: {}, tales: {}, taleKind: { safe: 0, give: 0, gamble: 0, gated: 0 },
    standoffs: 0, banish: 0, slips: 0, withdraws: 0, ambush: 0, mercyUsed: 0, turns: 0,
    offered: {}, taken: {}, held: [], ghost: null, boons: [], darkBanished: false, darkHow: null, stuck: false,
    noLegal: false, minLegal: 99, ledger: {}, capEnd: 0, way: {},
  };
  const max = opts.maxActions || 3000;
  let afterGate = false;
  for (let k = 0; k < max && S.phase !== 'won' && S.phase !== 'lost'; k++) {
    const legal = legalActions(S);
    if (!legal.length) { R.noLegal = true; break; }
    R.minLegal = Math.min(R.minLegal, legal.length);
    // offers seen at decision time
    if (S.phase === 'gate') for (const id of S.encounter.offers) R.offered[id] = (R.offered[id] || 0) + 1;
    if (S.phase === 'spirit') R.offered[S.encounter.spiritId] = (R.offered[S.encounter.spiritId] || 0) + 1;
    if (S.phase === 'waystone') for (const id of S.encounter.offers) R.offered[id] = (R.offered[id] || 0) + 1;
    // forceGhost: take up any ghost's pact when one appears (balance runs for the legacy pacts)
    const a = opts.forceGhost && S.phase === 'ghost' ? legal.find((x) => x.choice === 'accept') : pol(S, legal, bopts);
    if (!a) throw new Error('policy returned nothing in phase ' + S.phase);
    const act = { ...a }; delete act.preview;
    // what was taken
    let tookPact = null;
    if (act.type === 'pact' && act.spirit) tookPact = act.spirit;
    if (act.type === 'spirit' && act.accept) tookPact = S.encounter.spiritId;
    if (act.type === 'waystone' && act.choice === 'commune' && act.spirit) tookPact = act.spirit;
    if (tookPact) R.taken[tookPact] = (R.taken[tookPact] || 0) + 1;
    if (act.type === 'step') R.lights[act.brightness]++;
    if (act.type === 'tale') {
      const c = S.encounter && S.encounter.taleId ? taleKind(S, act.choice) : null;
      if (c) R.taleKind[c]++;
    }
    const prevPhase = S.phase;
    const res = applyAction(S, act);
    const T = res.state;
    R.actions++;
    if (prevPhase === 'gate') afterGate = true;
    for (const e of res.events) {
      if (e.type === 'standoff') { if (!e.boss) { R.standoffs++; R.shades[e.shadeId] = (R.shades[e.shadeId] || 0) + 1; } }
      else if (e.type === 'banish') { if (e.boss) R.darkHow = 'banish'; else R.banish++; }
      else if (e.type === 'slip' && e.ok) { if (prevPhase === 'standoff' && S.standoff && S.standoff.boss) R.darkHow = 'slip'; else R.slips++; }
      else if (e.type === 'withdraw') { if (e.boss) R.darkHow = 'outlast'; else R.withdraws++; }
      else if (e.type === 'ambush') R.ambush++;
      else if (e.type === 'mercy') { R.mercyUsed++; if (S.standoff && S.standoff.boss) R.darkHow = 'mercy'; }
      else if (e.type === 'boon') R.boons.push(e.id);
      if (e.type === 'oil') R.ledger[e.why] = (R.ledger[e.why] || 0) + e.delta;
      else if (e.type === 'burn') R.ledger.burn = (R.ledger.burn || 0) - e.n;
    }
    if (prevPhase === 'standoff') R.turns++;
    if (act.type === 'step') {
      const n = T.map.nodes[T.pos];
      R.enc[n.type] = (R.enc[n.type] || 0) + 1;
      if (n.type === 'tale') R.tales[n.taleId] = (R.tales[n.taleId] || 0) + 1;
      if (n.type === 'waystone' || n.type === 'threshold') {
        R.arrive.push(T.oil / T.cap);
        R.arriveOil = R.arriveOil || []; R.arriveOil.push(T.oil);
        if (n.region <= 2 && T.oil < 0.3 * T.cap) R.behind = true;
      }
    }
    if (prevPhase === 'waystone') { R.leave.push(T.oil); const w = act.choice === 'commune' ? (act.spirit ? 'commune' : 'none') : act.choice; R.way[w] = (R.way[w] || 0) + 1; }
    if (afterGate && T.phase !== 'won') {
      const f = T.oil / T.cap;
      if (f < R.minFrac) R.minFrac = f;
      if (f < 0.3 && !R.below30) { R.below30 = true; R.below30Region = T.region; }
    }
    S = T;
  }
  if (S.phase !== 'won' && S.phase !== 'lost') R.stuck = true;
  R.won = S.phase === 'won';
  R.score = S.result ? S.result.total : 0;
  R.oilEnd = S.oil;
  R.capEnd = S.cap;
  R.steps = S.steps;
  R.held = S.pacts.slice();
  R.ghost = S.ghostPact ? S.ghostPact.id : null;
  R.darkBanished = !!S.darkBanished;
  if (!R.won && S.death) { R.fate = S.death.fate; R.deathRegion = S.death.fate === 'threshold' ? 5 : S.death.region; }
  if (!R.won && !S.death) R.deathRegion = -1;
  return R;
}

import { TALE } from '../src/rules/tales.js';
function taleKind(S, i) {
  const c = TALE[S.encounter.taleId].choices[i];
  if (c.gate) return 'gated';
  if (c.effects.some((e) => e.k === 'risk')) return 'gamble';
  if (c.effects.some((e) => e.k === 'oil' && e.n < 0)) return 'give';
  return 'safe';
}

// ---------------- aggregation ----------------
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (a, b) => (b ? (100 * a) / b : 0);
export function aggregate(recs) {
  const n = recs.length;
  const won = recs.filter((r) => r.won);
  const A = {
    n, win: pct(won.length, n), score: mean(recs.map((r) => r.score)), scoreWin: mean(won.map((r) => r.score)),
    oilEnd: mean(won.map((r) => r.oilEnd)), actions: mean(recs.map((r) => r.actions)), steps: mean(recs.map((r) => r.steps)),
    stuck: recs.filter((r) => r.stuck || r.noLegal).length,
    arrive: [0, 1, 2, 3, 4].map((g) => { const v = recs.filter((r) => r.arriveOil && r.arriveOil.length > g).map((r) => r.arriveOil[g]); return { n: v.length, oil: mean(v) }; }),
    leave: [0, 1, 2, 3].map((g) => mean(recs.filter((r) => r.leave.length > g).map((r) => r.leave[g]))),
    reach: [0, 1, 2, 3, 4].map((g) => pct(recs.filter((r) => r.arriveOil && r.arriveOil.length > g).length, n)),
    deaths: {}, fates: {}, mercy: pct(recs.filter((r) => r.mercyUsed > 0).length, n),
    below30: pct(recs.filter((r) => r.below30).length, n),
    below30Won: pct(recs.filter((r) => r.below30 && r.won).length, recs.filter((r) => r.below30).length),
    below30N: recs.filter((r) => r.below30).length,
    behind: pct(recs.filter((r) => r.behind).length, n),
    behindWon: pct(recs.filter((r) => r.behind && r.won).length, recs.filter((r) => r.behind).length),
    behindN: recs.filter((r) => r.behind).length,
    lights: [0, 1, 2].map((b) => pct(recs.reduce((a, r) => a + r.lights[b], 0), recs.reduce((a, r) => a + r.lights[0] + r.lights[1] + r.lights[2], 0))),
    standoffs: mean(recs.map((r) => r.standoffs)), banish: mean(recs.map((r) => r.banish)), slips: mean(recs.map((r) => r.slips)),
    withdraws: mean(recs.map((r) => r.withdraws)), ambush: mean(recs.map((r) => r.ambush)), turns: mean(recs.map((r) => r.turns)),
    dark: {}, enc: {}, shades: {}, tales: {}, taleKind: { safe: 0, give: 0, gamble: 0, gated: 0 },
    offered: {}, taken: {}, heldN: {}, heldWin: {}, boons: {}, ledger: {}, way: {}, capEnd: mean(recs.map((r) => r.capEnd)),
    pactsHeld: mean(recs.map((r) => r.held.length)),
  };
  for (const r of recs) {
    if (!r.won) { const k = r.deathRegion === 5 ? 'Threshold' : r.deathRegion >= 0 ? 'R' + (r.deathRegion + 1) : '?'; A.deaths[k] = (A.deaths[k] || 0) + 1; A.fates[r.fate] = (A.fates[r.fate] || 0) + 1; }
    if (r.darkHow) A.dark[r.darkHow] = (A.dark[r.darkHow] || 0) + 1;
    for (const [k, v] of Object.entries(r.enc)) A.enc[k] = (A.enc[k] || 0) + v;
    for (const [k, v] of Object.entries(r.shades)) A.shades[k] = (A.shades[k] || 0) + v;
    for (const [k, v] of Object.entries(r.tales)) A.tales[k] = (A.tales[k] || 0) + v;
    for (const k of Object.keys(A.taleKind)) A.taleKind[k] += r.taleKind[k];
    for (const [k, v] of Object.entries(r.offered)) A.offered[k] = (A.offered[k] || 0) + v;
    for (const [k, v] of Object.entries(r.taken)) A.taken[k] = (A.taken[k] || 0) + v;
    for (const p of r.held) { A.heldN[p] = (A.heldN[p] || 0) + 1; if (r.won) A.heldWin[p] = (A.heldWin[p] || 0) + 1; }
    for (const b of r.boons) A.boons[b] = (A.boons[b] || 0) + 1;
    for (const [k, v] of Object.entries(r.ledger)) A.ledger[k] = (A.ledger[k] || 0) + v / n;
    for (const [k, v] of Object.entries(r.way)) A.way[k] = (A.way[k] || 0) + v / n;
  }
  for (const k of Object.keys(A.enc)) A.enc[k] /= n;
  return A;
}
