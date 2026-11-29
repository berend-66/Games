// node tests/property.test.mjs [games=300] — randomized property tests of the rules and the AI.
// Plays seeded random-vs-random and random-vs-AI games and checks invariants after every single action:
//  1. no land unit outside a Skiff stands on an underwater hex without a Stilt Tower (after every resolution);
//     no Skiff floats on a building; one unit per hex; cargo/aboard links agree; unit cap; shells >= 0;
//  2. applyAction never mutates its input; illegal (fuzzed) actions throw and leave the state unchanged;
//  3. legalActions and isLegal agree (every listed action is legal; every fuzzed action isLegal accepts is listed);
//  4. undo (the controller's stack of pre-action states) restores the exact turn-start state, byte for byte;
//  5. replaying the action log reproduces the final hashState; serialize/deserialize round-trips;
//  6. every game terminates with a winner by the end of round 24, the round counter never exceeds 24;
//  7. the AI (all three levels, small node budgets) only returns legal action lists from random positions,
//     and those lists never leave more units to drown at the next tide than necessary: the count is compared with
//     an exhaustive search over moving each unit at risk to a safe stop (or boarding) or raising a tower in place,
//     so units that are each escapable but cannot all fit on the few safe hexes are not counted against the AI.
import * as L from '../src/rules/index.js';
import { chooseTurn } from '../src/ai/search.js';

const GAMES = +(process.argv[2] || 300);
let pass = 0, fail = 0; const failures = {};
const ok = (c, m) => { if (c) pass++; else { fail++; failures[m] = (failures[m] || 0) + 1; if (failures[m] <= 3) console.error('FAIL:', m); } };
const js = (s) => JSON.stringify(s);

// Fewest of the player's at-risk units (doomed but individually escapable) that must drown, by exhaustive search
// over moves to safe stops and towers in place; null if the search exceeds its bound.
function minStranded(s, ids) {
  const p = s.turn, nl = L.nextLevel(s);
  let best = ids.length, steps = 0;
  const dfs = (t, left) => {
    if (++steps > 50000) return;
    let n = 0; for (const d of L.doomedUnits(t, p)) if (ids.includes(d.unitId)) n++;
    if (n < best) best = n;
    if (!best) return;
    for (const id of left) {
      const u = L.unitById(t, id), rest = left.filter((x) => x !== id);
      for (const [h, i] of L.reachable(t, id)) if (i.stop && (i.board || L.landOk(t, h, nl))) dfs(L.applyAction(t, { t: 'move', unit: id, to: h }).state, rest);
      if (L.canTower(t, u)) dfs(L.applyAction(t, { t: 'tower', unit: id }).state, rest);
    }
  };
  dfs(s, ids);
  return steps > 50000 ? null : best;
}

function invariants(s, tag) {
  const lvl = L.level(s);
  const seen = new Map();
  const count = [0, 0];
  let bad = '';
  for (const u of s.units) {
    count[u.owner]++;
    if (u.aboard) {
      const b = L.unitById(s, u.aboard);
      if (!b || b.type !== 'skiff' || b.cargo !== u.id || b.pos !== u.pos || b.owner !== u.owner) bad ||= 'aboard link broken';
      continue;
    }
    if (seen.has(u.pos)) bad ||= 'two units on one hex';
    seen.set(u.pos, u.id);
    if (u.type === 'skiff') {
      const b = s.buildings[u.pos];
      if (b) bad ||= 'skiff on a building' + (process.env.DBG ? ' ' + b.type + ' elev ' + s.map.elev[u.pos] + ' lvl ' + lvl + ' owner ' + b.owner + '/' + u.owner : '');
      if (u.cargo) { const c = L.unitById(s, u.cargo); if (!c || c.aboard !== u.id) bad ||= 'cargo link broken'; }
    } else if (!L.landOk(s, u.pos, lvl)) bad ||= `land unit on flooded hex (elev ${s.map.elev[u.pos]}, level ${lvl})`;
    if (u.hp <= 0 || u.hp > L.CONFIG.units[u.type].hp) bad ||= 'hp out of range';
  }
  if (count[0] > L.CONFIG.unitCap || count[1] > L.CONFIG.unitCap) bad ||= 'unit cap exceeded';
  if (s.shells[0] < 0 || s.shells[1] < 0) bad ||= 'negative shells';
  if (s.round < 1 || s.round > s.tide.length) bad ||= 'round out of range';
  ok(!bad, `${tag}: ${bad || 'invariants'}`);
}

function fuzzAction(s, rnd) {
  const ids = s.units.map((u) => u.id).concat([0, 999]);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const g = L.gridOf(s);
  const hex = () => (rnd() < 0.1 ? -1 : pick(g.cells));
  switch (Math.floor(rnd() * 7)) {
    case 0: return { t: 'move', unit: pick(ids), to: hex() };
    case 1: return { t: 'attack', unit: pick(ids), target: pick(ids) };
    case 2: return { t: 'seize', unit: pick(ids) };
    case 3: return { t: 'harvest', unit: pick(ids) };
    case 4: return { t: 'tower', unit: pick(ids) };
    case 5: return { t: 'recruit', kind: pick(['runner', 'warden', 'skiff', 'dragon']), at: hex() };
    default: return { t: 'build', kind: pick(['village', 'shipyard', 'tower', 'capital']), at: hex() };
  }
}

const key = (a) => js(a);
let games = 0, actionsChecked = 0, fuzzed = 0, fuzzLegal = 0, undoChecks = 0, aiChecks = 0, aiDrownSkips = 0, forcedLosses = 0, unboundedChecks = 0;
const t0 = Date.now();
for (let gi = 0; gi < GAMES; gi++) {
  const seed = 900000 + gi * 7;
  const rnd = L.mulberry32(seed ^ 0x5bd1e995);
  // every 6th game: Coral is the Easy AI, so positions with real armies and fights also get checked
  const aiSide = gi % 6 === 0 ? 0 : gi % 6 === 3 ? 1 : -1;
  let s = L.createGame({ seed });
  invariants(s, 'start');
  const log = [];
  let turnStart = s, stack = [];
  let steps = 0;
  while (s.winner < 0) {
    if (++steps > 5000) { ok(false, 'game did not terminate'); break; }
    let a;
    if (s.turn === aiSide) {
      const r = chooseTurn(s, 'easy', { nodes: 3000 });
      for (const x of r.actions) {
        ok(L.isLegal(s, x), 'AI action legal in game');
        const before = js(s); const res = L.applyAction(s, x); ok(js(s) === before, 'applyAction leaves input untouched');
        stack.push(s); s = res.state; log.push(x); invariants(s, 'after AI action'); actionsChecked++;
      }
      a = { t: 'endTurn' };
    } else {
      const legal = L.legalActions(s);
      // 3. legal list vs isLegal, and fuzzed actions
      if (rnd() < 0.25) {
        for (const x of legal) ok(L.isLegal(s, x), 'listed action is legal');
        const set = new Set(legal.map(key));
        for (let k = 0; k < 6; k++) {
          const f = fuzzAction(s, rnd); fuzzed++;
          if (L.isLegal(s, f)) { fuzzLegal++; ok(set.has(key(f)), 'isLegal action is in legalActions: ' + key(f)); continue; }
          const before = js(s);
          let threw = false; try { L.applyAction(s, f); } catch { threw = true; }
          ok(threw, 'illegal action throws'); ok(js(s) === before, 'state unchanged after illegal action');
        }
      }
      const nonEnd = legal.filter((x) => x.t !== 'endTurn');
      a = !nonEnd.length || rnd() < 0.18 ? { t: 'endTurn' } : nonEnd[Math.floor(rnd() * nonEnd.length)];
    }
    if (a.t !== 'endTurn') {
      const before = js(s);
      const res = L.applyAction(s, a);
      ok(js(s) === before, 'applyAction leaves input untouched');
      stack.push(s); s = res.state; log.push(a); actionsChecked++;
      invariants(s, 'after ' + a.t);
      // 4. undo: occasionally pop the whole stack back to the turn start and replay
      if (rnd() < 0.04 && stack.length) {
        const n = stack.length;
        let u = s; const redo = [];
        while (stack.length) { u = stack.pop(); redo.push(u); }
        ok(js(u) === js(turnStart) && L.hashState(u) === L.hashState(turnStart), 'undo restores the exact turn-start state');
        undoChecks++;
        // replay the same actions from the restored start: must land on the same state again
        let r2 = u; const myActs = log.slice(log.length - n);
        for (const x of myActs) r2 = L.applyAction(r2, x).state;
        ok(js(r2) === js(s), 'redo after undo reproduces the state');
        stack = redo.reverse();
      }
    } else {
      const res = L.applyAction(s, a); s = res.state; log.push(a); actionsChecked++;
      invariants(s, 'after tide/turn resolution');
      turnStart = s; stack = [];
      // 7. AI legality from random mid-game positions
      if (s.winner < 0 && rnd() < 0.05) {
        const prof = ['easy', 'medium', 'hard'][aiChecks % 3];
        const r = chooseTurn(s, prof, { nodes: prof === 'easy' ? 2000 : 5000 });
        let t = s, legalAll = true;
        for (const x of r.actions) { if (!L.isLegal(t, x)) { legalAll = false; break; } t = L.applyAction(t, x).state; }
        ok(legalAll, `${prof} AI returns only legal actions from a random position`);
        if (legalAll) {
          // units the AI could have saved must not be left to drown
          const doomed = L.doomedUnits(s, s.turn).filter((d) => d.canEscapeThisTurn).map((d) => d.unitId);
          const left = L.doomedUnits(t, t.turn).map((d) => d.unitId).filter((id) => doomed.includes(id));
          if (left.length) {
            const need = minStranded(s, doomed);
            if (need === null) unboundedChecks++;
            else if (need > 0) forcedLosses += need;
            if (need !== null && left.length > need) { aiDrownSkips++; if (process.env.LT_DEBUG) (await import('node:fs')).writeFileSync(process.env.LT_DEBUG, JSON.stringify(s)); }
            ok(need === null || left.length <= need, `${prof} AI leaves no more units to drown than necessary (seed ${seed}, round ${s.round}, units ${left}, unavoidable ${need})`);
          }
        }
        aiChecks++;
      }
    }
  }
  ok(s.winner >= 0, 'game ends with a result');
  ok(s.round <= 24 && (s.winReason === 'capital' || s.round === 24), 'game ends by round 24');
  // 5. replay and serialization
  let r = L.createGame({ seed });
  for (const x of log) r = L.applyAction(r, x).state;
  ok(L.hashState(r) === L.hashState(s), 'replaying the action log reproduces hashState');
  ok(L.hashState(L.deserialize(L.serialize(s))) === L.hashState(s), 'serialize round-trips');
  games++;
}
console.log(`property: ${games} games, ${actionsChecked} actions checked, ${fuzzed} fuzzed actions (${fuzzLegal} happened to be legal), ${undoChecks} undo checks, ${aiChecks} AI positions (${aiDrownSkips} left more units to drown than necessary; ${forcedLosses} unavoidable losses where safe hexes ran out; ${unboundedChecks} too large to check), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`property: ${pass} passed, ${fail} failed`);
if (fail) { console.log(failures); process.exit(1); }
