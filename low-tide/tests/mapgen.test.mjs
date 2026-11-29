// node tests/mapgen.test.mjs [N=1000] — generator invariants over seeds 1..N (DESIGN 9.1, check 2).
import * as L from '../src/rules/index.js';

const N = +(process.argv[2] || 1000);
const g = L.makeGrid(6);
let fails = 0, retries = 0, maxRetry = 0;
const bad = (seed, msg) => { fails++; if (fails < 20) console.error('seed', seed, msg); };
const dry = [0, 0, 0, 0, 0];
for (let seed = 1; seed <= N; seed++) {
  let m;
  try { m = L.generateMap(seed); } catch (e) { bad(seed, 'threw ' + e.message); continue; }
  retries += m.attempt; maxRetry = Math.max(maxRetry, m.attempt);
  for (const i of g.cells) if (m.elev[i] !== m.elev[g.mirror(i)]) { bad(seed, 'not point symmetric at ' + i); break; }
  for (const i of g.cells) if (!(m.elev[i] >= 0 && m.elev[i] <= 5)) { bad(seed, 'elev out of range'); break; }
  const [c1, c2] = m.caps;
  if (c2 !== g.mirror(c1)) bad(seed, 'caps not mirrored');
  if (g.mirror(m.beacons[0]) !== m.beacons[1] || g.mirror(m.beacons[2]) !== m.beacons[3] || m.beacons[4] !== g.index(0, 0)) bad(seed, 'beacons not mirrored');
  for (let k = 0; k < 6; k += 2) if (g.mirror(m.beds[k]) !== m.beds[k + 1]) bad(seed, 'beds not mirrored');
  if (m.beds.length !== 6 || m.beds.some((b) => m.elev[b] !== 1)) bad(seed, 'beds must be 6 Flats');
  for (const f of [...m.caps, ...m.beacons]) if (m.elev[f] !== 5) bad(seed, 'feature not Crag');
  if (g.dist(c1, g.index(0, 0)) !== 5) bad(seed, 'capital not on ring 5');
  if (g.dist(c1, m.beacons[0]) !== 3) bad(seed, 'home beacon not 3 from capital');
  if (!L.validateMap(m)) bad(seed, 'acceptance conditions fail');
  if (!L.dryPath(m, 0, c1, c2) || L.dryPath(m, 2, c1, c2) || L.dryPath(m, 2, c1, g.index(0, 0))) bad(seed, 'connectivity');
  const m2 = L.generateMap(seed);
  if (JSON.stringify(m2) !== JSON.stringify(m)) bad(seed, 'not deterministic');
  for (let lv = 0; lv < 5; lv++) dry[lv] += L.dryCount(m, lv);
}
const mean = retries / N;
console.log(`mapgen: ${N} seeds, ${fails} failures, mean retries ${mean.toFixed(2)} (max ${maxRetry}), mean dry hexes Ebb..Spring ${dry.map((d) => (d / N).toFixed(1)).join(' / ')}`);
// tutorial map sanity
const t = L.tutorialMap(), tg = L.makeGrid(4);
const okT = t.elev[t.caps[0]] === 5 && t.elev[t.caps[1]] === 5 && t.elev[t.beacons[0]] === 5 && t.beds.every((b) => t.elev[b] === 1) && tg.cells.length === 61;
console.log('tutorial map', okT ? 'ok' : 'BAD');
if (fails || mean >= 3 || !okT) process.exit(1);
