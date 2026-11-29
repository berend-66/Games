// Fuzz: map invariants on 20,000 seeds with mixed prefixes, and 5,000 runs of a uniformly random
// policy through the real engine with state invariants checked after every action.
//   node tests/fuzz.test.js [maps] [runs]
import { newRun, legalActions, applyAction } from '../src/rules/engine.js';
import { generateMap, leastShadePath } from '../src/rules/mapgen.js';
import { generator, xmur3 } from '../src/rules/rng.js';
import { C } from '../src/rules/constants.js';
import { check, done } from './lib.js';

const MAPS = +process.argv[2] || 20000, RUNS = +process.argv[3] || 5000;
const PREFIX = ['m', 'fz', 'foxfire-2026-', 'q', 'Z', ''];
const bad = {}, first = {};
const note = (k, d) => { bad[k] = (bad[k] || 0) + 1; if (!first[k]) first[k] = d; };

for (let i = 0; i < MAPS; i++) {
  const seed = PREFIX[i % PREFIX.length] + i;
  let M;
  try { M = generateMap(seed); } catch (e) { note('map throws', seed + ': ' + e.message); continue; }
  const tales = [];
  M.regions.forEach((R, g) => {
    const ns = R.rows.flat().map((id) => M.nodes[id]);
    const c = (t) => ns.filter((n) => n.type === t).length;
    for (const t of ['well', 'shrine', 'spirit', 'tale']) if (!c(t)) note('region without a ' + t, seed + ' g' + g);
    if (c('shade') < C.minShades[g]) note('below minShades', seed + ' g' + g);
    const gr = ns.filter((n) => n.great).length;
    if ((g >= 2 && gr !== 1) || (g < 2 && gr)) note('Great count', seed + ' g' + g);
    if (ns.some((n) => n.great && n.type !== 'shade')) note('Great on a non-shade', seed);
    const rows = R.rows.map((row) => row.map((id) => M.nodes[id]));
    if (leastShadePath(rows, M.nodes).shades > C.maxForcedShades[g]) note('too many forced shades', seed + ' g' + g);
    if (g === C.regions - 1 && !ns.some((n) => n.type === 'well' && n.row >= 2)) note('no well in rows 3-5 of the last region', seed);
    for (const row of rows) if (row.filter((n) => n.type === 'well').length > 1) note('two wells in a row', seed);
    if (g < 3) for (const row of rows) if (row.every((n) => n.type === 'shade')) note('all-shade row', seed);
    if (g === 0 && rows[0].some((n) => n.type === 'shade')) note('shade on the first row', seed);
    for (const n of ns) {
      if (n.type === 'tale' && !n.taleId) note('tale without a story', seed);
      if (n.type === 'shade' && !n.shadeId) note('shade without a type', seed);
      if (n.type === 'shrine' && (!n.boons || n.boons.length !== 3)) note('shrine wares', seed);
      if (n.type === 'spirit' && !n.spiritId) note('spirit without an id', seed);
      if (n.taleId) tales.push(n.taleId);
    }
  });
  if (new Set(tales).size !== tales.length) note('tale used twice', seed);
}
const mapKeys = Object.keys(bad);
check(`fuzz: ${MAPS.toLocaleString('en-US')} maps (mixed seed prefixes) keep every map invariant`, mapKeys.length === 0, JSON.stringify(first));

const legacy = ['threshold', 'slip', 'tale', 'dimStandoff', 'brightStandoff', 'other'].map((f, i) => ({ id: 'L' + i, name: 'Ghost ' + i, fate: f, region: i % 5, shadeId: i === 5 ? 'gloamling' : null }));
const rb = {}, rf = {};
const rnote = (k, d) => { rb[k] = (rb[k] || 0) + 1; if (!rf[k]) rf[k] = d; };
let ended = 0;
for (let i = 0; i < RUNS; i++) {
  const seed = PREFIX[i % PREFIX.length] + 'r' + i;
  const r = generator(xmur3('pol' + i));
  let S = newRun(seed, { legacy: i % 2 ? legacy : [], firstRun: i % 7 === 0 });
  for (let k = 0; k < 3000 && S.phase !== 'won' && S.phase !== 'lost'; k++) {
    const L = legalActions(S);
    if (!L.length) { rnote('no legal action', seed + ' ' + S.phase); break; }
    const a = { ...L[r.int(L.length)] }; delete a.preview;
    let res;
    try { res = applyAction(S, a); } catch (e) { rnote('throws', seed + ' ' + S.phase + ' ' + e.message); break; }
    const T = res.state;
    if (!Number.isInteger(T.oil) || T.oil < 0 || T.oil > T.cap) rnote('oil out of range', `${seed} ${T.oil}/${T.cap} after ${JSON.stringify(a)}`);
    if (T.oil <= 0 && T.phase !== 'lost') rnote('alive at 0 oil', seed);
    if (T.pacts.length > C.maxPacts || new Set(T.pacts).size !== T.pacts.length) rnote('pact list', seed);
    if (new Set(T.boons).size !== T.boons.length) rnote('duplicate boon', seed);
    if (T.steps > C.stepsPerRun) rnote('too many steps', seed);
    if (T.phase === 'standoff' && !T.standoff) rnote('standoff without state', seed);
    S = T;
  }
  if (S.phase === 'won' || S.phase === 'lost') ended++; else rnote('did not end', seed);
  if (S.phase === 'won' && S.steps !== C.stepsPerRun) rnote('won before step 30', seed);
}
check(`fuzz: ${RUNS.toLocaleString('en-US')} random-policy runs keep every state invariant and end`, Object.keys(rb).length === 0 && ended === RUNS, JSON.stringify(rf));
done();
