// Whole-turn plan generation by beam search over composite unit orders (DESIGN 9.2).
import { CONFIG } from '../rules/config.js';
import { cloneState, hashState } from '../rules/state.js';
import { applyMut, endTurnMut } from '../rules/apply.js';
import {
  reachable, recruitSpots, buildSpots, level, nextLevel, landOk, gridOf, unitCount, countOwned, isBed, unitById, occupancy,
} from '../rules/query.js';
import { evaluate } from './eval.js';

function actionsAt(s, u, h, mv, out, occ) {
  const g = gridOf(s), p = u.owner;
  for (const n of g.nb[h]) {
    const k = occ[n];
    if (k >= 0) { const e = s.units[k]; if (e.owner !== p && e.id !== u.id) out.push(mv ? [mv, { t: 'attack', unit: u.id, target: e.id }] : [{ t: 'attack', unit: u.id, target: e.id }]); }
  }
  if (u.type === 'skiff') return;
  const b = s.buildings[h];
  const wrap = (a) => out.push(mv ? [mv, a] : [a]);
  if (b) {
    if (b.type !== 'capital' && b.owner !== p && (b.type === 'beacon' || b.owner >= 0)) wrap({ t: 'seize', unit: u.id });
    return;
  }
  const e = s.map.elev[h];
  if (isBed(s, h)) { if (!s.bedsEmpty.includes(h) && e > level(s)) wrap({ t: 'harvest', unit: u.id }); return; }
  if (e >= 1 && e <= 4 && s.shells[p] >= CONFIG.buildings.tower.cost && countOwned(s, p, 'tower') < CONFIG.buildings.tower.limit) wrap({ t: 'tower', unit: u.id });
}

export function unitOrders(s, u) {
  const out = [];
  if (u.done) return out;
  const occ = occupancy(s).slice();
  if (!u.aboard) actionsAt(s, u, u.pos, null, out, occ);
  if (u.moved) return out;
  for (const [h, info] of reachable(s, u.id)) {
    if (!info.stop) continue;
    const mv = { t: 'move', unit: u.id, to: h };
    out.push([mv]);
    if (info.board) continue;
    // occupancy after the move: the unit has left its hex
    const k = occ[u.pos]; if (!u.aboard) occ[u.pos] = -1;
    actionsAt(s, u, h, mv, out, occ);
    if (!u.aboard) occ[u.pos] = k;
  }
  return out;
}

export function globalOrders(s, prof) {
  const p = s.turn, out = [], g = gridOf(s);
  const O = g.index(0, 0) >= 0 ? g.index(0, 0) : s.map.caps[1 - p];
  const nl = nextLevel(s) ?? level(s);
  if (unitCount(s, p) < CONFIG.unitCap) {
    const kinds = prof.recruit || (prof.skiffs ? ['warden', 'runner', 'skiff'] : ['warden', 'runner']);
    for (const kind of kinds) {
      if (s.shells[p] < CONFIG.units[kind].cost) continue;
      let spots = recruitSpots(s, p, kind);
      if (kind !== 'skiff') spots = spots.filter((i) => i !== s.map.caps[p] || spots.length === 1);
      spots.sort((a, b) => (landOk(s, b, nl) - landOk(s, a, nl)) || g.dist(a, O) - g.dist(b, O) || a - b);
      for (const at of spots.slice(0, 2)) out.push([{ t: 'recruit', kind, at }]);
    }
  }
  if (s.shells[p] >= CONFIG.buildings.village.cost && countOwned(s, p, 'village') < CONFIG.buildings.village.limit) {
    const spots = buildSpots(s, p, 'village').sort((a, b) => s.map.elev[b] - s.map.elev[a] || g.dist(a, s.map.caps[p]) - g.dist(b, s.map.caps[p]) || a - b);
    for (const at of spots.slice(0, 3)) out.push([{ t: 'build', kind: 'village', at }]);
  }
  if (prof.skiffs && s.shells[p] >= CONFIG.buildings.shipyard.cost && countOwned(s, p, 'shipyard') < 1) {
    const spots = buildSpots(s, p, 'shipyard').sort((a, b) => s.map.elev[b] - s.map.elev[a] || g.dist(a, O) - g.dist(b, O) || a - b);
    for (const at of spots.slice(0, 2)) out.push([{ t: 'build', kind: 'shipyard', at }]);
  }
  return out;
}

export function allOrders(s, prof) {
  const out = globalOrders(s, prof);
  const p = s.turn;
  const ids = s.units.filter((u) => u.owner === p && !u.done).map((u) => u.id);
  for (const id of ids) { const u = unitById(s, id); if (u) for (const o of unitOrders(s, u)) out.push(o); }
  return out;
}

function finishPlan(acts, s, me, ctx) {
  const c = cloneState(s, true);
  endTurnMut(c, null);
  return { actions: acts, after: c, score: evaluate(c, me, ctx), hash: hashState(c) };
}

function applyOrder(s, order) { const c = cloneState(s, true); for (const a of order) applyMut(c, a, null); return c; }

// Forced candidates: step onto an empty enemy capital; hit an invader on our capital as hard as possible.
function forcedPlans(root, me, ctx) {
  const out = [];
  const ecap = root.map.caps[1 - me], mycap = root.map.caps[me];
  const occ = root.units.find((u) => u.pos === ecap && !u.aboard);
  if (!occ) {
    for (const u of root.units) {
      if (u.owner !== me || u.type === 'skiff' || u.done || u.moved) continue;
      const r = reachable(root, u.id).get(ecap);
      if (r && r.stop) { const mv = { t: 'move', unit: u.id, to: ecap }; out.push(finishPlan([mv], applyOrder(root, [mv]), me, ctx)); break; }
    }
  }
  // late and short of a beacon majority (Hard): send the unit with the lowest ETA towards a beacon it does not own
  const prof = ctx.profile, roundsLeft = root.tide.length - root.round;
  const bc = root.map.beacons.filter((h) => root.buildings[h] && root.buildings[h].owner === me).length;
  if (prof.lastCrossing && roundsLeft <= 10 && bc <= root.map.beacons.length / 2) {
    const E = ctx.eta, nl = nextLevel(root) ?? level(root);
    const targets = root.map.beacons.filter((h) => root.buildings[h].owner !== me);
    let best = null;
    for (const u of root.units) {
      if (u.owner !== me || u.type === 'skiff' || u.done || u.moved || u.aboard) continue;
      for (const b of targets) {
        const e = E.eta(u.type, [b], root.round, u.pos);
        if (e < 9 && (!best || e < best.e)) best = { u, b, e };
      }
    }
    if (best) {
      let to = -1, toE = 99;
      for (const [h, info] of reachable(root, best.u.id)) {
        if (!info.stop || info.board || !landOk(root, h, nl)) continue;
        const e = h === best.b ? 0 : E.eta(best.u.type, [best.b], root.round + 1, h);
        if (e < toE) { toE = e; to = h; }
      }
      if (to >= 0) {
        const acts = [{ t: 'move', unit: best.u.id, to }];
        const c = applyOrder(root, acts);
        const b = c.buildings[to];
        if (b && b.type === 'beacon' && b.owner !== me) { applyMut(c, { t: 'seize', unit: best.u.id }, null); acts.push({ t: 'seize', unit: best.u.id }); }
        out.push(finishPlan(acts, c, me, ctx));
      }
    }
  }
  const inv = root.units.find((u) => u.pos === mycap && !u.aboard && u.owner !== me);
  if (inv) {
    let s = cloneState(root, true); const acts = [];
    const g = gridOf(root);
    for (let guard = 0; guard < 8; guard++) {
      const tgt = s.units.find((x) => x.id === inv.id); if (!tgt) break;
      let bestOrder = null, bestDmg = 0;
      for (const u of s.units) {
        if (u.owner !== me || u.done || u.aboard) continue;
        const opts = [];
        if (g.nb[u.pos].includes(mycap)) opts.push([]);
        if (!u.moved) for (const [h, info] of reachable(s, u.id)) if (info.stop && !info.board && g.nb[h].includes(mycap)) opts.push([{ t: 'move', unit: u.id, to: h }]);
        for (const o of opts) {
          const c = applyOrder(s, o); const att = c.units.find((x) => x.id === u.id);
          const ea = att.type === 'skiff' ? -1 : c.map.elev[att.pos];
          const dmg = Math.max(1, CONFIG.units[att.type].atk + (ea > c.map.elev[mycap] ? 1 : 0));
          if (dmg > bestDmg) { bestDmg = dmg; bestOrder = [...o, { t: 'attack', unit: u.id, target: inv.id }]; }
        }
      }
      if (!bestOrder) break;
      s = applyOrder(s, bestOrder); acts.push(...bestOrder);
    }
    if (acts.length) out.push(finishPlan(acts, s, me, ctx));
  }
  return out;
}

export function generatePlans(root, K, beamWidth, ctx) {
  const me = root.turn, prof = ctx.profile;
  const start = cloneState(root, true);
  let beam = [{ s: start, acts: [], v: evaluate(start, me, ctx) }];
  const finished = [];
  const seen = new Set([hashState(start)]);
  const maxLevels = root.units.filter((u) => u.owner === me).length + 4;
  for (let lv = 0; lv < maxLevels && beam.length; lv++) {
    const children = [];
    for (const e of beam) {
      finished.push(e);
      for (const order of allOrders(e.s, prof)) {
        const c = applyOrder(e.s, order);
        const h = hashState(c);
        if (seen.has(h)) continue;
        seen.add(h);
        const v = evaluate(c, me, ctx);
        if (v > e.v + 0.01) children.push({ s: c, acts: e.acts.concat(order), v });
      }
    }
    children.sort((a, b) => b.v - a.v);
    beam = children.slice(0, beamWidth);
  }
  for (const e of beam) finished.push(e);
  const plans = []; const seenEnd = new Set();
  for (const e of finished) {
    const p = finishPlan(e.acts, e.s, me, ctx);
    if (seenEnd.has(p.hash)) continue; seenEnd.add(p.hash); plans.push(p);
  }
  plans.sort((a, b) => b.score - a.score);
  const top = plans.slice(0, K);
  for (const f of forcedPlans(root, me, ctx)) if (!seenEnd.has(f.hash) || !top.some((p) => p.hash === f.hash)) { if (!top.some((p) => p.hash === f.hash)) top.push(f); }
  top.sort((a, b) => b.score - a.score);
  return top;
}
