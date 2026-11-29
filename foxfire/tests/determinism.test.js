import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newRun, legalActions, applyAction } from '../src/rules/engine.js';
import { POLICIES } from '../src/rules/bots.js';
import { playRun, check, done } from './lib.js';

let same = true, firstDiff = '';
for (let i = 0; i < 200; i++) {
  const a = playRun('det' + i, 'casual');
  const b = playRun('det' + i, 'casual');
  if (JSON.stringify(a.state) !== JSON.stringify(b.state)) { same = false; firstDiff = 'det' + i; break; }
}
check('200 seeds: the casual bot plays each twice to deep-equal final states', same, firstDiff);
const a = playRun('det-x', 'casual'), b = playRun('det-y', 'casual');
check('different seeds play differently', JSON.stringify(a.state) !== JSON.stringify(b.state));

// JSON round-trip of a mid-run state continues identically
{
  const { actions } = playRun('roundtrip', 'casual');
  let S = newRun('roundtrip', { mode: 'random', legacy: [] });
  const mid = Math.floor(actions.length / 2);
  for (let i = 0; i < mid; i++) S = applyAction(S, actions[i]).state;
  let T = JSON.parse(JSON.stringify(S));
  for (let i = mid; i < actions.length; i++) { S = applyAction(S, actions[i]).state; T = applyAction(T, actions[i]).state; }
  check('a mid-run state survives a JSON round trip and continues identically', JSON.stringify(S) === JSON.stringify(T) && (S.phase === 'won' || S.phase === 'lost'));
}
// same seed + legacy + actions -> same run, regardless of other streams
{
  const legacy = [{ id: 'g1', name: 'Maren Half-Wick', region: 0, fate: 'tale', date: '2026-01-01' }];
  const x = playRun('legacy-det', 'casual', {}, legacy), y = playRun('legacy-det', 'casual', {}, legacy);
  check('legacy runs are reproducible', JSON.stringify(x.state) === JSON.stringify(y.state));
}
// rules purity: grep src/rules
{
  const dir = fileURLToPath(new URL('../src/rules/', import.meta.url));
  const bad = [];
  for (const f of readdirSync(dir)) {
    const src = readFileSync(dir + f, 'utf8').replace(/\/\/.*$/gm, '');
    for (const pat of ['Math.random', 'Date', 'localStorage', 'document', 'window', 'performance']) if (new RegExp('\\b' + pat.replace('.', '\\.') + '\\b').test(src)) bad.push(f + ':' + pat);
  }
  check('no Math.random, Date, localStorage, document or window under src/rules/', bad.length === 0, bad.join(', '));
}
done();
