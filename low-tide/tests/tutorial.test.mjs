// node tests/tutorial.test.mjs — executes the tutorial script headlessly against the rules (DESIGN 3.6).
import * as L from '../src/rules/index.js';
import { TUT_STEPS, TUT2_STEPS, tutorialEnemyActions, T } from '../src/rules/tutorial.js';

let s = L.createGame({ mode: 'tutorial' });
const undo = [];
let fails = 0;
const check = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } };
const apply = (a, label) => { check(L.isLegal(s, a), `${label}: ${JSON.stringify(a)} legal`); undo.push(s); s = L.applyAction(s, a).state; };
let drownedViolet = false, wardenSurvived = false;
for (const st of TUT_STEPS) {
  check(s.round === st.round, `${st.id}: round ${s.round} == ${st.round}`);
  const e = st.expect;
  switch (e.kind) {
    case 'select': check(L.unitById(s, e.unit) && L.unitById(s, e.unit).owner === 0, 'select own unit'); break;
    case 'move': apply({ t: 'move', unit: e.unit, to: e.to }, st.id); break;
    case 'action': apply(e.action, st.id); break;
    case 'endTurnAttempt': {
      const d = L.doomedUnits(s, 0);
      check(d.length === 1 && d[0].unitId === 5, 'end turn sheet would say 1 unit will drown');
      break;
    }
    case 'sheetBack': break;
    case 'undo': s = undo.pop(); check(L.unitById(s, 5).pos === T(-2, 1), 'undo returns warden to meadow'); break;
    case 'endTurn': {
      check(L.doomedUnits(s, 0).length === 0, `${st.id}: nothing of Coral's is doomed`);
      undo.length = 0;
      let r = L.applyAction(s, { t: 'endTurn' }); s = r.state;
      for (const a of tutorialEnemyActions(s)) { check(L.isLegal(s, a), 'scripted enemy legal ' + JSON.stringify(a)); s = L.applyAction(s, a).state; }
      r = L.applyAction(s, { t: 'endTurn' }); s = r.state;
      for (const ev of r.events) if (ev.type === 'drowned') { if (ev.unit === 4 && s.round === 4) drownedViolet = true; if (ev.owner === 0) check(false, 'a Coral unit drowned'); }
      if (s.round === 4) wardenSurvived = !!L.unitById(s, 1) && s.buildings[T(-1, 1)]?.type === 'tower';
      break;
    }
    case 'continue': break;
    case 'gauge': {
      const lv = s.tide[e.round - 1];
      check(lv === 3, 'round 6 is High');
      const dry = L.makeGrid(4).cells.filter((i) => s.map.elev[i] > lv || s.buildings[i]?.type === 'tower');
      check(dry.every((i) => s.map.elev[i] >= 4 || s.buildings[i]?.type === 'tower'), 'at High only Hills, Crags and the tower stand clear');
      break;
    }
    case 'done': break;
  }
}
check(drownedViolet, 'Violet Runner drowns at the round-4 tide step');
check(wardenSurvived, 'Coral Warden on the tower survives');
check(L.beaconCount(s)[0] === 1, 'beacon lit for Coral');
check(s.scenario === 'crossing', 'part 1 state is tagged crossing');

// ---- part 2: High Water ----
s = L.createGame({ mode: 'tutorial', scenario: 'highwater' });
check(s.scenario === 'highwater' && L.cloneState(s).scenario === 'highwater', 'part 2 scenario survives cloneState');
check(L.unitById(s, 1).type === 'warden' && L.unitById(s, 2).type === 'runner' && L.unitById(s, 3).owner === 1, 'part 2 unit ids');
let won = false;
for (const st of TUT2_STEPS) {
  check(s.round === st.round, `${st.id}: round ${s.round} == ${st.round}`);
  const e = st.expect;
  if (e.kind === 'action' && e.action.t === 'attack') {
    const pv = L.previewAttack(s, e.action.unit, e.action.target);
    check(pv.damage === 2 && pv.kills && !pv.counter, `${st.id}: Runner from the Crag deals 2 and kills (got ${JSON.stringify(pv)})`);
    check(pv.notes.some((n) => /high/i.test(n)), `${st.id}: preview names the high-ground bonus (${pv.notes})`);
  }
  if (st.id === 'h-yard') check(L.buildSpots(s, 0, 'shipyard').includes(e.action.at), 'shipyard spot legal');
  if (st.id === 'h-skiff') check(L.recruitSpots(s, 0, 'skiff').includes(e.action.at), 'skiff spot legal');
  if (st.id === 'h-board') { const r = L.reachable(s, 1).get(e.to); check(r && r.board, 'Warden boards the Skiff'); }
  if (st.id === 'h-land') { const opts = [...L.reachable(s, 1)].filter(([, i]) => i.stop).map(([h]) => h); check(opts.length === 1 && opts[0] === e.to, `only one landing hex next to the capital (${opts})`); }
  switch (e.kind) {
    case 'move': apply({ t: 'move', unit: e.unit, to: e.to }, st.id); break;
    case 'action': apply(e.action, st.id); break;
    case 'endTurn': {
      check(L.doomedUnits(s, 0).length === 0, `${st.id}: nothing of Coral's is doomed`);
      let r = L.applyAction(s, { t: 'endTurn' }); s = r.state;
      check(tutorialEnemyActions(s).length === 0, 'Violet passes in part 2');
      r = L.applyAction(s, { t: 'endTurn' }); s = r.state;
      for (const ev of r.events) if (ev.type === 'drowned') check(false, 'nothing drowns in part 2');
      if (st.id === 'h-end3') { won = s.winner === 0 && s.winReason === 'capital'; check(L.unitById(s, 1).hp === L.CONFIG.units.warden.hp - L.CONFIG.militia, 'militia hit the Warden once'); }
      else check(s.winner < 0, `${st.id}: match continues`);
      break;
    }
    default: break;
  }
}
check(won, 'part 2 ends with the capital win');
check(!L.unitById(s, 3), 'the Violet Runner was destroyed');

console.log(`tutorial: ${TUT_STEPS.length} + ${TUT2_STEPS.length} steps, ${fails} failures`);
if (fails) process.exit(1);
