// node tests/sim-towers.js [seedCount=60]
// Batch statistics over many generated towers.
import { generateTower } from '../src/core/generator.js';
import { isMoving } from '../src/core/blocks.js';

const N = Number(process.argv[2] || 60);
const times = [], pars = [], windows = [], heights = [], kinds = {};
let retries = 0, fallbacks = 0, clearance = 0, overlap = 0;
for (let seed = 1; seed <= N; seed++) {
  const t0 = Date.now();
  const t = generateTower(seed);
  const ms = Date.now() - t0;
  times.push(ms); pars.push(t.parTicks / 120); heights.push(t.blocks[t.summitId].y - t.blocks[0].y);
  retries += t.stats.retries; fallbacks += t.stats.fallbacks; clearance += t.stats.clearance; overlap += t.stats.overlap;
  for (let i = 1; i < t.route.length; i++) {
    const b = t.blocks[t.route[i]], a = t.blocks[t.route[i - 1]];
    kinds[b.kind] = (kinds[b.kind] || 0) + 1;
    if (isMoving(a) || isMoving(b)) windows.push(b.sol.w);
  }
  console.log(`seed ${seed}: ${ms} ms, retries ${t.stats.retries}, par ${(t.parTicks / 120).toFixed(1)} s, summit +${heights.at(-1).toFixed(1)} m`);
}
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
console.log('\n--- summary ---');
console.log(`generation ms: min ${Math.min(...times)}, median ${med(times)}, max ${Math.max(...times)}`);
console.log(`par s: min ${Math.min(...pars).toFixed(1)}, median ${med(pars).toFixed(1)}, max ${Math.max(...pars).toFixed(1)}`);
console.log(`summit height m: min ${Math.min(...heights).toFixed(1)}, median ${med(heights).toFixed(1)}, max ${Math.max(...heights).toFixed(1)}`);
console.log(`moving jumps: ${windows.length}, window min ${Math.min(...windows)} ms, median ${med(windows)} ms, max ${Math.max(...windows)} ms`);
console.log(`kinds per tower: ${Object.entries(kinds).map(([k, v]) => `${k} ${(v / N).toFixed(1)}`).join(', ')}`);
console.log(`retries ${retries}, still fallbacks ${fallbacks}, clearance rejects ${clearance}, touch rejects ${overlap}`);
