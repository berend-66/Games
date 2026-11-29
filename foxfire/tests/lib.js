// Shared helpers for the Node tests and the balance sim.
import { newRun, legalActions, applyAction, setOfferHook } from '../src/rules/engine.js';
import { POLICIES } from '../src/rules/bots.js';

let failures = 0, passes = 0;
export function check(name, cond, detail = '') {
  if (cond) { passes++; console.log('PASS', name); }
  else { failures++; console.log('FAIL', name, detail); }
}
export function done() {
  console.log(`\n${passes} passed, ${failures} failed`);
  if (failures) process.exit(1);
}
// Plays one full run. hook(S) may adjust offers (sim build forcing). Returns {state, actions, history}.
export function playRun(seed, policy = 'casual', opts = {}, legacy = [], hook = null, maxActions = 2000) {
  setOfferHook(null);
  let S = newRun(seed, { mode: 'random', legacy, firstRun: !!opts.firstRun, tier: opts.tier || 0 });
  const actions = [];
  const pol = typeof policy === 'function' ? policy : POLICIES[policy];
  const trace = opts.trace ? [] : null;
  for (let k = 0; k < maxActions && S.phase !== 'won' && S.phase !== 'lost'; k++) {
    if (hook) S = hook(S) || S;
    const legal = legalActions(S);
    const a = pol(S, legal, opts);
    if (!a) throw new Error('policy returned nothing in phase ' + S.phase);
    const clean = { ...a }; delete clean.preview;
    actions.push(clean);
    const r = applyAction(S, clean);
    if (trace) trace.push({ phase: S.phase, oil: S.oil, region: S.region, row: S.row, a: clean });
    S = r.state;
  }
  return { state: S, actions, trace };
}
