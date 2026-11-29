// Turn-plan alpha-beta with iterative deepening (DESIGN 9.2).
import { hashState, cloneState } from '../rules/state.js';
import { applyMut, endTurnMut } from '../rules/apply.js';
import { doomedUnits, reachable, nextLevel, landOk, unitById, isLegal, canTower } from '../rules/query.js';
import { mulberry32 } from '../rules/rng.js';
import { evaluate, WIN_SCORE } from './eval.js';
import { generatePlans } from './plans.js';
import { etaContextFor } from './eta.js';
import { PROFILES } from './profiles.js';

const ABORT = { abort: true };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function terminal(s, me, ply) {
  if (s.winner === 2) return 0;
  return s.winner === me ? WIN_SCORE - ply : -WIN_SCORE + ply;
}

// chooseTurn(state, profile, budget{ms, nodes, salt}) -> { actions, depth, nodes, score, ms }
// salt (optional, tests only) varies the seeded noise of noisy profiles between otherwise identical games.
export function chooseTurn(state, profileIn, budget = {}) {
  const profile = typeof profileIn === 'string' ? PROFILES[profileIn] : profileIn;
  const t0 = now();
  const nodeLimit = budget.nodes ?? Infinity;
  const msLimit = budget.nodes != null && budget.ms == null ? Infinity : (budget.ms ?? profile.ms);
  const ctx = {
    eta: etaContextFor(state), profile, evals: 0, armed: false,
    rnd: profile.noise ? mulberry32((state.seed ^ Math.imul(state.round * 2 + state.turn + 1, 2654435761) ^ (budget.salt ? Math.imul(budget.salt | 0, 0x85ebca6b) : 0)) >>> 0) : null,
    check() { if (this.armed && (this.evals >= nodeLimit || now() - t0 > msLimit)) throw ABORT; },
  };
  const cache = new Map();
  const K = (ply) => profile.plans[Math.min(ply, profile.plans.length - 1)];
  const BW = (ply) => profile.beam[Math.min(ply, profile.beam.length - 1)];
  const getPlans = (s, ply) => {
    const key = hashState(s) + '|' + ply;
    let p = cache.get(key);
    if (!p) { p = generatePlans(s, K(ply), BW(ply), ctx); cache.set(key, p); }
    return p;
  };

  function negamax(s, depth, ply, alpha, beta) {
    if (s.winner >= 0) return terminal(s, s.turn, ply);
    if (depth === 0) return evaluate(s, s.turn, ctx);
    const me = s.turn;
    const plans = getPlans(s, ply);
    let best = -Infinity, bestIdx = 0;
    for (let i = 0; i < plans.length; i++) {
      const p = plans[i];
      let v;
      if (p.after.winner >= 0) v = terminal(p.after, me, ply + 1);
      else if (depth === 1) v = p.score;
      else v = -negamax(p.after, depth - 1, ply + 1, -beta, -alpha);
      if (v > best) { best = v; bestIdx = i; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    if (bestIdx > 0) { const [b] = plans.splice(bestIdx, 1); plans.unshift(b); }
    return best;
  }

  // depth 1 always completes
  const root = getPlans(state, 0);
  const me = state.turn;
  let chosen = root[0], chosenScore = root.length ? root[0].score : 0, depthDone = 1;
  if (!root.length) return { actions: [], depth: 0, nodes: ctx.evals, score: 0, ms: now() - t0 };
  if (profile.pickWithin > 0 && ctx.rnd) {
    const ok = root.filter((p) => p.score >= root[0].score - profile.pickWithin);
    chosen = ok[Math.floor(ctx.rnd() * ok.length)];
    chosenScore = chosen.score;
  }
  ctx.armed = true;
  for (let D = 2; D <= profile.maxDepth; D++) {
    try {
      let alpha = -Infinity, bestP = null;
      const order = root.slice();
      for (const p of order) {
        const v = p.after.winner >= 0 ? terminal(p.after, me, 1) : -negamax(p.after, D - 1, 1, -Infinity, -alpha);
        if (v > alpha || !bestP) { alpha = v; bestP = p; }
      }
      chosen = bestP; chosenScore = alpha; depthDone = D;
      const i = root.indexOf(bestP); if (i > 0) { root.splice(i, 1); root.unshift(bestP); }
      if (Math.abs(alpha) > WIN_SCORE / 2) break;
    } catch (e) {
      if (e !== ABORT) throw e;
      break;
    }
  }
  let rescued = 0;
  if (profile.strand) {
    const fixed = noStranding(state, root, chosen, ctx);
    if (fixed !== chosen) { rescued = 1; chosen = fixed; chosenScore = fixed.score; }
  }
  return { actions: chosen.actions, depth: depthDone, nodes: ctx.evals, score: chosenScore, ms: Math.round(now() - t0), rescued };
}

// ---- hard rule: never leave a unit to drown that could have reached dry ground ----
// A plan "strands" a unit when, after its actions, a land unit of ours stands on a hex the next tide step floods,
// and that unit was either safe at the start of the turn or could still have escaped. Units that were doomed
// whatever we did do not count.
function strandedBy(root, actions, me, excuse) {
  const c = cloneState(root, true);
  for (const a of actions) applyMut(c, a, null);
  let n = 0;
  for (const d of doomedUnits(c, me)) if (!excuse.has(d.unitId)) n++;
  return { n, state: c };
}
function finish(c, me, ctx) { const e = cloneState(c, true); endTurnMut(e, null); return { after: e, score: evaluate(e, me, ctx) }; }

// Save as many of `ids` as possible from state c: a small search over moving (or boarding) each of them to a safe
// stop, or raising a Stilt Tower where it stands; ties go to the better evaluation. Returns the actions added.
function rescue(c, ids, me, ctx) {
  const nl = nextLevel(c);
  const order = ids.filter((id) => { const u = unitById(c, id); return u && !u.done; });
  let best = null;
  const opts = (t, id) => {
    const u = unitById(t, id), out = [];
    if (!u || u.done) return out;
    if (!u.moved) for (const [h, info] of reachable(t, id)) if (info.stop && (info.board || landOk(t, h, nl))) out.push({ t: 'move', unit: id, to: h });
    if (canTower(t, u)) out.push({ t: 'tower', unit: id });
    return out;
  };
  const dfs = (t, k, acts) => {
    if (ctx.rescueBudget-- <= 0) return;
    if (k === order.length) {
      let n = 0; for (const d of doomedUnits(t, me)) if (ids.includes(d.unitId)) n++;
      if (best && n > best.n) return;
      const v = finish(t, me, ctx).score;
      if (!best || n < best.n || v > best.v) best = { n, v, acts: acts.slice() };
      return;
    }
    const o = opts(t, order[k]);
    for (const a of o) { const t2 = cloneState(t, true); applyMut(t2, a, null); acts.push(a); dfs(t2, k + 1, acts); acts.pop(); }
    if (!o.length || ctx.rescueBudget > 0) dfs(t, k + 1, acts); // or leave it
  };
  // most constrained units first
  order.sort((x, y) => opts(c, x).length - opts(c, y).length);
  dfs(c, 0, []);
  return best ? best.acts : [];
}
function applyAll(root, acts) { const c = cloneState(root, true); for (const a of acts) applyMut(c, a, null); return c; }

export function noStranding(root, plans, chosen, ctx) {
  const me = root.turn;
  if (nextLevel(root) === null || root.winner >= 0) return chosen;
  const excuse = new Set(doomedUnits(root, me).filter((d) => !d.canEscapeThisTurn).map((d) => d.unitId));
  const first = strandedBy(root, chosen.actions, me, excuse);
  if (!first.n) return chosen;
  ctx.armed = false; // the repair below is bounded (rescueBudget states in all) and must not abort
  ctx.rescueBudget = 3000;
  const rootAtRisk = doomedUnits(root, me).filter((d) => !excuse.has(d.unitId)).map((d) => d.unitId);
  const cands = [];
  const add = (acts) => {
    const c = applyAll(root, acts);
    let n = 0; for (const d of doomedUnits(c, me)) if (!excuse.has(d.unitId)) n++;
    cands.push({ actions: acts, n, ...finish(c, me, ctx) });
  };
  for (const p of [chosen, ...plans.filter((x) => x !== chosen)].slice(0, 5)) {
    const st = p === chosen ? first : strandedBy(root, p.actions, me, excuse);
    if (!st.n) { cands.push({ actions: p.actions, n: 0, after: p.after, score: p.score }); continue; }
    // (a) keep the plan, drop the stranded units' own actions (and anything no longer legal), then rescue them
    const bad = doomedUnits(st.state, me).filter((d) => !excuse.has(d.unitId)).map((d) => d.unitId);
    const keep = (skip) => { const c = cloneState(root, true), acts = []; for (const a of p.actions) { if (skip(a) || !isLegal(c, a)) continue; applyMut(c, a, null); acts.push(a); } return { c, acts }; };
    { const { c, acts } = keep((a) => a.unit && bad.includes(a.unit)); add(acts.concat(rescue(c, bad, me, ctx))); }
    // (b) rescue every unit at risk first (towers need shells the plan may spend), then the rest of the plan
    {
      const r = rescue(cloneState(root, true), rootAtRisk, me, ctx);
      const c = applyAll(root, r), acts = r.slice(), saved = new Set(r.map((a) => a.unit));
      for (const a of p.actions) { if ((a.unit && saved.has(a.unit)) || !isLegal(c, a)) continue; applyMut(c, a, null); acts.push(a); }
      add(acts);
    }
  }
  const alive = cands.filter((x) => x.score > -WIN_SCORE / 2);
  if (!alive.length) return chosen; // every alternative loses anyway
  const minN = Math.min(...alive.map((x) => x.n));
  if (minN >= first.n) return chosen;
  let best = null;
  for (const x of alive) if (x.n === minN && (!best || x.score > best.score)) best = x;
  return best;
}
