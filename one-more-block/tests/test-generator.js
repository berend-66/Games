// node tests/test-generator.js [seedCount=200]
// Generates many towers and checks the generator's promises. Takes a few minutes for 200 seeds.
import { check, done } from './_t.js';
import { CFG } from '../src/config.js';
import { generateTower, towerToJSON, towerFromJSON } from '../src/core/generator.js';
import { clearanceOk, everOverlap, isMoving } from '../src/core/blocks.js';
import { wMin } from '../src/core/solver.js';
import { proveTower } from '../src/core/runner.js';
import { FIRST_CLIMB } from '../src/core/daily.js';

const N = Number(process.argv[2] || 200);
let failures = 0, fallbackSlots = 0, slots = 0, windowOk = true, proofOk = true, parOk = true, heightOk = true, ruleC = true, overlap = true, restsOk = true;
let parMin = Infinity, parMax = 0, hMin = Infinity, hMax = 0, melodyRepeat = 0, melodyPairs = 0, melodyRise = true;
const msgs = [];
for (let seed = 1; seed <= N; seed++) {
  let t;
  try { t = generateTower(seed * 7919 + 13); } catch (e) { failures++; msgs.push(`seed ${seed}: ${e.message}`); continue; }
  fallbackSlots += t.stats.fallbacks; slots += t.route.length - 1;
  for (let i = 1; i < t.route.length; i++) {
    const b = t.blocks[t.route[i]], a = t.blocks[t.route[i - 1]];
    const need = isMoving(a) || isMoving(b) ? wMin(b.slot / 44) : 1;
    if (!(b.sol.w >= need)) { windowOk = false; msgs.push(`seed ${seed} block ${b.id}: window ${b.sol.w} < ${need}`); }
    if (everOverlap(a, b, CFG.world.overlapPad - 1e-6)) { overlap = false; msgs.push(`seed ${seed}: consecutive blocks ${a.id},${b.id} touch`); }
  }
  for (const r of t.rests) { const rb = t.blocks[r]; if (!(rb.sol && rb.sol.w >= 800 && rb.backSol && rb.backSol.w >= 800)) restsOk = false; }
  // Rule C between every pair except consecutive route blocks and a junction with its own rest.
  const consecutive = new Set();
  for (let i = 1; i < t.route.length; i++) consecutive.add(t.route[i - 1] + ',' + t.route[i]);
  for (const r of t.rests) consecutive.add(t.blocks[r].junctionOf + ',' + r);
  for (let i = 0; i < t.blocks.length; i++) for (let j = i + 1; j < t.blocks.length; j++) {
    if (consecutive.has(i + ',' + j)) continue;
    if (!clearanceOk(t.blocks[i], t.blocks[j])) { ruleC = false; msgs.push(`seed ${seed}: rule C ${i},${j}`); }
  }
  const proof = proveTower(t);
  if (!proof.ok) { proofOk = false; msgs.push(`seed ${seed}: proof failed at ${proof.failedAt}`); }
  const par = t.parTicks / 120; parMin = Math.min(parMin, par); parMax = Math.max(parMax, par);
  if (par < 40 || par > 90) parOk = false;          // v6: timing jumps make par longer (500 towers: 48.8 to 80.3 s)
  const h = t.blocks[t.summitId].y - t.blocks[t.startId].y; hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
  // A loose sanity bound with headroom on both sides: measured 31 to 55 m (60 seeds) and 31 to 52 m
  // (500 towers, verify-towers); a riser adds about 1.5 m on top of its rise.
  if (h < 25 || h > 65) heightOk = false;
  const deg = t.route.slice(1).map((id) => t.blocks[id].degree);
  for (let i = 1; i < deg.length; i++) { if (deg[i] === deg[i - 1]) melodyRepeat++; melodyPairs++; }
  for (let i = 1; i < CFG.tower.sections[0]; i++) if (!(deg[i] > deg[i - 1])) melodyRise = false;
  if (seed <= 3) {
    const again = generateTower(seed * 7919 + 13);
    check(`seed ${seed}: same seed twice gives a deep-equal tower`, towerToJSON(again) === towerToJSON(t));
    const back = towerFromJSON(towerToJSON(t));
    check(`seed ${seed}: cache round trip keeps the sweeps`, back.blocks.every((b, i) => !b.sol || (b.sol.good === null) === (t.blocks[i].sol.good === null)));
  }
  if (seed % 20 === 0) console.log(`... ${seed} towers`);
}
check(`${N} towers generate`, failures === 0, `${failures} failures`);
check('still fallback needed in at most 2 % of slots', fallbackSlots <= 0.02 * slots, `${fallbackSlots} of ${slots}`);
check('every jump window >= Wmin(d)', windowOk);
check('consecutive blocks never touch', overlap);
check('every rest hop is proven both ways', restsOk);
check('rule C holds for all block pairs', ruleC);
check('every tower is climbed end to end', proofOk);
check('par between 40 and 90 s', parOk, `${parMin.toFixed(1)} to ${parMax.toFixed(1)} s`);
check('summit 25 to 65 m above the start', heightOk, `measured ${hMin.toFixed(1)} to ${hMax.toFixed(1)} m`);
check('the melody never plays the same note twice in a row', melodyRepeat === 0, `${melodyRepeat} repeats in ${melodyPairs} pairs`);
check('section 1 of the melody rises note by note', melodyRise);
{ // the first climb: a fixed short tower (sections 1 and 2), deterministic and proven
  const a = generateTower(FIRST_CLIMB.seed, FIRST_CLIMB.id, { sections: FIRST_CLIMB.sections });
  const b = generateTower(FIRST_CLIMB.seed, FIRST_CLIMB.id, { sections: FIRST_CLIMB.sections });
  const minW = Math.min(...a.route.slice(1).map((id) => a.blocks[id].sol.w));
  check('first climb: 12 jumps, one rest, deterministic, proven', a.route.length === 13 && a.rests.length === 1 && towerToJSON(a) === towerToJSON(b) && proveTower(a).ok && a.parTicks > 0,
    `route ${a.route.length - 1} jumps, par ${(a.parTicks / 120).toFixed(1)} s, tightest window ${minW} ms, height ${(a.blocks[a.summitId].y - a.blocks[a.startId].y).toFixed(1)} m`);
  let threw = false; try { generateTower(1, 'x', { sections: [1] }); } catch (e) { threw = true; }
  check('a nonsense sections plan is refused', threw);
}
{ // layout repair: a failed layout is laid out again from a salted stream, deterministically
  const a = generateTower(5, 'seed-5', { failFirst: 1 }), b = generateTower(5, 'seed-5', { failFirst: 1 });
  check('a failed layout is repaired deterministically and still proven', a.layoutSalt === 1 && a.parTicks > 0 && towerToJSON(a) === towerToJSON(b), `salt ${a.layoutSalt}`);
}
if (msgs.length) console.log(msgs.slice(0, 20).join('\n'));
done();
