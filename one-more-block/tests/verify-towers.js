// node tests/verify-towers.js [count=500] [workers=4] [out.json]
// Generates `count` towers (60 % plain seeds 1.., 40 % daily towers from 2026-11-29 on), on worker
// threads, and for every tower checks:
//  - it generates (counting deterministic layout repairs) and every promise of the generator holds:
//    window >= Wmin(d) for every jump touching a moving block, rule C for every pair, consecutive blocks
//    never touch, every Rest hop proven both ways;
//  - the cached form (as the browser stores it) re-proves with the same par;
//  - a full NON-practice run of the runner bot through the real game loop (sim.js stepRun, the actual
//    controller) reaches the summit inside the night limit, banking on the way, at exactly par;
//  - "jitter": for every moving jump, random take-off ticks anywhere inside the reported good
//    windows (not just on the solver's 50 ms samples) with a random clumsy variant still land.
// Prints a summary and writes all numbers as JSON (default /tmp/omb-verify-towers.json).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { CFG } from '../src/config.js';
import { generateTower, towerToJSON, towerFromJSON } from '../src/core/generator.js';
import { isMoving, clearanceOk, everOverlap } from '../src/core/blocks.js';
import { wMin, wMax, jumpIdxs, FULL_WINDOW } from '../src/core/solver.js';
import { attempt, POLICIES, VARIANTS } from '../src/core/bot.js';
import { proveTower, driveRoute } from '../src/core/runner.js';
import { newRun } from '../src/core/sim.js';
import { dailySeed, dailyId } from '../src/core/daily.js';
import { mulberry32 } from '../src/core/rng.js';

const JITTER_PER_JUMP = 4;

function seedList(n) {
  const out = [];
  const nDaily = Math.round(n * 0.4);
  for (let i = 1; i <= n - nDaily; i++) out.push({ seed: i, id: 'seed-' + i.toString(36), kind: 'seed' });
  const d0 = Date.UTC(2026, 10, 29);
  for (let i = 0; i < nDaily; i++) {
    const ds = new Date(d0 + i * 86400000).toISOString().slice(0, 10);
    out.push({ seed: dailySeed(ds), id: dailyId(ds), kind: 'daily', date: ds });
  }
  return out;
}

function analyse(info) {
  const r = { id: info.id, seed: info.seed, kind: info.kind, problems: [] };
  const t0 = performance.now();
  let tower;
  try { tower = generateTower(info.seed, info.id); } catch (e) { r.genError = String(e.message); return r; }
  r.genMs = Math.round(performance.now() - t0);
  r.salt = tower.layoutSalt || 0;
  r.parTicks = tower.parTicks; r.nightTicks = tower.nightTicks;
  r.stats = { retries: tower.stats.retries, fallbacks: tower.stats.fallbacks, backtracks: tower.stats.backtracks, clearance: tower.stats.clearance, overlap: tower.stats.overlap };
  const B = tower.blocks, start = B[tower.startId];
  r.summitHeight = +(B[tower.summitId].y - start.y).toFixed(3);
  r.kinds = {};
  r.jumps = [];
  for (let i = 1; i < tower.route.length; i++) {
    const a = B[tower.route[i - 1]], b = B[tower.route[i]];
    r.kinds[b.kind] = (r.kinds[b.kind] || 0) + 1;
    const moving = isMoving(a) || isMoving(b);
    const d = b.role === 'summit' ? 1 : b.slot / 44;
    const need = moving ? wMin(d) : 1;
    const j = { i, section: b.section, d: +d.toFixed(3), h: +(b.y - start.y).toFixed(2), from: a.kind, to: b.kind, moving, w: b.sol.w, need, policy: b.sol.policy,
      overWmax: isMoving(b) && b.sol.w > wMax(d) };
    if (!(b.sol.w >= need)) r.problems.push(`window ${b.sol.w} < ${need} into block ${b.id}`);
    if (everOverlap(a, b, CFG.world.overlapPad - 1e-6)) r.problems.push(`consecutive blocks ${a.id},${b.id} touch`);
    r.jumps.push(j);
  }
  for (const id of tower.rests) { const rb = B[id]; if (!(rb.sol && rb.sol.w >= 800 && rb.backSol && rb.backSol.w >= 800)) r.problems.push(`rest ${id} hop not proven both ways`); }
  const skip = new Set();
  for (let i = 1; i < tower.route.length; i++) skip.add(tower.route[i - 1] + ',' + tower.route[i]);
  for (const id of tower.rests) skip.add(B[id].junctionOf + ',' + id);
  let pairs = 0;
  for (let i = 0; i < B.length; i++) for (let k = i + 1; k < B.length; k++) {
    if (skip.has(i + ',' + k)) continue;
    pairs++;
    if (!clearanceOk(B[i], B[k])) r.problems.push(`rule C ${i},${k}`);
  }
  r.pairsChecked = pairs;
  // Re-prove from the cached form (what the browser loads on a second visit).
  const cached = towerFromJSON(towerToJSON(tower));
  const p2 = proveTower(cached);
  r.cacheProof = p2.ok && p2.parTicks === tower.parTicks;
  if (!r.cacheProof) r.problems.push(`cache re-proof ${p2.ok ? 'par ' + p2.parTicks : 'failed at ' + p2.failedAt}`);
  // A real (non-practice) run through stepRun: night is live, scoring is live.
  const run = newRun(cached, { practice: false });
  const climb = driveRoute(run, cached.topId);
  const evs = climb.events;
  r.realRun = { ok: climb.ok && run.mode === 'won', ticks: run.winTick, banked: run.score.banked, banks: evs.filter((e) => e.type === 'bank' && e.points > 0).length,
    falls: run.falls, onBeat: evs.filter((e) => e.type === 'land' && e.onBeat).length, lands: evs.filter((e) => e.type === 'land').length };
  if (!r.realRun.ok) r.problems.push('real run did not reach the summit');
  else if (run.winTick !== tower.parTicks) r.problems.push(`real run ${run.winTick} ticks vs par ${tower.parTicks}`);
  if (run.winTick >= tower.nightTicks) r.problems.push('real run finished after nightfall');
  // Jitter: random take-off ticks inside good windows, random variant, the tower's full collision set.
  const R = mulberry32(info.seed ^ 0x5bd1e995);
  let jt = 0, jok = 0; const jfails = [];
  for (let i = 1; i < tower.route.length; i++) {
    const ia = tower.route[i - 1], ib = tower.route[i], b = B[ib];
    if (!b.sol.good) continue;
    const good = b.sol.good, ticks = [];
    for (let k = 0; k < 100; k++) if (good[k]) { ticks.push(6 * k); if (good[(k + 1) % 100]) for (let q = 1; q < 6; q++) ticks.push((6 * k + q) % 600); }
    if (!ticks.length) continue;
    const idxs = jumpIdxs(B, ia, ib, i >= 2 ? tower.route[i - 2] : -1, B.length);
    for (let n = 0; n < JITTER_PER_JUMP; n++) {
      const t = ticks[Math.floor(R() * ticks.length)] + 600 * (1 + Math.floor(R() * 3));
      const v = VARIANTS[Math.floor(R() * VARIANTS.length)];
      const res = attempt(B, ia, ib, t, POLICIES[b.sol.policy], v, idxs);
      jt++; if (res.ok) jok++; else jfails.push({ block: ib, section: b.section, t0: t % 600, variant: v, w: b.sol.w });
    }
  }
  r.jitter = { tried: jt, ok: jok, fails: jfails.slice(0, 10) };
  return r;
}

if (!isMainThread) {
  parentPort.on('message', (info) => { if (info === null) process.exit(0); parentPort.postMessage(analyse(info)); });
} else {
  const N = Number(process.argv[2] || 500), NW = Number(process.argv[3] || 4), OUT = process.argv[4] || '/tmp/omb-verify-towers.json';
  const list = seedList(N);
  const results = [];
  const startAll = Date.now();
  await new Promise((resolve) => {
    let next = 0, live = 0;
    const self = fileURLToPath(import.meta.url);
    for (let w = 0; w < NW; w++) {
      const wk = new Worker(self); live++;
      const feed = () => { if (next < list.length) wk.postMessage(list[next++]); else wk.postMessage(null); };
      wk.on('message', (res) => {
        results.push(res);
        if (results.length % 25 === 0) console.log(`... ${results.length}/${N} towers (${((Date.now() - startAll) / 1000).toFixed(0)} s)`);
        feed();
      });
      wk.on('exit', () => { if (--live === 0) resolve(); });
      wk.on('error', (e) => { console.error('worker error', e); });
      feed();
    }
  });
  const wall = (Date.now() - startAll) / 1000;
  // ---- aggregate
  const q = (arr, p) => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
  const okT = results.filter((r) => !r.genError);
  const S = {
    towers: results.length, generated: okT.length, genErrors: results.filter((r) => r.genError).map((r) => `${r.id}: ${r.genError}`),
    repaired: okT.filter((r) => r.salt > 0).map((r) => r.id), wallSeconds: +wall.toFixed(0),
    genMs: { min: q(okT.map((r) => r.genMs), 0), median: q(okT.map((r) => r.genMs), 0.5), p95: q(okT.map((r) => r.genMs), 0.95), max: q(okT.map((r) => r.genMs), 1) },
    parSeconds: { min: q(okT.map((r) => r.parTicks / 120), 0), median: q(okT.map((r) => r.parTicks / 120), 0.5), max: q(okT.map((r) => r.parTicks / 120), 1) },
    nightSeconds: { min: q(okT.map((r) => r.nightTicks / 120), 0), median: q(okT.map((r) => r.nightTicks / 120), 0.5), max: q(okT.map((r) => r.nightTicks / 120), 1) },
    summitHeight: { min: q(okT.map((r) => r.summitHeight), 0), median: q(okT.map((r) => r.summitHeight), 0.5), max: q(okT.map((r) => r.summitHeight), 1) },
    towersWithProblems: okT.filter((r) => r.problems.length).map((r) => ({ id: r.id, problems: r.problems.slice(0, 5) })),
    cacheProofOk: okT.filter((r) => r.cacheProof).length, realRunOk: okT.filter((r) => r.realRun.ok && !r.problems.some((p) => p.startsWith('real run'))).length,
    pairsChecked: okT.reduce((a, r) => a + r.pairsChecked, 0),
    fallbackSlots: okT.reduce((a, r) => a + r.stats.fallbacks, 0), slots: okT.reduce((a, r) => a + r.jumps.length, 0),
    backtracks: okT.reduce((a, r) => a + r.stats.backtracks, 0),
    realRunBanks: { min: q(okT.map((r) => r.realRun.banks), 0), median: q(okT.map((r) => r.realRun.banks), 0.5) },
    botOnBeatRate: +(okT.reduce((a, r) => a + r.realRun.onBeat, 0) / okT.reduce((a, r) => a + r.realRun.lands, 0)).toFixed(3),
  };
  const kinds = {}; for (const r of okT) for (const [k, v] of Object.entries(r.kinds)) kinds[k] = (kinds[k] || 0) + v;
  S.kindsPerTower = Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, +(v / okT.length).toFixed(1)]));
  const all = okT.flatMap((r) => r.jumps);
  const mov = all.filter((j) => j.moving);
  S.movingJumps = mov.length; S.staticJumps = all.length - mov.length;
  S.windowViolations = all.filter((j) => j.w < j.need).length;
  S.movingWindow = { min: q(mov.map((j) => j.w), 0), p10: q(mov.map((j) => j.w), 0.1), median: q(mov.map((j) => j.w), 0.5), fullShare: +(mov.filter((j) => j.w >= FULL_WINDOW).length / mov.length).toFixed(3) };
  // by section (the difficulty ramp) and by height band
  const band = (rows, key, keys) => keys.map((k) => {
    const rs = rows.filter((j) => key(j) === k), m = rs.filter((j) => j.moving), ws = m.map((j) => j.w);
    const tight = m.filter((j) => j.w < FULL_WINDOW).map((j) => j.w);
    return { band: k, jumps: rs.length, moving: m.length, movingShare: +(m.length / Math.max(1, rs.length)).toFixed(2),
      wMin: q(ws, 0), wP10: q(ws, 0.1), wP25: q(ws, 0.25), wMedian: q(ws, 0.5), fullShare: +(m.filter((j) => j.w >= FULL_WINDOW).length / Math.max(1, m.length)).toFixed(2),
      timedMedian: q(tight, 0.5), needMin: Math.min(...m.map((j) => j.need)), needMax: Math.max(...m.map((j) => j.need)),
      minMargin: m.length ? Math.min(...m.map((j) => j.w - j.need)) : null,
      movingDestOverWmax: m.filter((j) => j.overWmax).length, movingDest: m.filter((j) => !['still', 'rest'].includes(j.to)).length };
  });
  S.bySection = band(all, (j) => j.section, [1, 2, 3, 4, 5, 6]);
  S.byHeight = band(all, (j) => Math.min(6, Math.floor(j.h / 5)), [0, 1, 2, 3, 4, 5, 6]).map((r) => ({ ...r, band: `${r.band * 5}-${r.band * 5 + 5} m` }));
  const jt = okT.reduce((a, r) => a + r.jitter.tried, 0), jo = okT.reduce((a, r) => a + r.jitter.ok, 0);
  S.jitter = { tried: jt, ok: jo, rate: +(jo / jt).toFixed(5), fails: okT.flatMap((r) => r.jitter.fails.map((f) => ({ tower: r.id, ...f }))).slice(0, 30) };
  const daily = okT.filter((r) => r.kind === 'daily');
  S.dailyGenMs = { median: q(daily.map((r) => r.genMs), 0.5), max: q(daily.map((r) => r.genMs), 1) };
  fs.writeFileSync(OUT, JSON.stringify({ summary: S, towers: results }, null, 0));
  console.log(JSON.stringify(S, null, 1));
  // Jitter misses are holes shorter than the solver's 50 ms sampling step inside a reported window;
  // they are measured as a rate (tests/VERIFY.md) and fail the run only above 0.1 %.
  const bad = S.genErrors.length + S.towersWithProblems.length + (S.windowViolations ? 1 : 0) + (S.jitter.rate < 0.999 ? 1 : 0);
  console.log(`\n${bad ? 'FAIL' : 'PASS'} ${S.generated}/${S.towers} towers generated (${S.repaired.length} repaired), ${S.realRunOk} climbed end to end through stepRun, ${S.towersWithProblems.length} with problems, jitter ${jo}/${jt}`);
  process.exit(bad ? 1 : 0);
}
