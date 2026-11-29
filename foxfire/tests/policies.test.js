// The harness bots: every policy plays complete, legal, reproducible runs. Usage: node tests/policies.test.js
import { POLICIES } from '../src/rules/bots.js';
import { HARNESS_POLICIES, bossNeed, planFight } from '../src/rules/policies.js';
import { playInstrumented } from './harness.js';
import { newRun, applyAction } from '../src/rules/engine.js';
import { startStandoff } from '../src/rules/standoff.js';
import { check, done } from './lib.js';

for (const name of Object.keys(HARNESS_POLICIES)) {
  check(`${name} is registered for window.__game.autoplay`, POLICIES[name] === HARNESS_POLICIES[name]);
  let ok = true, why = '';
  for (let i = 0; i < 40; i++) {
    let r;
    try { r = playInstrumented('pol' + i, name, {}); } catch (e) { ok = false; why = 'seed pol' + i + ': ' + e.message; break; }
    if (r.stuck || r.noLegal) { ok = false; why = 'seed pol' + i + ' stuck'; break; }
  }
  check(`${name}: 40 complete runs, every action legal`, ok, why);
  const a = playInstrumented('pol-det', name, {}), b = playInstrumented('pol-det', name, {});
  check(`${name}: same seed, same run`, JSON.stringify(a) === JSON.stringify(b));
}
{
  const r = playInstrumented('pol-build', 'heuristic', { build: ['moth', 'boar', 'heron'], only: true });
  check('forced build: the run holds exactly the forced pacts it reached', r.held.every((p) => ['moth', 'boar', 'heron'].includes(p)));
  const alone = playInstrumented('pol-alone', 'heuristic', { walkAlone: true, noPacts: true });
  check('walk-alone runs take no pact', alone.held.length === 0);
}
{
  const S = applyAction(newRun('need'), { type: 'pact', spirit: null }).state;
  const n0 = bossNeed(S);
  S.pacts = ['stag']; const n1 = bossNeed(S);
  check('bossNeed: a cheaper Shield lowers the oil wanted at the Threshold', n1 < n0, `${n0} -> ${n1}`);
  const T = applyAction(newRun('plan'), { type: 'pact', spirit: null }).state; T.oil = 20; T.brightness = 2;
  startStandoff(T, 'gloamling', {}, []);
  const p = planFight(T, T.standoff, true);
  check('planFight: a Gloamling at Bright is a one-turn, 2-oil banish', p.ok && p.spend === 2, JSON.stringify(p));
}
done();
