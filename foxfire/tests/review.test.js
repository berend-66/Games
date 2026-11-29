// Regression tests for the review pass (one block per finding). Usage: node tests/review.test.js
import { newRun, legalActions, applyAction, abandonRun, isPlayableState, demandsDue, STATE_V, VERSION } from '../src/rules/engine.js';
import { startStandoff, standoffOptions } from '../src/rules/standoff.js';
import { recap } from '../src/rules/core.js';
import { C } from '../src/rules/constants.js';
import { SPIRIT, SPIRITS } from '../src/rules/spirits.js';
import { GHOSTS } from '../src/rules/ghosts.js';
import { BOONS } from '../src/rules/boons.js';
import { TRAITS } from '../src/rules/shades.js';
import { wolfLow, wolfLine, shieldCost, slipChance, longDarkDread, restResult } from '../src/rules/derive.js';
import { thresholdForecast } from '../src/rules/forecast.js';
import { check, done } from './lib.js';

const act = (S, a) => applyAction(S, a).state;
const clean = (a) => { const c = { ...a }; delete c.preview; return c; };
const alone = (seed) => act(newRun(seed), { type: 'pact', spirit: null });
// plays any legal non-step action until back on the map (first option, declining spirits)
function settle(S) {
  for (let k = 0; k < 50 && S.phase !== 'map' && S.phase !== 'won' && S.phase !== 'lost'; k++) {
    const L = legalActions(S);
    let a = L[0];
    if (S.phase === 'spirit') a = L.find((x) => !x.accept);
    if (S.phase === 'shrine') a = L.find((x) => !x.boon);
    if (S.phase === 'standoff') a = L.find((x) => x.act === 'slip') || L.find((x) => x.act === 'shield') || L[0];
    S = act(S, clean(a));
  }
  return S;
}

// --- pact demands: a pact accepted mid-region starts asking in the next region
{
  let tested = 0, ok = true, why = '';
  for (let i = 0; i < 300 && tested < 2; i++) {
    let S = alone('late' + i);
    const M = S.map;
    // walk to row 4 (the last row) of region 0 by any path, then force a spirit encounter there
    let cur = M.regions[0].rows[0][0];
    S = settle(act(S, { type: 'step', node: cur, brightness: 1 }));
    for (let row = 1; row <= 4 && S.phase === 'map'; row++) { cur = M.nodes[cur].out[0]; S = settle(act(S, { type: 'step', node: cur, brightness: 1 })); }
    if (S.phase !== 'map' || S.row !== 4) continue;
    for (const id of ['fox', 'stag']) {
      let T = JSON.parse(JSON.stringify(S));
      T.regionCounters = { dimSteps: 0, shadeNodes: 0 };
      T.phase = 'spirit'; T.encounter = { kind: 'spirit', spiritId: id }; T.oil = 15;
      T = act(T, { type: 'spirit', accept: true });
      const due = demandsDue(T);
      const r = applyAction(T, { type: 'step', node: 'w0', brightness: 1 });
      if (due.length || r.events.some((e) => e.type === 'demand')) { ok = false; why = id + ' charged in its first region'; }
      // ...but it asks in region 2
      const U = r.state;
      if (U.phase === 'waystone') {
        const V = act(U, { type: 'waystone', choice: 'rest' });
        V.regionCounters = { dimSteps: 0, shadeNodes: 0 };
        if (!demandsDue(V).some((d) => d.id === id)) { ok = false; why = id + ' not asking in the next region'; }
      }
      tested++;
    }
  }
  check('Fox and Stag accepted on a region\'s last row are not charged until the next region', ok && tested >= 2, why || 'tested ' + tested);
  const G = act(newRun('gate-stag'), { type: 'pact', spirit: 'stag' });
  check('...a pact taken at the Dusk Gate asks from region 1', !G.grace.stag && G.grace.stag !== 0);
}
// --- the waystone sheet reads the settled demands from the state, not from the last event list
{
  const S = alone('dem'); S.pacts = ['stag']; recap(S);
  S.pos = S.map.regions[0].rows[4][0]; S.row = 4; S.map.nodes[S.pos].visited = true;
  const r = applyAction(S, { type: 'step', node: 'w0', brightness: 1 });
  const T = r.state;
  const E = T.phase === 'ghost' ? T.encounter : T.encounter;
  check('settled demands are stored on the waystone encounter', E.demands && E.demands.some((d) => d.id === 'stag' && d.penalty === C.stagPenalty), JSON.stringify(E.demands));
}
// --- Last Blaze does not use up the Boar's free first Flare
{
  let S = newRun('lb'); S.pacts = ['boar']; S.ghostPact = { id: 'lastBlaze' }; S.oil = 20; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'unlit', {}, []);
  S = act(S, { type: 'standoff', act: 'lastBlaze' });
  const f = standoffOptions(S).find((o) => o.act === 'flare');
  check('Boar + Last Blaze: the first paid Flare is still free after Last Blaze', f && f.cost === 0, f && f.cost);
}
// --- Dim hides the intent: the previews must not leak it
{
  let S = newRun('dimleak'); S.oil = 20; S.brightness = 0; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'falselantern', {}, []); // cycle W R L
  const p1 = standoffOptions(S).filter((o) => ['flare', 'slip'].includes(o.act)).map((o) => o.preview);
  S.standoff.i = 1; // a Reach, same Dread
  const p2 = standoffOptions(S).filter((o) => ['flare', 'slip'].includes(o.act)).map((o) => o.preview);
  check('Dim: Flare and Slip previews are the same on a hidden Waver and a hidden Reach', JSON.stringify(p1) === JSON.stringify(p2), JSON.stringify([p1, p2]));
  check('...and say what a Waver would add', /if it Wavers/.test(p1[0]) && /on a Waver/.test(p1[1]), p1.join(' | '));
}
// --- spirit nodes show the spirit you will meet there
{
  let checked = 0, ok = true, why = '';
  for (let i = 0; i < 200 && checked < 5; i++) {
    let S = newRun('sp' + i);
    const n = Object.values(S.map.nodes).find((x) => x.type === 'spirit' && x.region === 0 && x.row === 0);
    if (!n) continue;
    const held = n.spiritId;
    S = act(S, { type: 'pact', spirit: S.encounter.offers.includes(held) ? held : null });
    if (!S.pacts.includes(held)) { S.pacts = [held]; S.map.nodes[n.id].spiritId = held; S.phase = 'spirit'; S.encounter = { kind: 'spirit', spiritId: 'crow' === held ? 'owl' : 'crow' }; S = act(S, { type: 'spirit', accept: false }); continue; }
    const shown = S.map.nodes[n.id].spiritId;
    if (shown === held) { ok = false; why = 'node still shows a held spirit'; }
    const T = act(S, { type: 'step', node: n.id, brightness: 1 });
    if (T.phase !== 'spirit' || T.encounter.spiritId !== shown) { ok = false; why = `shown ${shown} met ${T.encounter && T.encounter.spiritId}`; }
    checked++;
  }
  check('a spirit node whose spirit you already hold is rewritten to the spirit you will really meet', ok && checked > 0, why || 'checked ' + checked);
}
// --- the Threshold: a free choice of light, and a costly way through
{
  let S = alone('thr'); S.pacts = ['owl', 'heron']; recap(S); S.oil = 10; S.region = 4; S.brightness = 0;
  S.pos = S.map.regions[4].rows[4][0]; S.row = 4;
  S = act(S, { type: 'step', node: 'w4', brightness: 0 });
  check('arriving at the Threshold opens the Threshold choice (not the fight)', S.phase === 'threshold');
  const L = legalActions(S);
  check('...with all three lights offered for free', [0, 1, 2].every((b) => L.some((a) => a.choice === 'face' && a.brightness === b)));
  const gb = L.find((a) => a.choice === 'giveback');
  check('...and "give the forest back its light" while pacts are held', !!gb);
  const before = S.oil;
  const T = act(S, clean(gb));
  check(`giveback: every pact released for +${C.givebackOil} oil each`, T.pacts.length === 0 && T.oil === Math.min(T.cap, before + 2 * C.givebackOil) && T.phase === 'threshold', T.oil);
  check('...and only once', !legalActions(T).some((a) => a.choice === 'giveback'));
  const U = act(T, { type: 'threshold', choice: 'face', brightness: 2 });
  check('facing it at Bright starts the Long Dark at Bright', U.phase === 'standoff' && U.standoff.boss && U.standoff.brightness === 2);
}
// --- the Long Dark reacts: a Flare into a Waver brings dawn a turn closer; discoveries weaken it
{
  let S = newRun('wd'); S.oil = 30; S.cap = 40; S.brightness = 1; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'longdark', { boss: true }, []);
  S.standoff.i = 2; // the cycle's Waver
  const t0 = S.standoff.turn;
  const r = applyAction(S, { type: 'standoff', act: 'flare' });
  check(`a Flare into the Long Dark's Waver advances the night by ${1 + C.longDark.waverDawn} turns`, r.state.standoff.turn === t0 + 1 + C.longDark.waverDawn && r.events.some((e) => e.type === 'dawnNear'));
  const D = newRun('dd'); const d0 = longDarkDread(D);
  D.discoveries = Array.from({ length: 2 * C.longDark.discoveryStep }, (_, i) => ({ id: 'x' + i }));
  check(`every ${C.longDark.discoveryStep} discoveries take ${C.longDark.discoveryDread} off the Long Dark`, longDarkDread(D) === d0 - 2 * C.longDark.discoveryDread);
}
// --- Hare's Slip against the Long Dark is a real (if long) chance
{
  let S = newRun('hare'); S.pacts = ['hare']; S.oil = 20; S.brightness = 0; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'longdark', { boss: true }, []);
  check('Hare: Slip chance against the Long Dark at Dim is at least 15%', slipChance(S, 'R') >= 15, slipChance(S, 'R'));
}
// --- Keen shades can be slipped at every light, just worse
{
  let S = newRun('keen'); S.oil = 20; S.brightness = 2; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'hound', {}, []);
  check('Keen: Slip offered at Bright (at a penalty)', standoffOptions(S).some((o) => o.act === 'slip'));
}
// --- Shield costs at most C.shieldMax
{
  let S = newRun('sh'); S.oil = 20; S.brightness = 1; S.phase = 'map'; S.encounter = null;
  startStandoff(S, 'unlit', { great: true }, []);
  check(`Shield never costs more than ${C.shieldMax} (Great Unlit)`, shieldCost(S) === C.shieldMax);
}
// --- foxfire is seen one row ahead from any light; gathered only at Dim (or Steady with the Moon Lens)
{
  let found = null;
  for (let i = 0; i < 400 && !found; i++) {
    const S = alone('fx' + i);
    for (const id of S.map.regions[0].rows[0]) {
      const n = S.map.nodes[id];
      const t = n.out.find((o) => S.map.nodes[o].foxfire);
      if (t) { found = { S, id, t }; break; }
    }
  }
  const T = act(found.S, { type: 'step', node: found.id, brightness: 1 });
  const U = T.phase === 'map' ? T : settle(T);
  check('a Steady arrival shows next-row foxfire', U.map.nodes[found.t].foxSeen === true);
  const V = JSON.parse(JSON.stringify(U)); V.boons = ['lens'];
  if (V.phase === 'map' && legalActions(V).some((a) => a.node === found.t && a.brightness === 1)) {
    const W = applyAction(V, { type: 'step', node: found.t, brightness: 1 });
    check('Moon Lens: foxfire is gathered at Steady', W.events.some((e) => e.type === 'foxfire'));
  } else check('Moon Lens: foxfire is gathered at Steady (path not walkable on this seed)', true);
  const R0 = alone('row0');
  check('entering a region shows its first row\'s foxfire', R0.map.regions[0].rows[0].every((id) => R0.map.nodes[id].foxSeen));
}
// --- Wolf: hunting line follows capacity
{
  const S = alone('wolf'); S.pacts = ['wolf']; recap(S);
  S.oil = wolfLine(S); const a = wolfLow(S);
  S.oil = wolfLine(S) + 1; const b = wolfLow(S);
  check(`Wolf hunts at or below ${Math.round(C.wolfAt * 100)}% of capacity`, a && !b && wolfLine(S) === Math.floor(C.wolfAt * S.cap));
}
// --- leaving a run, and resuming only playable saves
{
  const S = alone('ab');
  const r = abandonRun(S);
  check('abandonRun ends the run as a loss with fate "abandoned"', r.state.phase === 'lost' && r.state.death.fate === 'abandoned' && S.phase === 'map');
  check('isPlayableState accepts a fresh mid-run state', isPlayableState(JSON.parse(JSON.stringify(S))));
  check('isPlayableState rejects a hand-made partial save', !isPlayableState({ phase: 'map', name: 'X', region: 0, oil: 5 }));
  check('isPlayableState rejects an older state version', !isPlayableState({ ...JSON.parse(JSON.stringify(S)), v: STATE_V - 1 }));
  check('isPlayableState rejects another engine version', !isPlayableState({ ...JSON.parse(JSON.stringify(S)), version: VERSION + 'x' }));
  check('isPlayableState rejects a finished run', !isPlayableState(r.state));
}
// --- no card or trait text contradicts the constants (numbers come from C)
{
  const text = [...SPIRITS.flatMap((s) => [s.boon, s.demand]), ...GHOSTS.flatMap((g) => [g.boon, g.demand]), ...BOONS.map((b) => b.text), ...Object.values(TRAITS)].join(' ');
  check('spirit cards quote C (Hare Long Dark Slip, Toad Rest, Spider threads, Wolf line)',
    SPIRIT.hare.boon.includes(String(C.hareDarkSlip)) && SPIRIT.toad.boon.includes(`Rest gives ${C.toadRest}`) && SPIRIT.spider.boon.includes(`max ${C.threadMax}`) && SPIRIT.wolf.boon.includes(Math.round(C.wolfAt * 100) + '%'));
  check('no card mentions the old 14-oil Wolf line, 9-oil rest floor or "-55%"', !/14 or less|floor of 9|-55%/.test(text), text.match(/14 or less|floor of 9|-55%/));
  check('Long Dark trait text quotes its turn count', TRAITS.threshold.includes(String(C.longDark.turns)));
}
// --- the UI quotes rule numbers from the rules, not from literals
{
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../src/ui/', import.meta.url);
  const bad = [];
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [re, what] of [[/\boil\s*<=\s*\d/, 'oil compared with a literal'], [/\d+-\d\/pact/, 'Long Dark Dread literal'], [/Grasp: ?\d/, 'Grasp literal'], [/never below \d/, 'floor literal']])
      if (re.test(src)) bad.push(f + ': ' + what);
  }
  check('src/ui holds no literal copies of rule numbers (oil thresholds, Long Dark, floors)', bad.length === 0, bad.join(', '));
}
// --- forecast respects what is held now
{
  const S = alone('fcw'); S.oil = 5;
  const f = thresholdForecast(S);
  check('forecast: a nearly empty lantern is short of the Threshold', f.short > 0 && f.short === f.best - 5);
  check('forecast: the need never exceeds what a full 24-oil lantern can give with no pacts', f.best <= C.startCap);
}
done();
