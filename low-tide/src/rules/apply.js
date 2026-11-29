import { CONFIG } from './config.js';
import { cloneState, makeUnit, startTurnEffects } from './state.js';
import { unitById, reachable, pathTo, damageOf, isLegal, landOk, level, gridOf, beaconCount, holdings } from './query.js';

function removeUnit(s, u, events, cause) {
  const ids = [u.id];
  if (u.cargo) ids.push(u.cargo);
  for (const id of ids) {
    const x = unitById(s, id);
    if (!x) continue;
    if (cause === 'combat') s.stats.lostCombat[x.owner]++;
    if (events) events.push({ type: 'died', unit: x.id, hex: u.pos, owner: x.owner, unitType: x.type, cause });
  }
  s.units = s.units.filter((x) => !ids.includes(x.id));
}

// Mutating apply; no validation. events may be null (AI search).
export function applyMut(s, a, events) {
  const p = s.turn;
  switch (a.t) {
    case 'move': {
      const u = unitById(s, a.unit);
      const from = u.pos;
      let path = null;
      if (events) path = u.aboard ? [unitById(s, u.aboard).pos, a.to] : pathTo(s, u.id, a.to);
      if (u.aboard) { const boat = unitById(s, u.aboard); boat.cargo = 0; u.aboard = 0; if (events) events.push({ type: 'disembarked', unit: u.id, boat: boat.id }); }
      let boat = null;
      for (const x of s.units) if (x.pos === a.to && !x.aboard && x.type === 'skiff' && x.id !== u.id) { boat = x; break; }
      u.pos = a.to; u.moved = true;
      if (boat && u.type !== 'skiff') {
        boat.cargo = u.id; u.aboard = boat.id; u.done = true;
        if (events) events.push({ type: 'moved', unit: u.id, from, to: a.to, path, owner: u.owner }, { type: 'boarded', unit: u.id, boat: boat.id });
        return;
      }
      if (u.cargo) { const c = unitById(s, u.cargo); if (c) c.pos = a.to; }
      if (events) events.push({ type: 'moved', unit: u.id, from, to: a.to, path, owner: u.owner });
      return;
    }
    case 'attack': {
      const u = unitById(s, a.unit), d = unitById(s, a.target);
      const { damage } = damageOf(s, u, u.pos, d);
      u.done = true; u.moved = true;
      d.hp -= damage;
      let counter = 0;
      const ev = events ? { type: 'attacked', unit: u.id, target: d.id, from: u.pos, hex: d.pos, damage, counter: 0, killed: d.hp <= 0 } : null;
      if (events) events.push(ev);
      if (d.hp <= 0) removeUnit(s, d, events, 'combat');
      else {
        counter = Math.max(0, CONFIG.units[d.type].atk - 1);
        if (counter > 0) {
          u.hp -= counter;
          if (ev) { ev.counter = counter; ev.attackerKilled = u.hp <= 0; }
          if (u.hp <= 0) removeUnit(s, u, events, 'combat');
        }
      }
      return;
    }
    case 'seize': {
      const u = unitById(s, a.unit); const b = s.buildings[u.pos];
      const from = b.owner; b.owner = p; u.done = true; u.moved = true;
      if (events) events.push({ type: 'seized', unit: u.id, hex: u.pos, building: b.type, from, owner: p });
      return;
    }
    case 'harvest': {
      const u = unitById(s, a.unit);
      s.shells[p] += CONFIG.bedYield; s.stats.earned[p] += CONFIG.bedYield;
      s.bedsEmpty.push(u.pos); s.bedsEmpty.sort((x, y) => x - y);
      u.done = true; u.moved = true;
      if (events) events.push({ type: 'harvested', unit: u.id, hex: u.pos, amount: CONFIG.bedYield, player: p });
      return;
    }
    case 'tower': {
      const u = unitById(s, a.unit);
      s.shells[p] -= CONFIG.buildings.tower.cost;
      s.buildings[u.pos] = { type: 'tower', owner: p };
      u.done = true; u.moved = true;
      if (events) events.push({ type: 'built', kind: 'tower', hex: u.pos, owner: p });
      return;
    }
    case 'recruit': {
      s.shells[p] -= CONFIG.units[a.kind].cost;
      const u = makeUnit(s, a.kind, p, a.at, CONFIG.readyOnCapital && a.at === s.map.caps[p]);
      if (s.stats.recruited) s.stats.recruited[p]++;
      if (events) events.push({ type: 'recruited', unit: u.id, kind: a.kind, hex: a.at, owner: p });
      return;
    }
    case 'build': {
      s.shells[p] -= CONFIG.buildings[a.kind].cost;
      s.buildings[a.at] = { type: a.kind, owner: p };
      if (events) events.push({ type: 'built', kind: a.kind, hex: a.at, owner: p });
      return;
    }
    case 'endTurn':
      endTurnMut(s, events);
      return;
    default:
      throw new Error('unknown action ' + a.t);
  }
}

export function scoreGame(s, events) {
  const c = beaconCount(s);
  if (c[0] !== c[1]) { s.winner = c[0] > c[1] ? 0 : 1; s.winReason = 'beacons'; }
  else {
    const h = [holdings(s, 0), holdings(s, 1)];
    if (h[0] !== h[1]) { s.winner = h[0] > h[1] ? 0 : 1; s.winReason = 'holdings'; }
    else { s.winner = 2; s.winReason = 'draw'; }
  }
  if (events) events.push({ type: 'gameOver', winner: s.winner, reason: s.winReason, beacons: c, holdings: [holdings(s, 0), holdings(s, 1)] });
}

// Tide step at the start of a round (DESIGN 2.3 step 1).
export function tideStep(s, events) {
  const lvl = level(s), prev = s.tide[s.round - 2];
  const g = gridOf(s);
  if (events) {
    let flooded = 0, surfaced = 0;
    for (const i of g.cells) { const e = s.map.elev[i]; if (e > prev && e <= lvl) flooded++; else if (e <= prev && e > lvl) surfaced++; }
    events.push({ type: 'tide', from: prev, to: lvl, round: s.round, flooded, surfaced });
  }
  const dead = [];
  for (const u of s.units) {
    if (u.type === 'skiff' || u.aboard) continue;
    if (!landOk(s, u.pos, lvl)) dead.push(u);
  }
  for (const u of dead) {
    s.stats.drowned[u.owner]++;
    if (events) events.push({ type: 'drowned', unit: u.id, hex: u.pos, owner: u.owner, unitType: u.type });
  }
  if (dead.length) { const ids = new Set(dead.map((u) => u.id)); s.units = s.units.filter((u) => !ids.has(u.id)); }
  if (s.bedsEmpty.length) {
    const keep = [];
    for (const b of s.bedsEmpty) { if (s.map.elev[b] <= lvl) { if (events) events.push({ type: 'bedRefilled', hex: b }); } else keep.push(b); }
    s.bedsEmpty = keep;
  }
  if (events) for (const u of s.units) if (u.type === 'skiff' && s.map.elev[u.pos] > lvl && !(s.map.elev[u.pos] > prev)) events.push({ type: 'beached', unit: u.id, hex: u.pos });
}

export function endTurnMut(s, events) {
  if (s.winner >= 0) return;
  if (events) events.push({ type: 'turnEnd', player: s.turn, round: s.round });
  if (s.turn === 0) { s.turn = 1; startTurnEffects(s, events); return; }
  if (s.stats.beaconHistory) s.stats.beaconHistory.push(beaconCount(s));
  if (s.round >= s.tide.length) { scoreGame(s, events); return; }
  s.round++; s.turn = 0;
  tideStep(s, events);
  startTurnEffects(s, events);
}

// Pure API: returns a new state; throws on an illegal action (input state untouched).
export function applyAction(state, action) {
  if (!isLegal(state, action)) throw new Error('illegal action ' + JSON.stringify(action));
  const s = cloneState(state);
  const events = [];
  applyMut(s, action, events);
  return { state: s, events };
}

export function endTurn(state) { return applyAction(state, { t: 'endTurn' }); }

// Enemy land units that could walk onto p's empty capital in the opponent's next turn and survive the militia
// (the warning on p's End Turn sheet). Passengers cannot land on a capital directly, so only walkers count.
export function capitalThreats(s, p) {
  if (s.winner >= 0 || s.turn !== p) return [];
  const cap = s.map.caps[p];
  if (s.units.some((u) => u.pos === cap && !u.aboard)) return [];
  let t = s;
  try { t = applyAction(s, { t: 'endTurn' }).state; } catch { return []; }
  if (t.winner >= 0 || t.turn === p) return [];
  const out = [];
  for (const u of t.units) {
    if (u.owner === p || u.type === 'skiff' || u.aboard || u.hp <= CONFIG.militia) continue;
    const r = reachable(t, u.id).get(cap);
    if (r && r.stop && !r.board) out.push({ unitId: u.id, hex: u.pos, type: u.type });
  }
  return out;
}
