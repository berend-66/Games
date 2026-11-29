// Balance report: plays tens of thousands of complete runs through the real rules with the policy
// bots and prints (or writes) the measurements in tests/BALANCE.md.
//
//   node tests/balance.js                 2,000 runs per bot (about 23,000 runs in all), prints the report
//   node tests/balance.js --runs 400      smaller and faster
//   node tests/balance.js --write         also rewrites the measured section of tests/BALANCE.md
//   node tests/balance.js --workers 4     worker threads (default: CPU count, max 8)
//   node tests/balance.js --single 500    runs per single-pact experiment (default 500)
//
// Exits non-zero if a balance target fails.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { playInstrumented, aggregate, randomTrio, SPIRIT_IDS } from './harness.js';
import { GHOSTS } from '../src/rules/ghosts.js';
import { C } from '../src/rules/constants.js';

const BOTS = ['heuristic', 'always-dim', 'always-steady', 'always-bright', 'greedy', 'cautious'];
const REF = ['novice', 'casual', 'expert'];

if (!isMainThread) {
  const out = [];
  for (const t of workerData.tasks) {
    const opts = { ...t.opts };
    if (t.trio !== undefined) opts.build = randomTrio(t.trio);
    const r = playInstrumented(t.seed, t.policy, opts);
    r.job = t.job;
    if (opts.build) r.build = opts.build;
    out.push(r);
  }
  parentPort.postMessage(out);
} else {
  main();
}

function argv(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

async function main() {
  const N = +argv('runs', 2000);
  const W = Math.min(8, +argv('workers', cpus().length));
  const write = process.argv.includes('--write');
  const t0 = Date.now();
  const tasks = [];
  const add = (job, policy, n, opts = {}, extra = {}) => { for (let i = 0; i < n; i++) tasks.push({ job, policy, seed: 'bal' + i, opts, ...extra(i) }); };
  for (const b of BOTS) add(b, b, N, {}, () => ({}));
  for (const b of REF) add('ref:' + b, b, Math.round(N / 4), {}, () => ({}));
  const NP = +argv('single', 500);
  add('single:alone', 'heuristic', NP, { walkAlone: true, noPacts: true }, () => ({}));
  for (const p of SPIRIT_IDS) add('single:' + p, 'heuristic', NP, { build: [p], only: true }, () => ({}));
  add('trio', 'heuristic', N, { only: true }, (i) => ({ trio: i }));
  // difficulty tiers (unlocked after a dawn), for the careful and the casual bot
  const NT = Math.round(N / 2);
  for (let t = 1; t < C.tiers.length; t++) { add('tier' + t + ':heuristic', 'heuristic', NT, { tier: t }, () => ({})); add('tier' + t + ':casual', 'casual', Math.round(NT / 2), { tier: t }, () => ({})); }
  // the first night (shaped region 1, the first-night trio at the gate)
  add('first:heuristic', 'heuristic', NT, { firstRun: true }, () => ({}));
  add('first:casual', 'casual', NT, { firstRun: true }, () => ({}));
  add('first:novice', 'novice', NT, { firstRun: true }, () => ({}));
  // ghost pacts: one lost wanderer of each fate waits at the first waystone; the bot takes up their pact
  const NG = Math.round(N / 4);
  for (const g of GHOSTS) {
    const rec = { id: 'ghost-' + g.id, name: 'Test Ghost', fate: g.fate, region: 0, row: 4, shadeId: g.id === 'grudge' ? 'hound' : null, pacts: [], discoveries: 0, score: 0 };
    add('ghost:' + g.id, 'heuristic', NG, { legacy: [rec], forceGhost: true }, () => ({}));
  }

  // round-robin so every worker gets a similar mix of fast and slow bots
  const chunks = Array.from({ length: W }, () => []);
  tasks.forEach((t, i) => chunks[i % W].push(t));
  const parts = await Promise.all(chunks.map((c) => new Promise((res, rej) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { tasks: c } });
    w.on('message', res); w.on('error', rej);
  })));
  const recs = parts.flat();
  const by = {};
  for (const r of recs) (by[r.job] = by[r.job] || []).push(r);
  const secs = (Date.now() - t0) / 1000;
  const md = report(by, N, recs.length, secs);
  console.log(md.text);
  if (write) {
    const path = fileURLToPath(new URL('./BALANCE.md', import.meta.url));
    const B = '<!-- BEGIN MEASURED (written by node tests/balance.js --write) -->';
    const E = '<!-- END MEASURED -->';
    let doc = existsSync(path) ? readFileSync(path, 'utf8') : `# Foxfire balance\n\n${B}\n${E}\n`;
    if (!doc.includes(B)) doc += `\n${B}\n${E}\n`;
    doc = doc.slice(0, doc.indexOf(B) + B.length) + '\n\n' + md.text + '\n' + doc.slice(doc.indexOf(E));
    writeFileSync(path, doc);
    console.log('\nwrote ' + path);
  }
  process.exit(md.fails ? 1 : 0);
}

// ---------------- report ----------------
const f1 = (x) => (x === null || x === undefined || Number.isNaN(x) ? '-' : x.toFixed(1));
const f0 = (x) => (x === null || x === undefined || Number.isNaN(x) ? '-' : x.toFixed(0));
const ci = (p, n) => (n ? 1.96 * Math.sqrt((p / 100) * (1 - p / 100) / n) * 100 : 0);
function table(head, rows) {
  return ['| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join('\n');
}

function report(by, N, total, secs) {
  const L = [];
  const targets = [];
  const T = (name, ok, detail) => targets.push([name, ok, detail]);
  const A = {};
  for (const k of Object.keys(by)) A[k] = aggregate(by[k]);
  const H = A.heuristic;

  L.push(`Measured on ${total.toLocaleString('en-US')} complete runs (${N.toLocaleString('en-US')} per main bot, seeds bal0..bal${N - 1}, the same seeds for every bot), no legacy ghosts except in the ghost-pact rows of section 6. ${secs.toFixed(0)} s on ${Math.min(8, cpus().length)} worker threads.`);
  L.push('');
  L.push('### 1. Win rate per bot');
  L.push('');
  L.push('Win = the wanderer reaches dawn. Score is the mean over all runs (lost runs score discoveries and pacts only). "Lights" is the share of steps taken at Dim / Steady / Bright.');
  L.push('');
  const botRows = [...BOTS, ...REF.map((b) => 'ref:' + b)].filter((k) => A[k]).map((k) => {
    const a = A[k];
    return [k.replace('ref:', '') + (k.startsWith('ref:') ? ' (old bot)' : ''), a.n, `${f1(a.win)}% ±${f1(ci(a.win, a.n))}`, f0(a.score), f0(a.scoreWin), f1(a.oilEnd), a.lights.map(f0).join(' / '),
      f1(a.standoffs), f1(a.banish), f1(a.slips), f1(a.ambush), f1(a.mercy) + '%', f0(a.actions)];
  });
  L.push(table(['Bot', 'Runs', 'Win', 'Score', 'Score (wins)', 'Oil at dawn', 'Lights D/S/B %', 'Standoffs', 'Banished', 'Slipped', 'Ambushed', 'Mercy used', 'Decisions'], botRows));
  L.push('');
  L.push('Where runs end (share of all runs):');
  L.push('');
  const zones = ['R1', 'R2', 'R3', 'R4', 'R5', 'Threshold'];
  L.push(table(['Bot', ...zones.map((z) => 'died ' + z), 'dawn', 'Long Dark banished / outlasted / Mercy-carried'], [...BOTS, 'ref:expert'].filter((k) => A[k]).map((k) => {
    const a = A[k];
    const d = a.dark;
    return [k.replace('ref:', ''), ...zones.map((z) => f1((100 * (a.deaths[z] || 0)) / a.n) + '%'), f1(a.win) + '%', `${f1((100 * (d.banish || 0)) / a.n)}% / ${f1((100 * (d.outlast || 0)) / a.n)}% / ${f1((100 * (d.mercy || 0)) / a.n)}%`];
  })));
  L.push('');

  // ---- 2. oil curve
  L.push('### 2. Oil curve by region');
  L.push('');
  L.push('Mean oil on arriving at each waystone (W1-W4) and at the Threshold (after pact demands, before resting), the share of runs that got there, and mean oil when leaving each waystone.');
  L.push('');
  L.push(table(['Bot', 'arrive W1', 'W2', 'W3', 'W4', 'Threshold', 'reached W1 / W2 / W3 / W4 / Thr', 'leave W1 / W2 / W3 / W4'], BOTS.map((k) => {
    const a = A[k];
    return [k, ...a.arrive.map((x) => f1(x.oil)), a.reach.map(f0).join(' / ') + ' %', a.leave.map(f1).join(' / ')];
  })));
  L.push('');

  // ---- 3. pacts
  L.push('### 3. Pacts');
  L.push('');
  L.push('**Forced single pact.** The heuristic bot takes exactly this pact at the Dusk Gate and refuses every other offer, on the same seeds. "Walk alone" takes the +6 oil instead. Every pact also adds 15 to the score while held.');
  L.push('');
  const alone = A['single:alone'];
  const singles = SPIRIT_IDS.map((p) => [p, A['single:' + p]]);
  const sw = singles.map(([, a]) => a.win).sort((x, y) => x - y);
  const med = sw[Math.floor(sw.length / 2)];
  L.push(table(['Pact', 'Runs', 'Win', 'vs walk alone', 'Score', 'Oil at Threshold'], [
    ['walk alone', alone.n, f1(alone.win) + '%', '-', f0(alone.score), f1(alone.arrive[4].oil)],
    ...singles.map(([p, a]) => [p, a.n, `${f1(a.win)}% ±${f1(ci(a.win, a.n))}`, (a.win - alone.win >= 0 ? '+' : '') + f1(a.win - alone.win), f0(a.score), f1(a.arrive[4].oil)]),
  ]));
  L.push('');
  const trio = by.trio;
  const tw = aggregate(trio).win;
  L.push(`**Random trios.** The heuristic bot is given three random pacts (forced, in order) on ${trio.length.toLocaleString('en-US')} runs; overall win ${f1(tw)}%. For each pact, the win rate of the trios that contain it against those that do not.`);
  L.push('');
  const incl = SPIRIT_IDS.map((p) => {
    const yes = trio.filter((r) => r.build.includes(p));
    const no = trio.filter((r) => !r.build.includes(p));
    const wy = aggregate(yes).win, wn = aggregate(no).win;
    return { p, n: yes.length, wy, wn, d: wy - wn, score: aggregate(yes).score };
  });
  L.push(table(['Pact', 'Trios with it', 'Win with', 'Win without', 'Difference', 'Score with'], incl.map((x) => [x.p, x.n, f1(x.wy) + '%', f1(x.wn) + '%', (x.d >= 0 ? '+' : '') + f1(x.d), f0(x.score)])));
  L.push('');
  L.push('**Natural picks.** How often the heuristic bot (free to choose) was offered and took each pact, and its win rate in the runs where it held the pact at the end.');
  L.push('');
  L.push(table(['Pact', 'Offered', 'Taken', 'Pick rate', 'Runs holding it', 'Win when held'], SPIRIT_IDS.map((p) => [p, H.offered[p] || 0, H.taken[p] || 0, f0((100 * (H.taken[p] || 0)) / (H.offered[p] || 1)) + '%', H.heldN[p] || 0, f0((100 * (H.heldWin[p] || 0)) / (H.heldN[p] || 1)) + '%'])));
  L.push('');

  // ---- 4. encounters
  L.push('### 4. Encounters');
  L.push('');
  L.push('Mean nodes of each type entered per run (the waystone count includes runs that ended early).');
  L.push('');
  const types = ['tale', 'shade', 'well', 'shrine', 'spirit', 'waystone', 'threshold'];
  L.push(table(['Bot', ...types], BOTS.map((k) => [k, ...types.map((t) => f1(A[k].enc[t] || 0))])));
  L.push('');
  const allMain = BOTS.flatMap((k) => by[k]);
  const AM = aggregate(allMain);
  const shadeIds = Object.keys(AM.shades).sort((a, b) => AM.shades[b] - AM.shades[a]);
  L.push(`Shades met (all six main bots, ${allMain.length.toLocaleString('en-US')} runs; standoffs per run): ` + shadeIds.map((s) => `${s} ${(AM.shades[s] / allMain.length).toFixed(2)}`).join(', ') + '.');
  L.push('');
  const taleIds = Object.keys(AM.tales);
  const tv = taleIds.map((t) => AM.tales[t] / allMain.length).sort((a, b) => a - b);
  const rare = taleIds.sort((a, b) => AM.tales[a] - AM.tales[b]).slice(0, 3).map((t) => `${t} ${(AM.tales[t] / allMain.length).toFixed(2)}`);
  const common = taleIds.sort((a, b) => AM.tales[b] - AM.tales[a]).slice(0, 3).map((t) => `${t} ${(AM.tales[t] / allMain.length).toFixed(2)}`);
  L.push(`Tales: ${taleIds.length} of 36 were seen. Times seen per run ranges from ${tv[0].toFixed(2)} to ${tv[tv.length - 1].toFixed(2)} (rarest: ${rare.join(', ')}; most common: ${common.join(', ')}). Choices taken by the heuristic bot: ${Object.entries(H.taleKind).map(([k, v]) => `${k} ${f0((100 * v) / Object.values(H.taleKind).reduce((a, b) => a + b, 0))}%`).join(', ')}.`);
  L.push('');
  L.push(`Boons bought by the heuristic bot (per 100 runs): ${Object.entries(H.boons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f0((100 * v) / H.n)}`).join(', ') || 'none'}.`);
  L.push('');

  // ---- 5. death spiral
  L.push('### 5. Falling behind and death spirals');
  L.push('');
  L.push('"Fell below 30%": oil dropped under 30% of capacity at any moment after the Dusk Gate (standoff dips included). "Spiral" is the share of those runs that were then lost; "recovered" the share that still reached dawn. "Behind at a waystone": arrived at waystone 1, 2 or 3 with under 30% of capacity.');
  L.push('');
  L.push(table(['Bot', 'Fell below 30%', 'Spiral (lost)', 'Recovered (won)', 'Behind at a waystone', 'Recovered (won)'], BOTS.map((k) => {
    const a = A[k];
    return [k, f1(a.below30) + '%', f1(100 - a.below30Won) + '%', f1(a.below30Won) + '%', `${f1(a.behind)}% (${a.behindN})`, f1(a.behindWon) + '%'];
  })));
  L.push('');
  const stuck = Object.values(A).reduce((s, a) => s + a.stuck, 0);
  L.push(`Runs that got stuck (no legal action, or 3,000 actions without an ending): ${stuck} of ${total.toLocaleString('en-US')}. Structural completability of the maps is checked separately by \`node tests/completable.test.js\`.`);
  L.push('');

  // ---- 6. tiers, first night, ghosts, pairs, medals
  L.push('### 6. Difficulty tiers, the first night, ghost pacts, pact pairs and medals');
  L.push('');
  L.push('**Tiers.** Each dawn unlocks the next night; a tier raises the Long Dark and may take the Mercy or starting oil away (src/rules/constants.js `tiers`). Same seeds as section 1.');
  L.push('');
  const tierRows = [['First Night (tier 0)', A.heuristic, A['ref:casual']]];
  for (let t = 1; t < C.tiers.length; t++) tierRows.push([`${C.tiers[t].name} (tier ${t}: Dread +${C.tiers[t].dread}${C.tiers[t].mercy ? '' : ', no Mercy'}${C.tiers[t].startOil !== C.tiers[0].startOil ? ', start ' + C.tiers[t].startOil : ''})`, A['tier' + t + ':heuristic'], A['tier' + t + ':casual']]);
  L.push(table(['Night', 'Heuristic win', 'Heuristic score', 'Casual win', 'Died at the Threshold (heuristic)'], tierRows.map(([n, h, c]) => [n, h ? `${f1(h.win)}% ±${f1(ci(h.win, h.n))} (${h.n})` : '-', h ? f0(h.score) : '-', c ? `${f1(c.win)}% (${c.n})` : '-', h ? f1((100 * (h.deaths.Threshold || 0)) / h.n) + '%' : '-'])));
  L.push('');
  L.push('**The first night.** Region 1 is shaped (foxfire on every second-row node, a shown Gloamling on every third-row node) and the gate offers Owl, Toad and Hare with no Walk alone.');
  L.push('');
  L.push(table(['Bot', 'Runs', 'Win', 'Standoffs in run', 'Score'], ['first:heuristic', 'first:casual', 'first:novice'].map((k) => [k.replace('first:', ''), A[k].n, `${f1(A[k].win)}% ±${f1(ci(A[k].win, A[k].n))}`, f1(A[k].standoffs), f0(A[k].score)])));
  L.push('');
  L.push('**Ghost pacts.** A lost wanderer of each fate is placed in the legacy list; at the first waystone the ghost appears in 70% of runs (as in play) and the heuristic bot always takes up the pact. "Held" are the runs where it did; "same seeds, no ghost" is the heuristic row of section 1 on those seeds.');
  L.push('');
  const hBySeed = Object.fromEntries(by.heuristic.map((r) => [r.seed, r]));
  L.push(table(['Ghost pact', 'Runs', 'Held', 'Win when held', 'Same seeds, no ghost', 'Difference'], GHOSTS.map((g) => {
    const rs = by['ghost:' + g.id]; const held = rs.filter((r) => r.ghost === g.id);
    const w = aggregate(held).win; const base = aggregate(held.map((r) => hBySeed[r.seed]).filter(Boolean)).win;
    return [g.name, rs.length, held.length, `${f1(w)}% ±${f1(ci(w, held.length))}`, f1(base) + '%', (w - base >= 0 ? '+' : '') + f1(w - base)];
  })));
  L.push('');
  // pact pairs from the random trios
  const pairs = {};
  for (const r of trio) { const b = r.build.slice().sort(); for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const k = b[i] + '+' + b[j]; (pairs[k] = pairs[k] || []).push(r.won); } }
  const pr = Object.entries(pairs).filter(([, v]) => v.length >= 15).map(([k, v]) => [k, v.length, (100 * v.filter(Boolean).length) / v.length]).sort((a, b) => a[2] - b[2]);
  L.push(`**Pact pairs.** From the random trios: ${pr.length} of the 78 pairs appear in at least 15 trios. Lowest five and highest five by win rate (small samples: ±${f1(ci(90, 25))} points at 25 runs):`);
  L.push('');
  L.push(table(['Pair', 'Trios', 'Win'], [...pr.slice(0, 5), ['...', '', ''], ...pr.slice(-5)].map(([k, n, w]) => [k, n, typeof w === 'number' ? f1(w) + '%' : w])));
  L.push('');
  const hw = by.heuristic.filter((r) => r.won).map((r) => r.score);
  const share = (t) => f1((100 * hw.filter((x) => x >= t).length) / Math.max(1, by.heuristic.length));
  L.push(`**Medals** (score targets ${C.medals.join(' / ')}): share of all heuristic runs that earn bronze ${share(C.medals[0])}%, silver ${share(C.medals[1])}%, gold ${share(C.medals[2])}%. For the casual bot: ${['ref:casual'].map((k) => { const ws = by[k].filter((r) => r.won).map((r) => r.score); return C.medals.map((t) => f1((100 * ws.filter((x) => x >= t).length) / by[k].length) + '%').join(' / '); })}.`);
  L.push('');

  // ---- targets
  const fixed = ['always-dim', 'always-steady', 'always-bright'].map((k) => A[k]);
  const fw = fixed.map((a) => a.win), fs = fixed.map((a) => a.score);
  // Difficulty targets (review pass). The heuristic reads the Threshold forecast and plays the finale
  // exactly, so it stands for a careful, experienced player; casual and novice stand for newcomers.
  T('careful player (heuristic) wins 80-97%', H.win >= 80 && H.win <= 97, f1(H.win) + '%');
  const RC = A['ref:casual'], RN = A['ref:novice'];
  if (RC) T('casual newcomer (old casual bot) wins 35-70%', RC.win >= 35 && RC.win <= 70, f1(RC.win) + '%');
  if (RN) T('careless newcomer (old novice bot) wins 5-20%', RN.win >= 5 && RN.win <= 20, f1(RN.win) + '%');
  T('the Threshold is not a wall: under 10% of heuristic runs die there', (H.deaths.Threshold || 0) / H.n < 0.1, f1((100 * (H.deaths.Threshold || 0)) / H.n) + '%');
  T('no fixed light dominates: each fixed-light bot below the adaptive heuristic in win rate and score', fixed.every((a) => a.win < H.win && a.score < H.score), fixed.map((a) => `${f1(a.win)}%/${f0(a.score)}`).join(', '));
  T('fixed-light bots within 30 points of each other in win rate', Math.max(...fw) - Math.min(...fw) <= 30, fw.map(f1).join(' / '));
  T('fixed-light bots within 25% of each other in mean score', Math.max(...fs) <= 1.25 * Math.min(...fs), fs.map(f0).join(' / '));
  const dom = BOTS.filter((k) => k !== 'heuristic' && A[k].win > H.win && A[k].score > H.score);
  T('no bot beats the heuristic on both win rate and score', dom.length === 0, dom.join(', ') || 'none');
  const sp = singles.map(([, a]) => a.win);
  T('no pact strictly best: every single-pact win rate within 12 points of the median (the full range is in the Measured column)', sp.every((w) => Math.abs(w - med) <= 12), `median ${f1(med)}, range ${f1(Math.min(...sp))}-${f1(Math.max(...sp))} (${f1(Math.max(...sp) - Math.min(...sp))} points)`);
  const T1 = A['tier1:heuristic'], T3 = A['tier' + (C.tiers.length - 1) + ':heuristic'];
  T('tiers are harder in order: each tier\'s heuristic win rate below the one before', [H, ...[1, 2, 3].map((t) => A['tier' + t + ':heuristic'])].every((a, i, arr) => i === 0 || a.win < arr[i - 1].win), [H, ...[1, 2, 3].map((t) => A['tier' + t + ':heuristic'])].map((a) => f1(a.win)).join(' > '));
  T('the top tier is a real challenge: heuristic wins 35-75% there', T3.win >= 35 && T3.win <= 75, f1(T3.win) + '%');
  T('first night: every casual first night meets a standoff', by['first:casual'].every((r) => r.standoffs > 0 || r.deathRegion === 0), f1(A['first:casual'].standoffs) + ' standoffs per run');
  const useless = singles.filter(([, a]) => a.win < alone.win - 8 && a.score <= alone.score).map(([p]) => p);
  T('no pact useless: none is both 8+ points below walking alone and no better in score', useless.length === 0, useless.join(', ') || 'none');
  T('random trios: no pact moves the trio win rate by more than 10 points', incl.every((x) => Math.abs(x.d) <= 10), incl.map((x) => `${x.p} ${x.d >= 0 ? '+' : ''}${f1(x.d)}`).join(', '));
  T('falling behind is recoverable: >= 25% of heuristic runs that fell below 30% still reach dawn', H.below30Won >= 25, f1(H.below30Won) + '%');
  T('behind at a waystone in regions 1-3: >= 20% of those heuristic runs still reach dawn', H.behindN < 20 || H.behindWon >= 20, `${f1(H.behindWon)}% of ${H.behindN}`);
  T('deaths happen late: under 10% of heuristic runs die in regions 1-3', ['R1', 'R2', 'R3'].reduce((s, z) => s + (H.deaths[z] || 0), 0) / H.n < 0.1, f1((100 * ['R1', 'R2', 'R3'].reduce((s, z) => s + (H.deaths[z] || 0), 0)) / H.n) + '%');
  T('no run gets stuck', stuck === 0, String(stuck));
  L.push('### 7. Targets');
  L.push('');
  let fails = 0;
  L.push(table(['Target', 'Result', 'Measured'], targets.map(([n, ok, d]) => { if (!ok) fails++; return [n, ok ? 'PASS' : '**FAIL**', d]; })));
  return { text: L.join('\n'), fails };
}
