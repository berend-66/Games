// node tests/ai.test.mjs — AI determinism, legality and tide sense (DESIGN checks 3 and parts of 4).
import * as L from '../src/rules/index.js';
import { chooseTurn } from '../src/ai/search.js';
import { EtaContext } from '../src/ai/eta.js';
import { evaluate } from '../src/ai/eval.js';
import { PROFILES } from '../src/ai/profiles.js';
import { playMatch } from './lib/sim.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
const g = L.makeGrid(6), H = (q, r) => g.index(q, r);

// 1. determinism: same seed + same actions -> same hash; node-budget AI repeats itself
for (const prof of ['easy', 'medium', 'hard']) {
  const s = L.createGame({ seed: 31337 });
  const a = chooseTurn(s, prof, { nodes: 4000 }), b = chooseTurn(s, prof, { nodes: 4000 });
  ok(JSON.stringify(a.actions) === JSON.stringify(b.actions), `${prof}: identical actions with node budget`);
}
{
  let s1 = L.createGame({ seed: 99 }), s2 = L.createGame({ seed: 99 });
  const log = [];
  for (let t = 0; t < 10; t++) {
    const r = chooseTurn(s1, t % 2 ? 'medium' : 'easy', { nodes: 3000 });
    for (const a of [...r.actions, { t: 'endTurn' }]) { log.push(a); s1 = L.applyAction(s1, a).state; }
  }
  for (const a of log) s2 = L.applyAction(s2, a).state;
  ok(L.hashState(s1) === L.hashState(s2), 'replaying the action list gives the same hashState');
}

// 2. every AI action is legal over full games (applyAction throws otherwise)
for (const seed of [1, 2, 3]) {
  let s = L.createGame({ seed }); let n = 0, illegal = 0;
  while (s.winner < 0 && n++ < 60) {
    const r = chooseTurn(s, seed === 3 ? 'hard' : 'medium', { nodes: 5000 });
    for (const a of r.actions) { if (!L.isLegal(s, a)) { illegal++; break; } s = L.applyAction(s, a).state; }
    s = L.applyAction(s, { t: 'endTurn' }).state;
  }
  ok(illegal === 0 && s.winner >= 0, `seed ${seed}: full game, all AI actions legal, ends (winner ${s.winner}, ${s.winReason})`);
}

// 3. tide sense on a hand-made board
function board(o) {
  const s = L.createGame({ seed: 5 });
  const el = new Array(g.N).fill(-1); for (const c of g.cells) el[c] = o.elev ?? 0;
  const caps = [H(0, 6), H(0, -6)];
  for (const [hx, v] of o.set || []) el[hx] = v;
  for (const c of caps) el[c] = 5;
  s.map = { radius: 6, elev: el, caps, beacons: o.beacons || [], beds: [], shape: 'test' };
  for (const b of s.map.beacons) el[b] = 5;
  s.tide = o.tide; s.round = 1; s.turn = 0; s.shells = [0, 0]; s.units = []; s.nextId = 1; s.bedsEmpty = [];
  s.buildings = { [caps[0]]: { type: 'capital', owner: 0 }, [caps[1]]: { type: 'capital', owner: 1 } };
  for (const b of s.map.beacons) s.buildings[b] = { type: 'beacon', owner: -1 };
  for (const [type, owner, hx] of o.units || []) L.makeUnit(s, type, owner, hx, true);
  return s;
}
const homeSet = [];
for (const c of g.within(H(0, 6), 2)) homeSet.push([c, 4]);
for (const c of g.within(H(0, -6), 2)) homeSet.push([c, 4]);
{
  // a runner standing on Flats with Low coming must walk back to the Shore
  const set = [...homeSet, [H(0, 2), 1], [H(0, 3), 2], [H(0, 4), 3], [H(0, 1), 1], [H(0, 0), 1]];
  for (const prof of ['easy', 'medium', 'hard']) {
    const s = board({ set, tide: [0, 1, 1, 1, 1, 1, 1, 1], units: [['runner', 0, H(0, 2)], ['warden', 1, H(0, -6)]] });
    const r = chooseTurn(s, prof, { nodes: 4000 });
    let t = s; for (const a of r.actions) t = L.applyAction(t, a).state;
    ok(L.doomedUnits(t, 0).length === 0, `${prof}: does not leave a unit to drown at the next tide step`);
  }
}
{
  // steps onto an empty enemy capital when it can
  const set = [...homeSet];
  const s = board({ set, tide: new Array(8).fill(0), units: [['warden', 0, H(0, -4)], ['warden', 1, H(3, -3)]] });
  for (const c of g.cells) if (s.map.elev[c] === 0) s.map.elev[c] = 3;
  for (const prof of ['medium', 'hard']) {
    const r = chooseTurn(s, prof, { nodes: 8000 });
    ok(r.actions.some((a) => a.t === 'move' && a.to === H(0, -6)), `${prof}: moves onto the empty enemy capital`);
  }
}
{
  // attacks an invader standing on its capital
  const s = board({ set: homeSet, tide: new Array(8).fill(0), units: [['warden', 1, H(0, 6)], ['warden', 0, H(1, 5)], ['warden', 0, H(-1, 6)]] });
  for (const c of g.cells) if (s.map.elev[c] === 0) s.map.elev[c] = 3;
  s.units.find((u) => u.owner === 1).hp = 2;
  const r = chooseTurn(s, 'medium', { nodes: 8000 });
  ok(r.actions.filter((a) => a.t === 'attack').length >= 1, 'medium: attacks the invader on its capital');
}

// 4. ETA tables: a bar crossing is open only at the right time
{
  const set = [...homeSet, [H(0, 3), 4], [H(0, 2), 4], [H(0, -2), 4], [H(0, -3), 4]];
  for (let r = 1; r >= -1; r--) set.push([H(0, r), 1]); // a three-hex Flats bar between the islands
  const s = board({ set, tide: [2, 1, 0, 0, 1, 2, 3, 3], units: [] });
  const E = new EtaContext(s);
  const from = H(0, 2), to = H(0, -2);
  ok(E.eta('runner', [to], 2, from) === 3, 'from round 2 (Low) the best plan is to wait one round, then cross: ETA 3');
  ok(E.eta('runner', [to], 3, from) === 2, 'runner crosses the bar in 2 turns starting at the first Ebb round (' + E.eta('runner', [to], 3, from) + ')');
  ok(E.eta('runner', [to], 4, from) > 2, 'starting at the second Ebb round it cannot finish before the flood (' + E.eta('runner', [to], 4, from) + ')');
  ok(E.eta('runner', [to], 5, from) >= 9 || E.eta('runner', [to], 5, from) > 4, 'no crossing when starting after the ebb');
}

// 4b. review fixes: objective pull is shared, Spring lookahead, Hard is not passive
{
  // three own units next to an unlit beacon: lighting it must be worth more than keeping it as a "pull"
  const set = [...homeSet];
  const s = board({ set, beacons: [H(0, 0)], tide: new Array(24).fill(0), units: [['warden', 1, H(0, 0)], ['runner', 1, H(1, 0)], ['runner', 1, H(0, 1)], ['runner', 1, H(-1, 1)], ['warden', 0, H(0, 6)]] });
  for (const c of g.cells) if (s.map.elev[c] === 0) s.map.elev[c] = 3;
  s.turn = 1;
  const ctx = { eta: new EtaContext(s), profile: PROFILES.hard, evals: 0 };
  const seized = L.applyAction(s, { t: 'seize', unit: 1 }).state;
  const a = evaluate(L.applyAction(s, { t: 'endTurn' }).state, 1, ctx), b = evaluate(L.applyAction(seized, { t: 'endTurn' }).state, 1, ctx);
  ok(b > a + 1, `seizing a beacon beside several own units raises the evaluation (${a.toFixed(1)} -> ${b.toFixed(1)})`);
}
{
  // Spring lookahead: on a Hill two moves from the only safe Crag, Spring two rounds ahead
  const mk = (tide, at) => {
    const s = board({ set: [], beacons: [H(0, 0)], tide, units: [['warden', 0, at]] });
    for (const c of g.cells) if (s.map.elev[c] === 0) s.map.elev[c] = 4;
    s.buildings[H(0, 0)].owner = 0;
    return s;
  };
  const near = H(2, 0), far = H(5, -1); // ETA 1 vs 3 Warden turns to the Crag beacon
  const diff = (tide) => { const sN = mk(tide, near), sF = mk(tide, far); const ctx = { eta: new EtaContext(sN), profile: PROFILES.medium, evals: 0 }; const cF = { eta: new EtaContext(sF), profile: PROFILES.medium, evals: 0 }; return evaluate(sN, 0, ctx) - evaluate(sF, 0, cF); };
  const spring = [3, 3, 4, 3, 3, 3, 3, 3], none = [3, 3, 3, 3, 3, 3, 3, 3];
  ok(diff(spring) > diff(none) + 2, `a unit that cannot reach a Crag before the Spring tide is valued lower (${diff(spring).toFixed(1)} vs ${diff(none).toFixed(1)})`);
}
{
  // seed 5092: Hard used to sit on its unlit home beacon all match and lose to random play
  const r = playMatch({ seed: 5092, policies: ['random', 'hard'] });
  ok(r.winner === 1, `Hard beats Random on seed 5092 (winner ${r.winner} by ${r.reason}, beacons ${r.beacons})`);
}

// 5. time budget honoured
{
  const s = L.createGame({ seed: 2024 });
  let t = s; for (let k = 0; k < 6; k++) { const r = chooseTurn(t, 'easy', { nodes: 2000 }); for (const a of r.actions) t = L.applyAction(t, a).state; t = L.applyAction(t, { t: 'endTurn' }).state; }
  const t0 = Date.now(); const r = chooseTurn(t, 'hard', { ms: 500 }); const dt = Date.now() - t0;
  ok(dt < 900, `hard with 500 ms budget returned in ${dt} ms (depth ${r.depth})`);
}

console.log(`ai: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
