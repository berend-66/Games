import { newRun, applyAction, legalActions } from '../src/rules/engine.js';
import { startStandoff } from '../src/rules/standoff.js';
import { flareDmg, flareCost, slipChance, shieldCost, canShield, banishReward, burn, wellResult, restResult, computeCap } from '../src/rules/derive.js';
import { recap } from '../src/rules/core.js';
import { C } from '../src/rules/constants.js';
import { check, done } from './lib.js';

function setup(shadeId, { oil = 20, b = 1, pacts = [], boons = [], ghost = null, ambushed = false, great = false, boss = false, mercy = 1 } = {}) {
  const S = newRun('standoff-test');
  S.phase = 'map'; S.encounter = null; S.oil = oil; S.brightness = b; S.pacts = pacts.slice(); S.boons = boons.slice(); S.ghostPact = ghost; S.mercy = mercy;
  if (boons.includes('reservoir')) S.capBase += 8;
  recap(S); S.oil = oil;
  const ev = [];
  startStandoff(S, shadeId, { ambushed, great, boss }, ev);
  return { S, ev };
}
const act = (S, a) => applyAction(S, { type: 'standoff', act: a });

// Worked example (DESIGN 2.6)
{
  let { S } = setup('mirelurker', { oil: 20, b: 1 });
  let r = act(S, 'flare'); S = r.state;
  check('example: Steady turn 1 Flare 9 -> 6, drained 1', S.standoff.dread === 6 && S.oil === 17, JSON.stringify([S.standoff.dread, S.oil]));
  S = act(S, 'shield').state;
  check('example: turn 2 Shield the Loom', S.oil === 16 && S.standoff.dread === 6);
  S = act(S, 'flare').state;
  check('example: turn 3 Flare the Waver for 5 (6 -> 1), no drain', S.standoff.dread === 1 && S.oil === 14);
  r = act(S, 'flare'); S = r.state;
  check('example: turn 4 banished; spent 8, reward 4 (20 -> 16)', S.phase === 'map' && S.oil === 16, S.oil);
  let b = setup('mirelurker', { oil: 20, b: 2 }).S;
  b = act(b, 'flare').state; b = act(b, 'shield').state; b = act(b, 'flare').state;
  check('example: Bright (Flare 5) spends 6 and banishes on turn 3 (20 - 6 + 4 = 18)', b.phase === 'map' && b.oil === 18, b.oil + ' ' + b.phase);
  let n = setup('mirelurker', { oil: 20, b: 1 }).S;
  n = act(n, 'flare').state; n = act(n, 'flare').state; n = act(n, 'flare').state;
  check('example: flare-only novice spends 9 (6 flares + 1 + 2 drain)', n.phase === 'map' && n.oil === 20 - 9 + 4, n.oil);
}
// derived numbers per trait / pact / boon
{
  const T = (name, cond, d) => check('derive: ' + name, cond, d);
  let { S } = setup('sentinel', { b: 1 });
  T('Stone: Flare deals 1 less', flareDmg(S, 'R') === 2);
  S = setup('mirelurker', { b: 0 }).S; T('Mired: Slip -20 (Dim 55 -> 35)', slipChance(S, 'R') === 35);
  S = setup('stalker', { b: 0 }).S; T('Patient: Slip -10', slipChance(S, 'R') === 45);
  S = setup('falselantern', { b: 2 }).S; T('Light-fed: Grasp +1 when arrived Bright', S.standoff.grasp === 3);
  S = setup('falselantern', { b: 1 }).S; T('Light-fed: normal Grasp at Steady', S.standoff.grasp === 2);
  S = setup('hound', { b: 1 }).S; T(`Keen: Slip ${C.keenSlip}% at Steady (35 -> ${35 + C.keenSlip})`, slipChance(S, 'R') === Math.max(C.slipMin, 35 + C.keenSlip));
  S = setup('hound', { b: 0 }).S; T('Keen: can Slip at Dim', slipChance(S, 'R') === 55);
  S = setup('longdark', { b: 0, boss: true, pacts: ['owl', 'toad'] }).S; T(`Long Dark: Dread ${C.longDark.dread} - ${C.longDark.perPact} per pact`, S.standoff.dread === C.longDark.dread - 2 * C.longDark.perPact); T('Long Dark: cannot be slipped', slipChance(S, 'R') === 0 && slipChance(S, 'W') === 0);
  S = setup('longdark', { b: 0, boss: true, pacts: ['hare'] }).S; T(`Long Dark: only the Hare may Slip it (55+10-30${C.hareDarkSlip})`, slipChance(S, 'R') === Math.max(C.slipMin, 55 + 10 - 30 + C.hareDarkSlip));
  S = setup('longdark', { b: 0, boss: true, pacts: ['fox'] }).S; T('Long Dark: no Feint against it', !legalActions(S).some((a) => a.act === 'feint'));
  S = setup('echo', { b: 1 }).S; T(`Shield costs the shade's Grasp, at most ${C.shieldMax} (Echo 3)`, shieldCost(S) === Math.min(3, C.shieldMax));
  S = setup('gloamling', { b: 1 }).S; T('Shield costs at least 1 (Gloamling Grasp 1)', shieldCost(S) === 1);
  S = setup('gloamling', { b: 1 }).S; T('Waver: Flare +2', flareDmg(S, 'W') === 5); T('Waver: Slip +20', slipChance(S, 'W') === 55);
  S = setup('gloamling', { b: 1, pacts: ['moth'] }).S; T('Moth: Flare +1 at Steady', flareDmg(S, 'R') === 4); T('Moth: cannot Slip', slipChance(S, 'R') === 0);
  S = setup('gloamling', { b: 2, pacts: ['moth'] }).S; T('Moth: Flare +2 at Bright', flareDmg(S, 'R') === 6);
  S = setup('gloamling', { b: 1, pacts: ['toad'] }).S; T('Toad: Flare costs 3', flareCost(S) === 3); T('Toad: Slip -15', slipChance(S, 'R') === 20); T('Toad: capacity +6', S.cap === 30);
  S = setup('gloamling', { b: 1, pacts: ['stag'] }).S; T('Stag: Shield costs 1 less (1 -> 0)', shieldCost(S) === 0);
  S = setup('echo', { b: 1, pacts: ['stag'] }).S; T('Stag: Shield costs 1 less', shieldCost(S) === Math.min(3, C.shieldMax) - 1);
  S = setup('gloamling', { b: 1, pacts: ['heron'] }).S; T('Heron: Waver Flare +6', flareDmg(S, 'W') === 9); T('Heron: other Flares unchanged', flareDmg(S, 'R') === 3); T('Heron: Slip -10', slipChance(S, 'R') === 25);
  S = setup('gloamling', { b: 1, pacts: ['bat'] }).S; T('Bat: nothing at Steady', flareDmg(S, 'R') === 3 && S.cap === 24);
  S = setup('gloamling', { b: 0, pacts: ['bat'] }).S; T('Bat: Flare +2 at Dim', flareDmg(S, 'R') === 4);
  { const a = setup('echo', { b: 0, oil: 20, ambushed: true, pacts: ['bat'] }); T('Bat: an ambush drains 1 x Grasp instead of 3 x', a.S.oil === 17); }
  S = setup('gloamling', { b: 1, pacts: ['hare'] }).S; T('Hare: Slip +10', slipChance(S, 'R') === 45);
  S = setup('gloamling', { b: 1, pacts: ['boar'] }).S; T('Boar: first Flare free', flareCost(S) === 0); T('Boar: can Shield', canShield(S) && shieldCost(S) === 1); T('Boar: Slip -15', slipChance(S, 'R') === 20); T('Boar: reward +1', banishReward(S) === 4);
  S = setup('gloamling', { b: 1, pacts: ['spider'] }).S; T('Spider: capacity -2', S.cap === 22);
  S = setup('gloamling', { b: 1, pacts: ['wolf'], oil: 12 }).S; T('Wolf: Flare +3 at half capacity (12 of 24)', flareDmg(S, 'R') === 6); T('Wolf: Slip +20 at half capacity', slipChance(S, 'R') === 55); T('Wolf: capacity unchanged', S.cap === 24);
  S = setup('gloamling', { b: 1, pacts: ['wolf'], oil: 13 }).S; T('Wolf: sated above half capacity (13 of 24)', flareDmg(S, 'R') === 3);
  S = setup('gloamling', { b: 1, pacts: ['wolf'], oil: 15 }).S; T('Wolf: no bonus above 14 oil', flareDmg(S, 'R') === 3);
  S = setup('gloamling', { b: 1, boons: ['wick'] }).S; T('Wide Wick: Flare +1', flareDmg(S, 'R') === 4);
  S = setup('gloamling', { b: 1, boons: ['boots'] }).S; T('Soft Boots: Slip +15', slipChance(S, 'R') === 50);
  S = setup('gloamling', { b: 1, boons: ['charm'] }).S; T('Ember Charm: reward +2', banishReward(S) === 5);
  S = setup('gloamling', { b: 1, boons: ['glass'] }).S; T('Clear Glass: Bright burns 1', burn(S, 2) === 1);
  S = setup('gloamling', { b: 1, boons: ['reservoir'] }).S; T('Deep Reservoir: capacity +8', S.cap === 32);
  S = setup('gloamling', { b: 1, boons: ['flask'], oil: 20 }).S; S.cap = 40; T("Pilgrim's Flask: Wells +3 and Rest +3", wellResult(S) === 20 + C.well + 3 && restResult(S) === 20 + C.rest + 3);
  S = setup('gloamling', { b: 1, pacts: ['owl'] }).S; T('Owl: Bright burns 3', burn(S, 2) === 3);
  S = setup('gloamling', { b: 1, ghost: { id: 'quietFeet' } }).S; T('Quiet Feet: Slip +10', slipChance(S, 'R') === 45);
  S = setup('gloamling', { b: 1, ghost: { id: 'grudge', shadeId: 'gloamling' } }).S; T('Grudge: Flare +1 vs that shade', flareDmg(S, 'R') === 4); T('Grudge: no Slip vs that shade', slipChance(S, 'R') === 0);
  S = setup('longdark', { b: 1, boss: true, ghost: { id: 'almostDawn' } }).S; T('Almost-Dawn: Long Dark -4 (and ghost counts as a pact)', S.standoff.dread === C.longDark.dread - C.longDark.perPact - 4);
  S = setup('gloamling', { b: 1 }).S; S.standoff.fails = 2; T('Slip +10 per failed Slip', slipChance(S, 'R') === 55);
  S = setup('mirelurker', { b: 2 }).S; S.standoff.fails = 0; T('Slip clamps at 5%', slipChance(S, 'R') === 5);
}
// Feint, Screech, Unravel, Last Blaze
{
  let S = setup('thornshade', { b: 1, pacts: ['fox', 'hare'], oil: 10 }).S;
  let r = act(S, 'feint');
  check('Feint: a Slip that cannot fail (+2 oil with Hare)', r.state.phase === 'map' && r.state.oil === 12);
  S = setup('thornshade', { b: 1, pacts: ['owl'] }).S;
  r = act(S, 'screech');
  check('Screech: intent becomes Waver and does not use the turn', r.state.standoff.forcedIntent === 'W' && r.state.standoff.turn === 0 && r.state.charges.screech === 0);
  S = setup('unlit', { b: 1, pacts: ['spider'] }).S; S.threads = 5;
  r = act(S, 'unravel');
  check('Unravel: Dread -1 per Thread, threads spent', r.state.standoff.dread === 11 && r.state.threads === 0);
  S = setup('unlit', { b: 1, ghost: { id: 'lastBlaze' } }).S;
  r = act(S, 'lastBlaze');
  check('Last Blaze: free double Flare, once', r.state.standoff.dread === 10 && r.state.oil === 20 - 3 && r.state.charges.lastBlaze === 0);
}
// withdrawal, mercy, ambush, salt
{
  let S = setup('gloamling', { b: 1, oil: 24 }).S;
  for (let i = 0; i < 9; i++) S = act(S, 'hold').state;
  check('Turn 9: the shade withdraws with no reward', S.phase === 'map' && S.standoff === null, S.phase);
  S = setup('stalker', { b: 1, oil: 2, mercy: 1 }).S;
  let r = act(S, 'hold');
  check('Mercy: oil set to 4 and the standoff ends as an escape', r.state.phase === 'map' && r.state.oil === 4 && r.state.mercy === 0 && r.events.some((e) => e.type === 'mercy'));
  S = setup('stalker', { b: 1, oil: 2, mercy: 0 }).S;
  r = act(S, 'hold');
  check('No mercy: the dark takes you', r.state.phase === 'lost' && r.state.death.fate === 'other');
  S = setup('stalker', { b: 0, oil: 2, mercy: 0 }).S;
  r = act(S, 'hold');
  check('Death while Dim records fate dimStandoff', r.state.death.fate === 'dimStandoff');
  let a = setup('echo', { b: 1, oil: 20, ambushed: true });
  check(`Ambush: drains ${C.ambushMult} x Grasp before turn 1`, a.S.oil === 20 - 3 * C.ambushMult && a.ev.some((e) => e.type === 'ambush' && e.n === 3 * C.ambushMult));
  a = setup('echo', { b: 1, oil: 20, ambushed: true, boons: ['salt'] });
  check('Salt Ring cancels the ambush', a.S.oil === 20 && a.S.standoff.salt === false);
  S = setup('echo', { b: 1, oil: 20, boons: ['salt'] }).S;
  S = act(S, 'hold').state;
  check('Salt Ring cancels the first drain', S.oil === 20 && S.standoff.salt === false);
  S = act(S, 'hold').state; S = act(S, 'hold').state;
  check('...and only the first', S.oil === 14, S.oil);
  S = setup('longdark', { b: 1, boss: true, oil: 24 }).S; S.cap = 60; S.oil = 60;
  let turns = 0;
  for (; turns < 20 && S.phase === 'standoff'; turns++) S = act(S, 'shield').state;
  check(`Long Dark: outlast ${C.longDark.turns} turns and dawn comes (no +25)`, S.phase === 'won' && !S.darkBanished && turns === C.longDark.turns, turns);
  S = setup('longdark', { b: 1, boss: true, oil: 2, mercy: 1 }).S;
  S = act(S, 'hold').state;
  check('Long Dark: a Mercy works at the Threshold and the fight goes on', S.phase === 'standoff' && S.mercy === 0 && S.oil === C.mercyOil, S.phase + ' ' + S.oil);
  S = setup('longdark', { b: 1, boss: true, oil: 2, mercy: 0 }).S;
  S = act(S, 'hold').state;
  check('Long Dark: with no Mercy left the dark takes you (fate threshold)', S.phase === 'lost' && S.death.fate === 'threshold');
  S = setup('gloamling', { b: 1, oil: 2 }).S;
  check('Cannot Flare when oil <= cost (paying cannot kill)', !legalActions(S).some((x) => x.act === 'flare'));
  check('Hold is always available', legalActions(S).some((x) => x.act === 'hold'));
}
done();
