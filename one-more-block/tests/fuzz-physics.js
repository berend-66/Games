// node tests/fuzz-physics.js [episodes per tower=2000] [seeds=1,7,303]
// Random-input property test over the REAL game loop (sim.js stepRun) on generated towers. Seeded
// (mulberry32), so a failure replays exactly. Invariants checked on every tick:
//  1. airborne, the player never moves farther horizontally in one tick than sprint speed allows,
//     plus whatever a moving block nearby could have pushed (this caught the rising-sinker ejection);
//  2. a landing never snaps the feet up by more than the toe catch (plus the block's own rise);
//  3. a grounded player never overlaps another block's volume;
//  4. the same seed gives the same trace.
import { check, done } from './_t.js';
import { CFG } from '../src/config.js';
import { generateTower } from '../src/core/generator.js';
import { newRun, stepRun, placeOn } from '../src/core/sim.js';
import { pose, toLocal, isMoving } from '../src/core/blocks.js';
import { mulberry32 } from '../src/core/rng.js';

const EPISODES = Number(process.argv[2] || 2000);
const SEEDS = (process.argv[3] || '1,7,303').split(',').map(Number);
const C = CFG.player;
// One tick of sprint, plus up to one tick of penetration undone by the side push-out at a corner.
const STEP_MAX = 2 * C.sprintSpeed * C.dt + 1e-6;
const PA = {}, PB = {};

// Largest distance any point of block b moves between ticks t-1 and t (translation + rotor sweep).
function blockStep(b, t) {
  if (!isMoving(b)) return 0;
  const a = pose(b, t - 1, PA), c = pose(b, t, PB);
  let dyaw = c.yaw - a.yaw; dyaw -= Math.PI * Math.round(dyaw / Math.PI);
  return Math.hypot(c.x - a.x, c.z - a.z) + Math.abs(dyaw) * Math.hypot(b.hx, b.hz) + Math.abs(c.hx - a.hx) + Math.abs(c.hz - a.hz);
}

function episode(tower, R, trace) {
  const v = { teleport: [], snap: [], inside: [] };
  const run = newRun(tower, { practice: true });
  run.tick = Math.floor(R() * 600);
  const ri = 1 + Math.floor(R() * (tower.route.length - 2));
  const id = tower.route[ri];
  placeOn(run, id); run.checkpointId = id; run.player.prevJump = false;
  const nb = tower.blocks[tower.route[ri + 1]];
  let ang = Math.atan2(nb.z - run.player.z, nb.x - run.player.x) + (R() - 0.5) * 1.0;
  let jump = false, sprint = R() < 0.6, move = true;
  for (let n = 0; n < 240; n++) {
    if (R() < 0.03) ang += (R() - 0.5) * 2;
    if (R() < 0.05) jump = !jump;
    if (R() < 0.02) move = !move;
    const s = run.player, px = s.x, py = s.y, pz = s.z, pg = s.g, falls = run.falls;
    stepRun(run, { mx: move ? Math.cos(ang) : 0, mz: move ? Math.sin(ang) : 0, jump, sprint });
    if (run.falls !== falls || run.mode !== 'play') break;
    const s2 = run.player, t = run.tick;
    if (trace) trace.push(s2.x, s2.y, s2.z, s2.g);
    let push = 0;
    for (const i of run.nearIdxs) push = Math.max(push, blockStep(tower.blocks[i], t));
    const d = Math.hypot(s2.x - px, s2.z - pz);
    if (pg < 0 && s2.landed < 0 && d > STEP_MAX + push + 0.01) v.teleport.push({ t, d: +d.toFixed(3), vy: +s2.vy.toFixed(2), push: +push.toFixed(3) });
    if (s2.landed >= 0) {
      const b = tower.blocks[s2.landed];
      const rise = Math.max(0, pose(b, t, PB).y - pose(b, t - 1, PA).y);
      if (s2.y - py > C.toeCatch + rise + 0.01) v.snap.push({ t, dy: +(s2.y - py).toFixed(3), kind: b.kind });
    }
    if (s2.g >= 0) for (const i of run.nearIdxs) {
      if (i === s2.g) continue;
      const p = pose(tower.blocks[i], t, PB); const [lx, lz] = toLocal(p, s2.x, s2.z);
      if (Math.abs(lx) < p.hx + C.radius - 0.02 && Math.abs(lz) < p.hz + C.radius - 0.02 && s2.y < p.y - 0.02 && s2.y + C.height > p.y - p.depth + 0.02) {
        v.inside.push({ t, on: s2.g, inside: i, kind: tower.blocks[i].kind });
      }
    }
  }
  return v;
}

for (const seed of SEEDS) {
  const tower = generateTower(seed);
  const R = mulberry32(seed * 977 + 1);
  const all = { teleport: [], snap: [], inside: [] };
  const t0 = performance.now();
  for (let e = 0; e < EPISODES; e++) {
    const v = episode(tower, R);
    for (const k of Object.keys(all)) all[k].push(...v[k]);
  }
  const ms = Math.round(performance.now() - t0);
  check(`seed ${seed}: no airborne teleport beyond speed + block push`, all.teleport.length === 0, `${EPISODES} episodes in ${ms} ms; ${JSON.stringify(all.teleport.slice(0, 3))}`);
  check(`seed ${seed}: no landing snap beyond the toe catch`, all.snap.length === 0, JSON.stringify(all.snap.slice(0, 3)));
  check(`seed ${seed}: never grounded inside another block`, all.inside.length === 0, JSON.stringify(all.inside.slice(0, 3)));
  const ta = [], tb = [];
  episode(tower, mulberry32(42), ta); episode(tower, mulberry32(42), tb);
  check(`seed ${seed}: the same seed gives the same trace`, ta.length > 0 && ta.length === tb.length && ta.every((x, i) => x === tb[i]), `${ta.length / 4} ticks`);
}
done();
