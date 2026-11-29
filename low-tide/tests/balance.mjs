// Balance study: node tests/balance.mjs [gamesPerPair=40] [seed0=7000] [mirrorGames=200]
// (a) Strategy round robin: the strategy bots of tests/lib/strategies.mjs and the plain Medium AI play each
//     other, each pairing on gamesPerPair/2 maps with both side assignments.
// (b) Usage sample: mirrorGames Medium-vs-Medium games. For every unit and building type: how often it is used
//     and the win rate of the side that used it more than its opponent; game length, decisiveness, drownings.
// Writes tests/results/balance.json.
import fs from 'node:fs';
import { runJobs, progressPrinter } from './lib/pool.mjs';
import { pct, wilson, mean, median } from './lib/sim.mjs';
import { STRATEGIES } from './lib/strategies.mjs';

const PER = +(process.argv[2] || 40), SEED0 = +(process.argv[3] || 7000), MIRROR = +(process.argv[4] || 200);
const NAMES = ['medium', ...Object.keys(STRATEGIES)];
const TAG = process.env.TAG || '';

const jobs = [];
for (let i = 0; i < NAMES.length; i++) for (let j = i + 1; j < NAMES.length; j++) {
  for (let k = 0; k < PER; k++) { const seed = SEED0 + (k >> 1); jobs.push({ seed, policies: k % 2 ? [NAMES[j], NAMES[i]] : [NAMES[i], NAMES[j]], tag: 'rr' }); }
}
for (let k = 0; k < MIRROR; k++) jobs.push({ seed: SEED0 + 1000 + k, policies: ['medium', 'medium'], tag: 'mirror' });
const t0 = Date.now();
const res = await runJobs(jobs, { onProgress: progressPrinter('balance') });
const errors = res.filter((r) => r.error);
const ok = res.filter((r) => !r.error);
const rr = ok.filter((r, k) => jobs[res.indexOf(r)].tag === 'rr');
const mirror = ok.filter((r) => jobs[res.indexOf(r)].tag === 'mirror');

// (a) matrix: row's win % against column (draws count half)
const matrix = {}, overall = {};
for (const a of NAMES) { matrix[a] = {}; overall[a] = { games: 0, score: 0 }; }
for (const r of rr) {
  const [a, b] = r.policies;
  for (const [x, y, p] of [[a, b, 0], [b, a, 1]]) {
    const sc = r.winner === 2 ? 0.5 : r.winner === p ? 1 : 0;
    const cell = (matrix[x][y] ||= { games: 0, score: 0 });
    cell.games++; cell.score += sc; overall[x].games++; overall[x].score += sc;
  }
}
const matrixPct = {}; for (const a of NAMES) { matrixPct[a] = {}; for (const b of NAMES) if (matrix[a][b]) matrixPct[a][b] = pct(matrix[a][b].score, matrix[a][b].games); }
const overallPct = {}; for (const a of NAMES) overallPct[a] = { games: overall[a].games, scorePct: pct(overall[a].score, overall[a].games), ci95: wilson(overall[a].score, overall[a].games) };

// per-strategy behaviour (what each bot actually built)
const behaviour = {};
for (const r of rr) for (let p = 0; p < 2; p++) {
  const n = r.policies[p], sd = r.side[p];
  const b = (behaviour[n] ||= { sides: 0, runner: 0, warden: 0, skiff: 0, village: 0, tower: 0, shipyard: 0, attacks: 0, harvests: 0, capitalWins: 0, drowned: 0 });
  b.sides++; for (const k of ['runner', 'warden', 'skiff']) b[k] += sd.recruited[k]; for (const k of ['village', 'tower', 'shipyard']) b[k] += sd.built[k];
  b.attacks += sd.attacks; b.harvests += sd.harvests; b.drowned += sd.drowned; if (r.winner === p && r.reason === 'capital') b.capitalWins++;
}
for (const n in behaviour) { const b = behaviour[n]; for (const k of Object.keys(b)) if (k !== 'sides') b[k] = +(b[k] / b.sides).toFixed(2); }

// (b) usage and win correlation in the mirror sample
function usage(games) {
  const kinds = [['recruited', 'runner'], ['recruited', 'warden'], ['recruited', 'skiff'], ['built', 'village'], ['built', 'tower'], ['built', 'shipyard'], ['x', 'harvests'], ['x', 'attacks'], ['x', 'drowned']];
  const out = {};
  for (const [grp, k] of kinds) {
    const val = (sd) => (grp === 'x' ? sd[k] : sd[grp][k]);
    let used = 0, sides = 0, more = 0, moreWins = 0, total = 0;
    for (const r of games) {
      for (let p = 0; p < 2; p++) { sides++; const v = val(r.side[p]); total += v; if (v > 0) used++; }
      const v0 = val(r.side[0]), v1 = val(r.side[1]);
      if (v0 !== v1 && r.winner !== 2) { more++; if ((v0 > v1 ? 0 : 1) === r.winner) moreWins++; }
    }
    out[k] = { perSidePerGame: +(total / sides).toFixed(2), sidesUsingItPct: pct(used, sides), gamesWithDifference: more, winPctOfSideWithMore: pct(moreWins, more), ci95: wilson(moreWins, more) };
  }
  return out;
}
function shape(games) {
  const n = games.length, reasons = {}, rounds = [], margin = {}, drown = [], drownSpring = [], lost = [];
  let coral = 0;
  for (const r of games) {
    reasons[r.reason] = (reasons[r.reason] || 0) + 1; rounds.push(r.rounds);
    if (r.reason !== 'capital') { const m = Math.abs(r.beacons[0] - r.beacons[1]); margin[m] = (margin[m] || 0) + 1; }
    if (r.winner === 0) coral++;
    for (const sd of r.side) { drown.push(sd.drowned); drownSpring.push(sd.drownedSpring); lost.push(sd.lostCombat); }
  }
  const capR = games.filter((r) => r.reason === 'capital').map((r) => r.rounds);
  return {
    games: n, coralWinPct: pct(coral, n), reasons, reasonPct: Object.fromEntries(Object.entries(reasons).map(([k, v]) => [k, pct(v, n)])),
    meanRounds: +mean(rounds).toFixed(2), medianCapitalRound: median(capR), beaconMarginAtEnd: margin,
    decisivePct: pct(games.filter((r) => r.reason === 'capital' || (r.reason === 'beacons' && Math.abs(r.beacons[0] - r.beacons[1]) >= 2)).length, n),
    drownedPerSidePerGame: +mean(drown).toFixed(2), drownedAtSpringPerSidePerGame: +mean(drownSpring).toFixed(2),
    gamesWithAnyDrowningPct: pct(games.filter((r) => r.side[0].drowned + r.side[1].drowned > 0).length, n),
    lostInCombatPerSidePerGame: +mean(lost).toFixed(2),
  };
}
const summary = {
  seconds: Math.round((Date.now() - t0) / 1000), errors: errors.length, gamesPerPair: PER, seeds: `${SEED0}..${SEED0 + (PER >> 1) - 1} (round robin), ${SEED0 + 1000}..${SEED0 + 999 + MIRROR} (mirror)`,
  roundRobin: { overall: overallPct, matrix: matrixPct, behaviour, shape: shape(rr) },
  mirror: { shape: shape(mirror), usage: usage(mirror) },
};
console.log(JSON.stringify(summary, null, 1));
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./results/balance${TAG}.json`, import.meta.url), JSON.stringify(summary, null, 1));
if (errors.length) console.error(errors.slice(0, 3));
