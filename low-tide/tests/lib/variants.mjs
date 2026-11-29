// Experiment runner for side compensation: node tests/lib/variants.mjs maps seed0 salts "c,v;c,v;..." [levels]
// Plays mirrored Easy (salts) and Medium games per map with the given starting shells, prints Coral win %.
import { runJobs } from './pool.mjs';
import { pct, wilson } from './sim.mjs';
const [maps, seed0, salts] = [+process.argv[2], +process.argv[3], +process.argv[4]];
const variants = process.argv[5].split(';').map((v) => v.split(',').map(Number));
const levels = (process.argv[6] || 'easy,medium').split(',');
for (const sh of variants) {
  const jobs = [];
  for (let k = 0; k < maps; k++) for (const lv of levels) for (let salt = 0; salt < (lv === 'easy' ? salts : 1); salt++) jobs.push({ seed: seed0 + k, policies: [lv, lv], salt, variant: { shells: sh } });
  const res = await runJobs(jobs);
  const out = {};
  for (const lv of levels) {
    const r = res.filter((x, i) => jobs[i].policies[0] === lv && !x.error);
    const c = r.filter((x) => x.winner === 0).length, d = r.filter((x) => x.winner === 2).length;
    out[lv] = { games: r.length, coralPct: pct(c, r.length), ci95: wilson(c, r.length), drawPct: pct(d, r.length), capitalPct: pct(r.filter((x) => x.reason === 'capital').length, r.length) };
  }
  console.log(JSON.stringify({ shells: sh, ...out }));
}
