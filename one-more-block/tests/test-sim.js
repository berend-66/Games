// node tests/test-sim.js
import { check, done } from './_t.js';
import { generateTower, towerToJSON, towerFromJSON } from '../src/core/generator.js';
import { newRun, stepRun, placeOn } from '../src/core/sim.js';
import { driveRoute, driveJump } from '../src/core/runner.js';

const tower = generateTower(7);
{
  const run = newRun(tower, { practice: false });
  const r = driveRoute(run, tower.topId);
  const wins = r.events.filter((e) => e.type === 'win');
  check('the runner reaches the summit through stepRun', r.ok && run.mode === 'won' && wins.length === 1, `ticks ${run.winTick}`);
  check('the real run matches the proven par', run.winTick === tower.parTicks, `${run.winTick} vs ${tower.parTicks}`);
  check('banking happened at rest/summit platforms', r.events.some((e) => e.type === 'bank') && run.score.banked > 0, `banked ${run.score.banked}`);
  check('time bonus added on win', wins[0].timeBonus > 0 && run.score.timeBonus === wins[0].timeBonus);
  const lands = r.events.filter((e) => e.type === 'land');
  check('every route block was landed on', new Set(lands.map((e) => e.block)).size >= tower.route.length - 1);
}
{
  const run = newRun(tower, { practice: false });
  let ev = [];
  for (let i = 0; i < tower.nightTicks; i++) ev = stepRun(run, { mx: 0, mz: 0, jump: false, sprint: false });
  check('night falls exactly at nightTicks', run.mode === 'night' && ev.some((e) => e.type === 'night') && run.tick === tower.nightTicks);
  const after = stepRun(run, { mx: 1, mz: 0, jump: true, sprint: false });
  check('nothing happens after night', after.length === 0 && run.tick === tower.nightTicks);
}
{
  const run = newRun(tower, { practice: true });
  // climb to the third route block, then walk off into the air
  driveRoute(run, tower.route[3]);
  check('pending height before the fall', run.score.pending > 0);
  const evs = [];
  for (let i = 0; i < 400 && !evs.some((e) => e.type === 'fall'); i++) {
    const b = tower.blocks[tower.route[3]];
    const dx = -b.x, dz = -b.z, d = Math.hypot(dx, dz);   // toward the Needle: nothing there
    evs.push(...stepRun(run, { mx: dx / d, mz: dz / d, jump: false, sprint: true }));
  }
  const fall = evs.find((e) => e.type === 'fall');
  check('walking off the tower is a fall', !!fall && fall.lost > 0, fall ? `lost ${fall.lost}` : '');
  check('respawn on the checkpoint with pending zeroed', run.player.g === run.checkpointId && run.score.pending === 0 && run.falls === 1);
  check('practice mode never reaches night', (() => { for (let i = 0; i < tower.nightTicks + 10; i++) stepRun(run, { mx: 0, mz: 0 }); return run.mode === 'play'; })());
}
{
  const run = newRun(tower, {});
  const ev = stepRun(run, { mx: 0, mz: 0, restart: true });
  check('R restarts from the checkpoint and counts a fall', ev.some((e) => e.type === 'fall') && run.falls === 1);
  placeOn(run, tower.rests[0]);
  const ev2 = stepRun(run, { mx: 0, mz: 0 });
  check('teleport onto a rest does not score', ev2.length === 0 && run.score.banked === 0);
}
{ // review fix: no chain farming. Bank at the first Rest, then hop back down the route and up again.
  const run = newRun(tower, { practice: true });
  const rest = tower.rests[0], j = tower.blocks[rest].junctionOf, ri = tower.route.indexOf(j);
  driveRoute(run, j);
  driveJump(run, j, rest, tower.blocks[rest].sol);
  const banked = run.score.banked;
  driveJump(run, rest, j, tower.blocks[rest].backSol);
  const ALL = new Uint8Array(100).fill(1);
  let down = 0, gain = 0;
  for (let k = ri; k > ri - 3; k--) {
    let r = { ok: false };
    for (const policy of [0, 1, 2]) { r = driveJump(run, tower.route[k], tower.route[k - 1], { policy, good: ALL }); if (r.ok) break; }
    if (!r.ok) break;
    down++; gain += r.events.filter((e) => e.type === 'land').reduce((a, e) => a + e.chainGain, 0);
  }
  for (let k = ri - down; k < ri; k++) { const r = driveJump(run, tower.route[k], tower.route[k + 1], tower.blocks[tower.route[k + 1]].sol); gain += r.events.filter((e) => e.type === 'land').reduce((a, e) => a + e.chainGain, 0); }
  check('hopping back down after a bank and climbing up again earns no chain', down >= 2 && gain === 0 && run.score.chain === 0 && run.score.banked === banked, `down ${down} hops, chain gained ${gain}`);
}
{ // review fix: every 6th added block is a checkpoint that banks
  const t = towerFromJSON(towerToJSON(tower));
  const id = t.route[4];
  Object.assign(t.blocks[id], { role: 'placed', seq: 6 });
  const run = newRun(t, { practice: true });
  const r = driveRoute(run, id);
  check('a placed block with seq 6 banks and becomes the checkpoint', r.ok && run.checkpointId === id && r.events.some((e) => e.type === 'bank' && e.block === id) && run.score.pending === 0);
}
done();
