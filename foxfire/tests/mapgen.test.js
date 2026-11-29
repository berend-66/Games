import { generateMap } from '../src/rules/mapgen.js';
import { check, done } from './lib.js';

const N = 2000;
let bad = { shape: 0, deg: 0, need: 0, r1shade: 0, allShade: 0, great: 0, taleDup: 0, fox: 0 };
let firstBad = {};
const note = (k, seed, msg) => { bad[k]++; if (!firstBad[k]) firstBad[k] = seed + ': ' + msg; };
for (let i = 0; i < N; i++) {
  const seed = 'mg' + i;
  const M = generateMap(seed);
  const tales = [];
  if (M.regions.length !== 5) note('shape', seed, 'regions');
  M.regions.forEach((R, g) => {
    if (R.rows.length !== 5) note('shape', seed, 'rows');
    const ids = R.rows.flat();
    for (const row of R.rows) if (row.length < 2 || row.length > 3) note('shape', seed, 'row size ' + row.length);
    // degrees
    R.rows.forEach((row, k) => row.forEach((id) => {
      const n = M.nodes[id];
      if (n.out.length < 1) note('deg', seed, id + ' out');
      if (k > 0 && !R.rows[k - 1].some((p) => M.nodes[p].out.includes(id))) note('deg', seed, id + ' in');
      if (k === 4 && (n.out.length !== 1 || n.out[0] !== R.waystone)) note('deg', seed, 'row4 not to waystone');
      for (const t of n.foxOut) if (!M.nodes[t] || M.nodes[t].row !== k + 1) note('fox', seed, 'bad foxOut');
    }));
    for (const need of ['well', 'shrine', 'spirit']) if (!ids.some((id) => M.nodes[id].type === need)) note('need', seed, `region ${g} lacks ${need}`);
    if (g === 0 && R.rows[0].some((id) => M.nodes[id].type === 'shade')) note('r1shade', seed, 'shade in r1 row1');
    if (g < 3) for (const row of R.rows) if (row.every((id) => M.nodes[id].type === 'shade')) note('allShade', seed, 'all-shade row region ' + g);
    const greats = ids.filter((id) => M.nodes[id].great).length;
    if ((g >= 2 && greats !== 1) || (g < 2 && greats !== 0)) note('great', seed, `region ${g} greats ${greats}`);
    for (const id of ids) if (M.nodes[id].taleId) tales.push(M.nodes[id].taleId);
  });
  if (new Set(tales).size !== tales.length) note('taleDup', seed, 'duplicate tale');
}
check(`mapgen: ${N} seeds have 5 regions x 5 rows of 2-3 nodes`, bad.shape === 0, firstBad.shape);
check('mapgen: every node has in- and out-degree >= 1, row 5 goes to the waystone', bad.deg === 0, firstBad.deg);
check('mapgen: every region has a well, a shrine and a spirit', bad.need === 0, firstBad.need);
check('mapgen: no shade in region 1 row 1', bad.r1shade === 0, firstBad.r1shade);
check('mapgen: no all-shade row in regions 1-3', bad.allShade === 0, firstBad.allShade);
check('mapgen: exactly one Great shade in each of regions 3-5 (none earlier)', bad.great === 0, firstBad.great);
check('mapgen: no tale used twice in a run', bad.taleDup === 0, firstBad.taleDup);
check('mapgen: fox-paths point one row ahead', bad.fox === 0, firstBad.fox);
check('mapgen: same seed gives a deep-equal map', JSON.stringify(generateMap('same')) === JSON.stringify(generateMap('same')));
check('mapgen: different seeds give different maps', JSON.stringify(generateMap('a1')) !== JSON.stringify(generateMap('a2')));
done();
