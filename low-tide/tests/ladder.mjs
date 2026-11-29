// AI ladder: node tests/ladder.mjs [games=200] [pairs=all] [seed0=5000]
// Every pairing plays games/2 maps twice, once with each side as Coral (who moves first), so map and side
// effects cancel. pairs is a comma list like "easy:medium,hard:random". Writes tests/results/ladder$TAG.json.
import fs from 'node:fs';
import { runJobs, progressPrinter } from './lib/pool.mjs';
import { pct, wilson, mean, median } from './lib/sim.mjs';

const GAMES = +(process.argv[2] || 200);
const ALL = ['easy:random', 'medium:random', 'hard:random', 'medium:easy', 'hard:easy', 'hard:medium'];
const PAIRS = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : ALL;
const SEED0 = +(process.argv[4] || 5000);
const OUT = new URL(`./results/ladder${process.env.TAG || ''}.json`, import.meta.url);

export function summarise(A, B, res) {
  const n = res.length, w = { [A]: 0, [B]: 0, draw: 0 }, reasons = {}, asCoral = { [A]: [0, 0], [B]: [0, 0] };
  const drowned = { [A]: [], [B]: [] }, drownedNoSpring = { [A]: [], [B]: [] }, yards = { [A]: 0, [B]: 0 };
  let errors = 0, illegal = 0; const rounds = [], acts = [], nodes = { [A]: 0, [B]: 0 };
  for (const r of res) {
    if (r.error) { errors++; continue; }
    illegal += r.illegal; rounds.push(r.rounds);
    reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    if (r.winner === 2) w.draw++; else w[r.policies[r.winner]]++;
    for (let p = 0; p < 2; p++) {
      const name = r.policies[p], sd = r.side[p];
      asCoral[name][1] += p === 0 ? 1 : 0; if (p === 0 && r.winner === 0) asCoral[name][0]++;
      drowned[name].push(sd.drowned); drownedNoSpring[name].push(sd.drowned - sd.drownedSpring);
      if (sd.built.shipyard) yards[name]++;
      if (sd.turns) acts.push(sd.actions / sd.turns);
      nodes[name] = Math.max(nodes[name], sd.maxNodes);
    }
  }
  return {
    pair: `${A} vs ${B}`, games: n, errors, illegalActions: illegal,
    wins: w, winPctA: pct(w[A], n), ci95A: wilson(w[A], n),
    reasons, meanRounds: +mean(rounds).toFixed(2),
    winPctAsCoral: { [A]: pct(...asCoral[A]), [B]: pct(...asCoral[B]) },
    drownedPerGame: { [A]: +mean(drowned[A]).toFixed(2), [B]: +mean(drowned[B]).toFixed(2) },
    drownedOutsideSpringPerGame: { [A]: +mean(drownedNoSpring[A]).toFixed(2), [B]: +mean(drownedNoSpring[B]).toFixed(2) },
    shipyardGamesPct: { [A]: pct(yards[A], n), [B]: pct(yards[B], n) },
    medianActionsPerTurn: +median(acts).toFixed(1), maxNodes: nodes,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  for (const pair of PAIRS) {
    const [A, B] = pair.split(':');
    const jobs = [];
    for (let k = 0; k < GAMES; k++) {
      const seed = SEED0 + (k >> 1);
      jobs.push({ seed, policies: k % 2 ? [B, A] : [A, B] });
    }
    const t0 = Date.now();
    const res = await runJobs(jobs, { onProgress: progressPrinter(pair) });
    const sum = summarise(A, B, res);
    sum.seconds = Math.round((Date.now() - t0) / 1000);
    sum.seeds = `${SEED0}..${SEED0 + (GAMES >> 1) - 1}`;
    out[pair] = sum;
    console.log(JSON.stringify(sum));
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  }
}
