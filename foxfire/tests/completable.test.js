// Structural completability: every generated map can be walked to the end, no game state is a dead end,
// and every run terminates. Usage: node tests/completable.test.js
import { generateMap, leastShadePath } from '../src/rules/mapgen.js';
import { newRun, legalActions, applyAction } from '../src/rules/engine.js';
import { C } from '../src/rules/constants.js';
import { TALES, TALE } from '../src/rules/tales.js';
import { SHADES, REGION_SHADES } from '../src/rules/shades.js';
import { BOON } from '../src/rules/boons.js';
import { SPIRIT, SPIRIT_IDS } from '../src/rules/spirits.js';
import { startStandoff } from '../src/rules/standoff.js';
import { generator, xmur3 } from '../src/rules/rng.js';
import { check, done } from './lib.js';

const N = 10000;
const bad = {};
const first = {};
const note = (k, msg) => { bad[k] = (bad[k] || 0) + 1; if (!first[k]) first[k] = msg; };
const forced = C.maxForcedShades.map(() => ({}));
for (let i = 0; i < N; i++) {
  const seed = 'cmp' + i;
  const M = generateMap(seed);
  M.regions.forEach((R, g) => {
    const rows = R.rows.map((row) => row.map((id) => M.nodes[id]));
    // forward reachability from row 0 (all of row 0 is entered from the gate / previous waystone)
    const fwd = new Set(R.rows[0]);
    for (let k = 0; k < rows.length; k++) for (const n of rows[k]) if (fwd.has(n.id)) n.out.forEach((o) => fwd.add(o));
    for (const n of rows.flat()) if (!fwd.has(n.id)) note('unreachable', `${seed} ${n.id}`);
    if (!fwd.has(R.waystone)) note('noexit', `${seed} region ${g}`);
    // backward: every node can reach the waystone
    const back = new Set([R.waystone]);
    for (let k = rows.length - 1; k >= 0; k--) for (const n of rows[k]) if (n.out.some((o) => back.has(o))) back.add(n.id);
    for (const n of rows.flat()) if (!back.has(n.id)) note('deadend', `${seed} ${n.id}`);
    for (const n of rows.flat()) {
      if (n.out.some((o) => !M.nodes[o])) note('dangling', `${seed} ${n.id}`);
      if (n.type === 'tale' && !TALE[n.taleId]) note('content', `${seed} ${n.id} tale ${n.taleId}`);
      if (n.type === 'shade' && !REGION_SHADES[g].includes(n.shadeId)) note('content', `${seed} ${n.id} shade ${n.shadeId}`);
      if (n.type === 'spirit' && !SPIRIT[n.spiritId]) note('content', `${seed} ${n.id} spirit`);
      if (n.type === 'shrine' && (n.boons.length !== 3 || new Set(n.boons).size !== 3 || n.boons.some((b) => !BOON[b]))) note('content', `${seed} ${n.id} boons`);
      if (n.great && n.type !== 'shade') note('content', `${seed} ${n.id} crown on a non-shade`);
    }
    const s = leastShadePath(rows, M.nodes).shades;
    forced[g][s] = (forced[g][s] || 0) + 1;
    if (s > C.maxForcedShades[g]) note('forced', `${seed} region ${g}: ${s} shades on every path`);
    const way = M.nodes[R.waystone];
    if (way.type !== (g === C.regions - 1 ? 'threshold' : 'waystone')) note('content', `${seed} region ${g} exit is ${way.type}`);
  });
}
check(`completable: ${N.toLocaleString('en-US')} maps, every node reachable from the region entrance`, !bad.unreachable, first.unreachable);
check('completable: every node has a path on to its waystone (no dead ends)', !bad.deadend && !bad.noexit && !bad.dangling, first.deadend || first.noexit || first.dangling);
check('completable: every node has valid content (tale, shade of its region, spirit, 3 distinct boons)', !bad.content, first.content);
check(`completable: some path through each region meets at most ${C.maxForcedShades.join('/')} shades`, !bad.forced, first.forced);
console.log('  least-shade path, per region (shades: maps):', forced.map((h, g) => `R${g + 1} ` + Object.entries(h).map(([k, v]) => `${k}:${v}`).join(' ')).join(' | '));

// ---- no dead-end states: there is always a legal action, even at 1 oil ----
const alone = (seed) => applyAction(newRun(seed), { type: 'pact', spirit: null }).state;
{
  let ok = true, why = '';
  for (let i = 0; i < 200 && ok; i++) {
    const S0 = alone('dead' + i);
    for (const id of Object.keys(S0.map.nodes)) {
      const n = S0.map.nodes[id];
      if (n.type === 'threshold') continue;
      const S = JSON.parse(JSON.stringify(S0));
      S.pos = id; S.region = n.region; S.row = n.row; S.phase = 'map'; S.encounter = null; S.oil = 1;
      const L = legalActions(S);
      if (!L.some((a) => a.type === 'step' && a.brightness === 0)) { ok = false; why = `${S.seed} at ${id}: no Dim step at 1 oil`; break; }
    }
  }
  check('at 1 oil a (free) Dim step is legal from every node of 200 maps', ok, why);
}
{
  let ok = true, why = '';
  const pactSets = [[], ...SPIRIT_IDS.map((p) => [p]), ['moth', 'boar', 'toad']];
  for (const shadeId of [...Object.keys(SHADES)]) for (const great of shadeId === 'longdark' ? [false] : [false, true]) for (const pacts of pactSets) for (const b of [0, 1, 2]) {
    const S = alone('so-' + shadeId); S.pacts = pacts.slice(); S.brightness = b; S.oil = 1; S.mercy = 0;
    startStandoff(S, shadeId, { great, boss: shadeId === 'longdark' }, []);
    let T = S, k = 0;
    while (T.phase === 'standoff' && k++ < 40) {
      const L = legalActions(T);
      if (!L.some((a) => a.act === 'hold')) { ok = false; why = `${shadeId} ${pacts} b${b}: no Hold`; break; }
      T = applyAction(T, { type: 'standoff', act: 'hold' }).state;
    }
    if (T.phase === 'standoff') { ok = false; why = `${shadeId} ${pacts} b${b}: standoff did not end`; }
  }
  check('every standoff (each shade, Great or not, the Long Dark; every single pact; each light) always offers Hold and ends', ok, why);
}
{
  let ok = true, why = '';
  for (const t of TALES) for (const b of [0, 1, 2]) for (const p of [[], ['otter']]) {
    const S = alone('tale-' + t.id); S.phase = 'tale'; S.encounter = { kind: 'tale', taleId: t.id }; S.brightness = b; S.oil = 1; S.pacts = p;
    if (!legalActions(S).length) { ok = false; why = `${t.id} at b${b}`; }
  }
  check('every tale has a legal choice at 1 oil in every light', ok, why);
  const S = alone('other'); S.oil = 1;
  const phases = [
    ['well', { kind: 'well' }], ['shrine', { kind: 'shrine', boons: ['wick', 'salt', 'seed'] }], ['spirit', { kind: 'spirit', spiritId: 'owl' }],
    ['waystone', { kind: 'waystone', offers: ['fox', 'owl'] }], ['ghost', { kind: 'ghost', record: { id: 'x', name: 'X', region: 0, fate: 'other' }, ghostId: 'grudge' }],
  ];
  let ok2 = true;
  for (const [phase, enc] of phases) { const T = { ...S, phase, encounter: enc }; if (!legalActions(T).length) { ok2 = false; why = phase; } }
  check('wells, shrines, spirits, waystones and ghosts always offer a legal choice at 1 oil', ok2, why);
}

// ---- every run terminates: a uniformly random legal policy on 2,000 seeds ----
{
  let ended = 0, empty = 0, maxActs = 0;
  for (let i = 0; i < 2000; i++) {
    let S = newRun('rnd' + i, { legacy: [] });
    const r = generator(xmur3('rndpol' + i));
    let k = 0;
    for (; k < 3000 && S.phase !== 'won' && S.phase !== 'lost'; k++) {
      const L = legalActions(S);
      if (!L.length) { empty++; break; }
      const a = { ...r.pick(L) }; delete a.preview;
      S = applyAction(S, a).state;
    }
    maxActs = Math.max(maxActs, k);
    if (S.phase === 'won' || S.phase === 'lost') ended++;
  }
  check(`a random legal policy on 2,000 seeds always reaches dawn or the dark (longest run ${maxActs} actions)`, ended === 2000 && empty === 0, `${ended} ended, ${empty} with no legal action`);
}
done();
