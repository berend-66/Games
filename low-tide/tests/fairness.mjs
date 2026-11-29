// Map fairness: node tests/fairness.mjs [maps=300] [seed0=1] [easySalts=8] [levels=easy,medium]
// For each generated map, plays mirrored matches (the same AI on both sides): `easySalts` Easy-vs-Easy games
// that differ only in the seeded choice among near-best plans, plus one deterministic game per other level.
// Reports the Coral (first player) win share overall, per map, and against map features, and writes
// tests/results/fairness.json (summary) and tests/results/fairness-maps.json (per map).
import fs from 'node:fs';
import { runJobs, progressPrinter } from './lib/pool.mjs';
import { mapFeatures } from './lib/mapfeatures.mjs';
import { pct, wilson, mean } from './lib/sim.mjs';
import * as MG from '../src/rules/mapgen.js';

const MAPS = +(process.argv[2] || 300), SEED0 = +(process.argv[3] || 1), SALTS = +(process.argv[4] || 8);
const LEVELS = (process.argv[5] || 'easy,medium').split(',');
const TAG = process.env.TAG || '';
const RES = new URL('./results/', import.meta.url);

const seeds = []; for (let k = 0; k < MAPS; k++) seeds.push(SEED0 + k);
const jobs = [];
for (const seed of seeds) for (const lv of LEVELS) {
  const n = lv === 'easy' ? SALTS : 1;
  for (let salt = 0; salt < n; salt++) jobs.push({ seed, policies: [lv, lv], salt });
}
const t0 = Date.now();
const res = await runJobs(jobs, { onProgress: progressPrinter('fairness') });
const per = new Map(seeds.map((s) => [s, { ...mapFeatures(s), fair: MG.mapFairness ? MG.mapFairness(MG.generateMap(s)) : null, games: {} }]));
let errors = 0;
for (const r of res) {
  if (r.error) { errors++; console.error(r.error); continue; }
  const m = per.get(r.seed), lv = r.policies[0];
  m.games[lv] ||= { n: 0, coral: 0, violet: 0, draw: 0, capital: 0, centreFirstCoral: 0, rounds: [] };
  const x = m.games[lv];
  x.n++; if (r.winner === 0) x.coral++; else if (r.winner === 1) x.violet++; else x.draw++;
  if (r.reason === 'capital') x.capital++;
  if (r.centreFirst === 0) x.centreFirstCoral++;
  x.rounds.push(r.rounds);
}
const summary = { maps: MAPS, seeds: `${SEED0}..${SEED0 + MAPS - 1}`, easySalts: SALTS, errors, seconds: Math.round((Date.now() - t0) / 1000), levels: {} };
for (const lv of LEVELS) {
  let n = 0, c = 0, v = 0, d = 0, cap = 0, cf = 0; const share = [];
  for (const m of per.values()) {
    const x = m.games[lv]; if (!x) continue;
    n += x.n; c += x.coral; v += x.violet; d += x.draw; cap += x.capital; cf += x.centreFirstCoral;
    share.push((x.coral + 0.5 * x.draw) / x.n);
  }
  const hist = [0, 0, 0, 0, 0];
  for (const sh of share) hist[Math.min(4, Math.floor(sh * 5))]++;
  summary.levels[lv] = {
    games: n, coralWinPct: pct(c, n), ci95: wilson(c, n), violetWinPct: pct(v, n), drawPct: pct(d, n), capitalPct: pct(cap, n),
    centreBeaconTakenFirstByCoralPct: pct(cf, n),
    mapsByCoralShare: { '0-20%': hist[0], '20-40%': hist[1], '40-60%': hist[2], '60-80%': hist[3], '80-100%': hist[4] },
  };
}
// feature correlation with the Coral share (easy salts + other levels pooled per map)
const rows = [...per.values()].map((m) => {
  let n = 0, c = 0; for (const lv of LEVELS) { const x = m.games[lv]; if (x) { n += x.n; c += x.coral + 0.5 * x.draw; } }
  return { m, share: c / n };
});
const corr = (xs, ys) => {
  const mx = mean(xs), my = mean(ys); let a = 0, b = 0, c = 0;
  for (let i = 0; i < xs.length; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; c += (ys[i] - my) ** 2; }
  return b && c ? +(a / Math.sqrt(b * c)).toFixed(3) : 0;
};
const feats = ['attempt', 'runO', 'runNearFlank', 'runFarFlank', 'runHome', 'runEnemyHome', 'warO', 'warNearFlank', 'warEnemyCap', 'runEnemyCap', 'flankSkew', 'centreIslandHigh', 'centreHills', 'runBed', 'centreFirstEbb'];
summary.featureCorrelation = {};
for (const f of feats) summary.featureCorrelation[f] = corr(rows.map((r) => +r.m[f]), rows.map((r) => r.share));
summary.featureCorrelation.dryEbb = corr(rows.map((r) => r.m.dry[0]), rows.map((r) => r.share));
summary.featureCorrelation.dryHigh = corr(rows.map((r) => r.m.dry[3]), rows.map((r) => r.share));
if (rows[0].m.fair) for (const k of Object.keys(rows[0].m.fair)) summary.featureCorrelation['fair.' + k] = corr(rows.map((r) => +r.m.fair[k]), rows.map((r) => r.share));
// grouped views
const groupBy = (fn) => { const o = {}; for (const r of rows) { const k = fn(r.m); (o[k] ||= []).push(r.share); } const out = {}; for (const k of Object.keys(o).sort()) out[k] = { maps: o[k].length, coralShare: +(100 * mean(o[k])).toFixed(1) }; return out; };
summary.byShape = groupBy((m) => m.shape);
summary.bySpring = groupBy((m) => m.spring);
summary.byRunO = groupBy((m) => m.runO);
summary.byRunNearFlank = groupBy((m) => m.runNearFlank);
summary.byWarO = groupBy((m) => m.warO);
summary.byCentreHills = groupBy((m) => m.centreHills);
console.log(JSON.stringify(summary, null, 1));
fs.mkdirSync(RES, { recursive: true });
fs.writeFileSync(new URL(`./results/fairness${TAG}.json`, import.meta.url), JSON.stringify(summary, null, 1));
fs.writeFileSync(new URL(`./results/fairness-maps${TAG}.json`, import.meta.url), JSON.stringify([...per.values()].map((m) => { const o = { ...m }; for (const lv in o.games) delete o.games[lv].rounds; return o; })));
