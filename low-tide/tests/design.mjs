// Design health study: node tests/design.mjs [maps=40] [seed0=9100] [parts=mirror,noskiff,notower]
// Answers the questions of the design review with Medium self-play on the real rules:
//  - mirror:  Medium vs Medium. Coral win share, actions per turn by round (dead time at high water), how often
//             each unit/building is used, churn (units lost in combat), how sticky an early beacon lead is.
//  - noskiff: a Medium that never builds boats against plain Medium, both sides. ~50% = boats add nothing.
//  - notower: a Medium that never raises a Stilt Tower against plain Medium, both sides.
// Writes tests/results/design$TAG.json. Rule variants: LT_CONFIG='{"units":{"skiff":{"hp":3}}}' node tests/design.mjs
import fs from 'node:fs';
import { runJobs, progressPrinter } from './lib/pool.mjs';
import { pct, wilson, mean } from './lib/sim.mjs';
import { PROFILES } from '../src/ai/profiles.js';

const MAPS = +(process.argv[2] || 40), SEED0 = +(process.argv[3] || 9100);
const PARTS = (process.argv[4] || 'mirror,noskiff,notower').split(',');
const TAG = process.env.TAG || '';
const W = { beacon: 1, village: 1, tower: 1, shipyard: 1, shells: 1, unit: 1, pullBeacon: 1, pullVillage: 1, pullCapital: 1, skiff: 1 };
const VARIANTS = {
  noskiff: { ...PROFILES.medium, name: 'noskiff', base: 'medium', skiffs: false },
  notower: { ...PROFILES.medium, name: 'notower', base: 'medium', w: { ...W, tower: -4 } },
};

const jobs = [];
for (let k = 0; k < MAPS; k++) {
  const seed = SEED0 + k;
  if (PARTS.includes('mirror')) jobs.push({ seed, policies: ['medium', 'medium'], tag: 'mirror' });
  for (const v of ['noskiff', 'notower']) if (PARTS.includes(v)) {
    jobs.push({ seed, policies: [VARIANTS[v], 'medium'], tag: v });
    jobs.push({ seed, policies: ['medium', VARIANTS[v]], tag: v });
  }
}
const t0 = Date.now();
const res = await runJobs(jobs, { onProgress: progressPrinter('design') });
const by = (tag) => res.filter((r, i) => jobs[i].tag === tag && !r.error);
const errors = res.filter((r) => r.error);
const out = { maps: MAPS, seeds: `${SEED0}..${SEED0 + MAPS - 1}`, seconds: 0, errors: errors.length };

function leaderWins(games, afterRound) {
  let n = 0, w = 0;
  for (const r of games) {
    const b = r.beaconHist[afterRound - 1]; if (!b || b[0] === b[1] || r.winner === 2) continue;
    n++; if ((b[0] > b[1] ? 0 : 1) === r.winner) w++;
  }
  return { games: n, leaderWinPct: pct(w, n) };
}

if (PARTS.includes('mirror')) {
  const g = by('mirror'), sides = g.flatMap((r) => r.side);
  const actsByRound = [];
  for (let rd = 0; rd < 24; rd++) { const xs = sides.map((sd) => sd.actsByRound[rd]).filter((x) => x != null); actsByRound.push(+mean(xs).toFixed(2)); }
  const per = (f) => +mean(sides.map(f)).toFixed(2);
  const highRounds = [7, 8, 15, 16, 23, 24].map((r) => actsByRound[r - 1]);
  out.mirror = {
    games: g.length, coralWinPct: pct(g.filter((r) => r.winner === 0).length, g.length), ci95: wilson(g.filter((r) => r.winner === 0).length, g.length),
    reasons: g.reduce((a, r) => ((a[r.reason] = (a[r.reason] || 0) + 1), a), {}),
    actsByRound, meanActsHighWater: +mean(highRounds).toFixed(2), minActsHighWater: Math.min(...highRounds),
    perSide: {
      runner: per((sd) => sd.recruited.runner), warden: per((sd) => sd.recruited.warden), skiff: per((sd) => sd.recruited.skiff),
      village: per((sd) => sd.built.village), tower: per((sd) => sd.built.tower), shipyard: per((sd) => sd.built.shipyard),
      attacks: per((sd) => sd.attacks), lostCombat: per((sd) => sd.lostCombat), drowned: per((sd) => sd.drowned), shellsEnd: per((sd) => sd.shellsEnd),
    },
    sidesUsingSkiffsPct: pct(sides.filter((sd) => sd.recruited.skiff > 0).length, sides.length),
    sidesUsingTowersPct: pct(sides.filter((sd) => sd.built.tower > 0).length, sides.length),
    sidesWithZeroUnitsAtEndPct: pct(g.reduce((a, r) => a + r.unitsEnd.filter((x) => x === 0).length, 0), sides.length),
    leader: { after8: leaderWins(g, 8), after12: leaderWins(g, 12), after22: leaderWins(g, 22) },
  };
}
for (const v of ['noskiff', 'notower']) if (PARTS.includes(v)) {
  const g = by(v);
  let sc = 0, asC = [0, 0], asV = [0, 0];
  for (const r of g) {
    const p = r.policies[0] === v ? 0 : 1;
    const s = r.winner === 2 ? 0.5 : r.winner === p ? 1 : 0;
    sc += s; if (p === 0) { asC[0] += s; asC[1]++; } else { asV[0] += s; asV[1]++; }
  }
  out[v] = { games: g.length, scorePctVsMedium: pct(sc, g.length), ci95: wilson(sc, g.length), asCoral: `${asC[0]}/${asC[1]}`, asViolet: `${asV[0]}/${asV[1]}` };
}
out.seconds = Math.round((Date.now() - t0) / 1000);
if (process.env.LT_CONFIG) out.config = JSON.parse(process.env.LT_CONFIG);
console.log(JSON.stringify(out, null, 1));
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./results/design${TAG}.json`, import.meta.url), JSON.stringify(out, null, 1));
if (errors.length) console.error(errors.slice(0, 3));
