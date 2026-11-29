// Self-play: node tests/selfplay.mjs [A] [B] [games] [nodeBudget] [firstSeed]
// Plays games with A as Coral on even seeds-index and B as Coral on odd ones (colours swapped), reports stats.
import * as L from '../src/rules/index.js';
import { chooseTurn } from '../src/ai/search.js';

const A = process.argv[2] || 'easy', B = process.argv[3] || 'easy';
const GAMES = +(process.argv[4] || 20);
const NODES = process.argv[5] ? +process.argv[5] : null;
const SEED0 = +(process.argv[6] || 1000);

export function playGame(seed, coral, violet, nodes, log) {
  let s = L.createGame({ seed });
  const prof = [coral, violet];
  const info = { drownedOutsideSpring: [0, 0], shipyard: [false, false], skiffs: [0, 0], maxMs: [0, 0], depth: [[], []], actions: [] };
  while (s.winner < 0) {
    const budget = nodes ? { nodes } : {};
    const r = chooseTurn(s, prof[s.turn], budget);
    info.maxMs[s.turn] = Math.max(info.maxMs[s.turn], r.ms); info.depth[s.turn].push(r.depth);
    info.actions.push(r.actions.length);
    for (const a of r.actions) {
      const res = L.applyAction(s, a); s = res.state;
      for (const e of res.events) {
        if (e.type === 'built' && e.kind === 'shipyard') info.shipyard[e.owner] = true;
        if (e.type === 'recruited' && e.kind === 'skiff') info.skiffs[e.owner]++;
      }
    }
    const res = L.applyAction(s, { t: 'endTurn' }); s = res.state;
    for (const e of res.events) if (e.type === 'drowned') {
      if (s.tide[s.round - 1] !== 4) info.drownedOutsideSpring[e.owner]++;
      if (log) console.log('  drowned', e.unitType, 'owner', e.owner, 'round', s.round, 'level', s.tide[s.round - 1]);
    }
  }
  return { s, info };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tally = { [A]: 0, [B]: 0, draw: 0 }, reasons = {}, firstWins = [0, 0];
  const drown = { [A]: 0, [B]: 0 }, yard = { [A]: 0, [B]: 0 }, maxMs = { [A]: 0, [B]: 0 };
  let errors = 0, rounds = 0, acts = [];
  const t0 = Date.now();
  for (let k = 0; k < GAMES; k++) {
    const seed = SEED0 + k;
    const swap = k % 2 === 1;
    const coral = swap ? B : A, violet = swap ? A : B;
    try {
      const { s, info } = playGame(seed, coral, violet, NODES, process.env.LOG);
      rounds += s.round; acts.push(...info.actions);
      const names = [coral, violet];
      if (s.winner === 2) tally.draw++; else { tally[names[s.winner]]++; firstWins[s.winner]++; }
      reasons[s.winReason] = (reasons[s.winReason] || 0) + 1;
      for (let p = 0; p < 2; p++) { drown[names[p]] += info.drownedOutsideSpring[p]; if (info.shipyard[p]) yard[names[p]]++; maxMs[names[p]] = Math.max(maxMs[names[p]], info.maxMs[p]); }
      if (process.env.VERBOSE) console.log(seed, coral, 'vs', violet, '->', s.winner, s.winReason, L.beaconCount(s), 'depths', info.depth.map((d) => d.join('')).join(' / '));
    } catch (e) { errors++; console.error('game', seed, 'error', e.stack); }
  }
  acts.sort((x, y) => x - y);
  const n = GAMES;
  console.log(JSON.stringify({
    pairing: `${A} vs ${B}`, games: n, nodes: NODES, wins: tally, winShareA: +(tally[A] / n).toFixed(3),
    coralWins: firstWins[0], violetWins: firstWins[1], reasons, errors,
    drownedOutsideSpringPerGame: { [A]: +(drown[A] / n).toFixed(2), [B]: +(drown[B] / n).toFixed(2) },
    shipyardGames: yard, maxMs, medianActionsPerTurn: acts[acts.length >> 1], meanRounds: rounds / n, seconds: (Date.now() - t0) / 1000,
  }, null, 1));
}
