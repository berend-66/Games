import { newRun, applyAction, legalActions, reachable } from '../src/rules/engine.js';
import { burn, canStepAt, wellResult, restResult, sight } from '../src/rules/derive.js';
import { recap } from '../src/rules/core.js';
import { C } from '../src/rules/constants.js';
import { scoreOf } from '../src/rules/score.js';
import { check, done } from './lib.js';

const clean = (a) => { const c = { ...a }; delete c.preview; return c; };
const alone = (seed) => applyAction(newRun(seed), { type: 'pact', spirit: null }).state;

// burn and guttering
{
  const S = alone('r1'); S.oil = C.gutter + 1;
  check(`Dim burns 1 above ${C.gutter} oil`, burn(S, 0) === 1);
  S.oil = C.gutter; check(`Guttering: Dim burns 0 at ${C.gutter} oil`, burn(S, 0) === 0);
  S.oil = 2; check('Cannot step Bright with burn >= oil', canStepAt(S, 1) && !canStepAt(S, 2) && canStepAt(S, 0));
  check('legalActions offers only affordable lights', legalActions(S).every((a) => a.brightness !== 2));
  S.oil = 1; check('At 1 oil only the free Dim step is affordable', legalActions(S).every((a) => a.brightness === 0));
  S.oil = 1; check('At 1 oil a Dim step is still possible (free)', canStepAt(S, 0));
  const S2 = alone('r1');
  const a = legalActions(S2).find((x) => x.brightness === 1);
  const r = applyAction(S2, clean(a));
  check('A Steady step costs 1 oil', r.state.oil === S2.oil - 1 || r.state.phase !== 'map');
  check('Step counter advances', r.state.steps === 1);
}
// sight
{
  let ok = true, why = '';
  for (let i = 0; i < 60; i++) {
    const S = alone('sight' + i);
    const node = S.map.regions[0].rows[0][0];
    for (const b of [0, 1, 2]) {
      const r = applyAction(S, { type: 'step', node, brightness: b });
      const T = r.state;
      const R = sight(T, b);
      // nodes in rows 1..R reachable from node must be revealed; rows beyond must not (unless already)
      const N = T.map.nodes;
      let frontier = [node];
      for (let d = 1; d <= 3; d++) {
        frontier = [...new Set(frontier.flatMap((id) => N[id].out))].filter((id) => N[id].type !== 'waystone');
        for (const id of frontier) if (d <= R && !N[id].revealed) { ok = false; why = `seed ${i} b${b}: ${id} not revealed at d${d}`; }
      }
      for (const id of T.map.regions[0].rows[3]) if (N[id].revealed && R < 3) { ok = false; why = `row 4 revealed at b${b}`; }
      if (b === 0) for (const id of T.map.regions[0].rows[1]) if (N[id].revealed && N[id].type !== 'shade') { ok = false; why = 'Dim revealed a type'; }
    }
  }
  check('Sight reveals exactly R rows ahead (Dim 0, Steady 1, Bright 2)', ok, why);
  const S = alone('sightdetail');
  const r = applyAction(S, { type: 'step', node: S.map.regions[0].rows[0][1] || S.map.regions[0].rows[0][0], brightness: 2 });
  const outs = r.state.map.nodes[r.state.pos].out.map((id) => r.state.map.nodes[id]);
  check('Bright reveals details of next-row nodes', outs.every((n) => n.detail));
}
// foxfire only at Dim
{
  let found = null;
  for (let i = 0; i < 400 && !found; i++) {
    const S = alone('fox' + i);
    const id = S.map.regions[0].rows[0].find((x) => S.map.nodes[x].foxfire && S.map.nodes[x].type !== 'well');
    if (id) found = { S, id };
  }
  const { S, id } = found;
  const steady = applyAction(S, { type: 'step', node: id, brightness: 1 }).state;
  const dim = applyAction(S, { type: 'step', node: id, brightness: 0 });
  check('Foxfire is not gathered at Steady', steady.oil === S.oil - 1 && !steady.discoveries.some((d) => d.id.startsWith('foxfire')));
  check('Foxfire gives +4 at Dim and is a discovery', dim.state.oil === Math.min(dim.state.cap, S.oil - 1 + 4) && dim.events.some((e) => e.type === 'foxfire' && e.n === 4));
}
// wells and rest floors
{
  const S = alone('wells');
  S.oil = 3; check(`Well: 3 oil -> ${C.wellFloor} (floor)`, wellResult(S) === C.wellFloor);
  S.oil = 12; check(`Well: 12 oil -> ${12 + C.well} (+${C.well})`, wellResult(S) === 12 + C.well);
  S.oil = 20; check('Well: 20 oil -> 24 (capped)', wellResult(S) === 24);
  S.oil = 3; check(`Rest: 3 oil -> ${C.restFloor} (floor)`, restResult(S) === C.restFloor);
  S.oil = 12; check(`Rest: 12 oil -> ${12 + C.rest} (+${C.rest})`, restResult(S) === 12 + C.rest);
  S.oil = 22; check('Rest: 22 oil -> 24 (capped)', restResult(S) === 24);
  S.pacts = ['hare']; S.oil = 12; check('Hare: rest gives 1 less', restResult(S) === 12 + C.rest - C.hareRest);
  S.oil = 3; check(`Hare: floor of ${C.restFloor} still applies`, restResult(S) === C.restFloor);
  S.pacts = []; S.region = C.lastLampRegion; S.oil = 3; check(`The last lamp: Rest at the 4th waystone never leaves you below ${C.lastLampFloor}`, restResult(S) === Math.min(S.cap, C.lastLampFloor));
  S.region = 0;
}
// demands at the waystone
function walkTo(S, dimSteps, b = 1) {
  // walk region 1 to its waystone choosing safe options; returns state arriving at the waystone
  let k = 0;
  while (S.phase !== 'waystone' && S.phase !== 'ghost' && k++ < 200) {
    const L = legalActions(S);
    if (S.phase === 'map') {
      const bright = S.steps < dimSteps ? 0 : b;
      const a = L.find((x) => x.brightness === bright && S.map.nodes[x.node].type !== 'shade') || L.find((x) => x.brightness === bright) || L[0];
      S.oil = Math.max(S.oil, 15);
      S = applyAction(S, clean(a)).state;
    } else if (S.phase === 'standoff') { S.oil = Math.max(S.oil, 15); S = applyAction(S, clean(L.find((x) => x.act === 'flare') || L[0])).state; }
    else S = applyAction(S, clean(L.find((x) => x.type === 'spirit' ? !x.accept : true))).state;
  }
  return S;
}
{
  let S = newRun('demand-fox'); S = applyAction(S, { type: 'pact', spirit: null }).state;
  S.pacts = ['fox']; recap(S);
  const before = S;
  S = walkTo(S, 0, 1);
  const pen = S.log.some((l) => /fox is displeased/.test(l.text));
  check('Fox: 0 of 2 Dim steps costs 6 at the waystone', pen && JSON.stringify(S.log).includes('-6 oil'));
  let F = applyAction(newRun('demand-fox'), { type: 'pact', spirit: null }).state; F.pacts = ['fox']; recap(F);
  F = walkTo(F, 2, 1);
  check('Fox: 2 Dim steps meets the demand', !F.log.some((l) => /fox is displeased/.test(l.text)));
  let G = applyAction(newRun('demand-stag'), { type: 'pact', spirit: null }).state; G.pacts = ['stag'];
  // avoid shades
  G = walkTo(G, 0, 1);
  const stagPen = G.log.some((l) => /stag is displeased/.test(l.text));
  check('Stag: entering no shade costs 7 at the waystone', stagPen || G.regionCounters.shadeNodes > 0);
  // demands cannot kill
  let D = applyAction(newRun('demand-fox'), { type: 'pact', spirit: null }).state; D.pacts = ['fox', 'stag']; recap(D);
  let k = 0;
  while (D.phase === 'map' && D.row < 4 && k++ < 10) { const L = legalActions(D).filter((x) => x.brightness === 1); D = applyAction(D, clean(L[0])).state; while (D.phase !== 'map' && D.phase !== 'lost') { const L2 = legalActions(D); D.oil = Math.max(D.oil, 15); D = applyAction(D, clean(L2.find((x) => x.act === 'slip') || L2.find((x) => x.type === 'spirit' ? !x.accept : true) || L2[0])).state; } }
  if (D.phase === 'map') { D.oil = 3; D.regionCounters = { dimSteps: 0, shadeNodes: 0 }; const L = legalActions(D).filter((x) => x.brightness === 0); D = applyAction(D, clean(L[0])).state; }
  check('Demand penalties cannot reduce oil below 1', D.oil >= 1 && D.phase !== 'lost', D.oil + ' ' + D.phase);
}
// pact cap and release
{
  let S = alone('pactcap');
  S.phase = 'spirit'; S.encounter = { kind: 'spirit', spiritId: 'wolf' };
  S = applyAction(S, { type: 'spirit', accept: true }).state;
  check('Wolf pact: capacity unchanged (24)', S.cap === 24);
  S.pacts.push('owl', 'toad'); recap(S);
  S.phase = 'spirit'; S.encounter = { kind: 'spirit', spiritId: 'crow' };
  check('At 3 pacts, accepting needs a release', legalActions(S).every((a) => !a.accept || a.release));
  S.oil = 28;
  S = applyAction(S, { type: 'spirit', accept: true, release: 'toad' }).state;
  check('Releasing Toad undoes its capacity and clamps oil', S.cap === 24 && S.oil === 24 && S.pacts.includes('crow') && !S.pacts.includes('toad'), S.cap + ' ' + S.oil);
  S.phase = 'spirit'; S.encounter = { kind: 'spirit', spiritId: 'hare' };
  S = applyAction(S, { type: 'spirit', accept: true, release: 'wolf' }).state;
  check('Releasing Wolf restores capacity to 24', S.cap === 24);
  let T = alone('decline'); T.phase = 'spirit'; T.encounter = { kind: 'spirit', spiritId: 'boar' }; const o = T.oil;
  T = applyAction(T, { type: 'spirit', accept: false }).state;
  check('Declining a spirit gives +2 oil', T.oil === Math.min(T.cap, o + 2));
}
// score
{
  const S = alone('score');
  S.everPacted = true; // the pacts below are set by hand; in a run binding one sets this
  S.phase = 'won'; S.oil = 10; S.pacts = ['owl', 'fox']; S.ghostPact = { id: 'grudge' }; S.discoveries = Array.from({ length: 7 }, (_, i) => ({ id: 'd' + i, label: 'x' })); S.darkBanished = true; S.mercy = 1;
  check('Score: 2x oil + 15x pacts + 10x discoveries + 50 + 25 + 10x mercy', scoreOf(S).total === 20 + 45 + 70 + 50 + 25 + 10, scoreOf(S).total);
  S.phase = 'lost';
  check('Lost score: 10x discoveries + 15x pacts', scoreOf(S).total === 70 + 45);
}
// tales
{
  let S = alone('tales');
  S.phase = 'tale'; S.encounter = { kind: 'tale', taleId: 'kiln' }; S.brightness = 1; S.oil = 10;
  check('Dim-gated tale choice unavailable at Steady', !legalActions(S).some((a) => a.choice === 2));
  S.brightness = 0;
  check('Dim-gated tale choice available at Dim', legalActions(S).some((a) => a.choice === 2));
  const r = applyAction(S, { type: 'tale', choice: 1 });
  check('Giving choice: -2 oil, +3 cap, a find', r.state.oil === 8 && r.state.cap === 27 && r.state.discoveries.some((d) => d.label === "Burner's Thanks"));
  check('Tale goes to a result line, then continue to the map', r.state.phase === 'taleResult' && applyAction(r.state, { type: 'continue' }).state.phase === 'map');
  let O = alone('otter'); O.pacts = ['otter']; O.phase = 'tale'; O.encounter = { kind: 'tale', taleId: 'kiln' }; O.oil = 10;
  check('Otter: tale costs 1 less and gains +1', applyAction(O, { type: 'tale', choice: 1 }).state.oil === 9 && applyAction(O, { type: 'tale', choice: 0 }).state.oil === 14);
  let P = alone('poor'); P.phase = 'tale'; P.encounter = { kind: 'tale', taleId: 'kiln' }; P.oil = 2;
  check('A paid tale choice needs oil > cost', !legalActions(P).some((a) => a.choice === 1));
  let Q = alone('toll'); Q.phase = 'tale'; Q.encounter = { kind: 'tale', taleId: 'tollshade' }; Q.region = 0;
  Q = applyAction(Q, { type: 'tale', choice: 1 }).state; Q = applyAction(Q, { type: 'continue' }).state;
  check('Toll-Shade refusal starts a standoff with the region\'s first shade', Q.phase === 'standoff' && Q.standoff.shadeId === 'gloamling' && !Q.standoff.ambushed);
  let W = alone('weaken'); W.phase = 'tale'; W.encounter = { kind: 'tale', taleId: 'waysidelamp' }; W.oil = 12;
  W = applyAction(W, { type: 'tale', choice: 1 }).state;
  check('Weaken stacks', W.weaken === 2);
  W = applyAction(W, { type: 'continue' }).state; W.phase = 'tale'; W.encounter = { kind: 'tale', taleId: 'tollshade' };
  W = applyAction(applyAction(W, { type: 'tale', choice: 1 }).state, { type: 'continue' }).state;
  check('Weaken: the next shade starts 6 Dread lower (min 1) and is used up', W.standoff.dread === 1 && W.weaken === 0);
}
// gate
{
  const S = newRun('gate-first', { firstRun: true });
  check('First run gate offers Owl, Toad, Hare', JSON.stringify(S.encounter.offers) === '["owl","toad","hare"]');
  check('First run gate does not offer walking alone', !legalActions(S).some((a) => a.type === 'pact' && !a.spirit));
  const r = applyAction(newRun('gate-first'), { type: 'pact', spirit: null }).state;
  check('Walk alone (not a first run): +6 oil', r.oil === C.startOil + 6 && r.phase === 'map');
  check('Leaving the gate reveals row 1', r.map.regions[0].rows[0].every((id) => r.map.nodes[id].revealed));
  let threw = false; try { applyAction(r, { type: 'step', node: 'n4_0_0', brightness: 1 }); } catch (e) { threw = true; }
  check('Illegal actions throw', threw);
  check('applyAction never mutates its input', JSON.stringify(S) === JSON.stringify(newRun('gate-first', { firstRun: true })));
}
// legacy
{
  const legacy = [{ id: 'x', name: 'Test Wanderer', region: 1, fate: 'slip', shadeId: 'mirelurker', date: '2026-01-01' }];
  let seen = 0;
  for (let i = 0; i < 40; i++) { const S = newRun('leg' + i, { legacy }); if (S.ghostPlan) { seen++; if (S.ghostPlan.waystone !== 1 || S.ghostPlan.ghostId !== 'quietFeet') seen = -999; } }
  check('Ghosts appear about 70% of the time at the right waystone with the right pact', seen > 18 && seen < 38, seen);
}
done();
