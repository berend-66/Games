// node tests/test-placement.js
import { check, done } from './_t.js';
import { generateTower, towerToJSON, towerFromJSON } from '../src/core/generator.js';
import { validatePlacement, validateBlock, geometryCheck, suggestPlacement, MESSAGES, makeBlock, pushPlaced, toStored, appendPlaced, blocksPreviousJump, sanitizeName } from '../src/core/placement.js';
import { newRun } from '../src/core/sim.js';
import { driveRoute } from '../src/core/runner.js';

const base = generateTower(1);
const fresh = () => towerFromJSON(towerToJSON(base));
const t = fresh();
const top = t.blocks[t.topId];
const outward = Math.atan2(top.z, top.x);                  // away from the Needle: open air
const P = (o) => ({ dir: outward, gap: 2, rise: 0.6, kind: 'still', size: 1.0, P: 4, o: 0, A: 2.5, axis: 'across', D: 1.2, ...o });

{
  const r = validatePlacement(t, P(), 'ann');
  check('a plain block with a 2 m gap and 0.6 m up is accepted', r.ok && r.windowMs === 5000, r.message);
}
{
  const t2 = fresh(); t2.placedCount = 64;
  const r = validatePlacement(t2, P(), 'ann');
  check('rule 1: limit', !r.ok && r.message === MESSAGES.limit, r.message);
}
{
  const r = validatePlacement(t, P({ gap: 4.75 }), 'ann');
  check('rule 2: range (gap)', !r.ok && r.message === MESSAGES.range, r.message);
  const r2 = validatePlacement(t, P({ rise: 0.2 }), 'ann');
  check('rule 2: range (rise)', !r2.ok && r2.message === MESSAGES.range, r2.message);
}
{
  const prev = t.blocks[t.route[t.route.length - 2]];
  const dir = Math.atan2(prev.z - top.z, prev.x - top.x);
  const r = validatePlacement(t, P({ dir, gap: 1, rise: 0.3 }), 'ann');
  check('rule 3: clearance (back over the previous block)', !r.ok && r.message === MESSAGES.clearance, r.message);
}
{
  const r = validatePlacement(t, P({ gap: 4.5, rise: 1.2, size: 0.8 }), 'ann');
  check('rule 4: unreachable', !r.ok && r.message === MESSAGES.unreachable, r.message);
}
{ // rule 5: search the panel's choices for a jump that is possible but tight
  let found = null;
  outer: for (const gap of [3.5, 3, 4, 2.5, 4.5])
    for (const A of [1.5, 2.5, 3.5]) for (const P8 of [2, 4, 8]) for (const axis of ['across', 'along']) for (const rise of [1.0, 0.6, 1.2]) {
      if (A > 0.75 * P8) continue;
      const r = validatePlacement(t, P({ kind: 'slider', gap, A, P: P8, axis, rise, size: 0.8 }), 'ann');
      if (r.code === 'tight') { found = r; break outer; }
    }
  check('rule 5: too tight, with the measured window in the message', found && found.message === MESSAGES.tight(found.windowMs) && found.windowMs > 0 && found.windowMs < 350, found ? found.message : 'no tight case found');
}
{ // rule 6 directly: an obstacle hanging over the jump into the top
  const ri = t.route.indexOf(t.topId), prev = t.blocks[t.route[ri - 1]];
  const mx = (prev.x + top.x) / 2, mz = (prev.z + top.z) / 2;
  const obstacle = { kind: 'still', role: 'placed', x: mx, z: mz, y: Math.max(prev.y, top.y) + 2.2, hx: 1.2, hz: 1.2, yaw: 0, depth: 1.0 };
  check('rule 6: an obstacle over the previous jump is detected', blocksPreviousJump(t, obstacle));
  const harmless = makeBlock(top, P());
  check('rule 6: a block out in open air does not block it', !blocksPreviousJump(t, harmless));
}
{
  const r = validatePlacement(t, P(), '  ');
  const r2 = validatePlacement(t, P(), 'no<tags>');
  check('rule 7: signature', !r.ok && r.message === MESSAGES.name && !r2.ok && r2.message === MESSAGES.name);
  check('signature trims and limits', sanitizeName('  Ann-1_b ') === 'Ann-1_b' && sanitizeName('x'.repeat(17)) === null);
}
{ // moving placed block, then a second block on top of it, then a tampered chain
  const t3 = fresh();
  const r1 = validatePlacement(t3, P({ kind: 'sinker', D: 1.2, P: 4, o: 1 }), 'ann');
  check('a sinker is accepted with a window', r1.ok, r1.message);
  const b1 = pushPlaced(t3, r1.block, r1.sol, 'ann', 1);
  const r2 = validatePlacement(t3, P({ gap: 1.5, rise: 0.5 }), 'bob');
  check('a second block on top of the first is accepted', r2.ok, r2.message);
  const b2 = pushPlaced(t3, r2.block, r2.sol, 'bob', 2);
  const stored = [toStored(b1, 1, 'ann', 'x'), toStored(b2, 2, 'bob', 'x')];
  const t4 = fresh();
  const res = appendPlaced(t4, stored);
  check('stored blocks re-validate and load', res.accepted.length === 2 && t4.placedCount === 2 && t4.topId === t4.blocks.length - 1, JSON.stringify(res.dropped));
  const run = newRun(t4, { practice: true });
  const climb = driveRoute(run, t4.topId);
  check('the runner climbs onto the new top', climb.ok && run.mode === 'won');
  const tampered = [{ ...stored[0], x: stored[0].x + 0.13 }, stored[1]];
  const t5 = fresh();
  const res2 = appendPlaced(t5, tampered);
  check('a tampered block truncates the chain', res2.accepted.length === 0 && res2.dropped.length === 2 && t5.placedCount === 0);
  const t6 = fresh();
  const res3 = appendPlaced(t6, [stored[0], { ...stored[1], seq: 5 }]);
  check('a gap in seq drops the rest', res3.accepted.length === 1 && t6.placedCount === 1);
}
{ // review fix: the no-touch rule has its own message, and every gap choice is a real gap
  const legacyClose = makeBlock(top, { ...P(), gap: undefined, dist: 2.5 });
  const g = geometryCheck(t, legacyClose, true);
  check('a block overlapping the one you stand on says so', !g.ok && g.code === 'touch' && g.message === MESSAGES.touch, g.message);
  let touch = 0, n = 0;
  for (let k = 0; k < 24; k++) for (const kind of ['still', 'slider', 'sinker', 'breather', 'rotor']) for (const gap of [1, 1.25, 1.5]) {
    const b = makeBlock(top, P({ dir: outward + k * Math.PI / 12, kind, gap, size: 1.2 }));
    n++; if (geometryCheck(t, b).code === 'touch') touch++;
  }
  check('with the edge-to-edge gap no choice ever touches the block you stand on', touch === 0, `${touch} of ${n}`);
  const near = makeBlock(top, P({ gap: 1 })), d = Math.hypot(near.x - top.x, near.z - top.z);
  check('gap 1 m from the 2.2 m Summit puts the centre at least 4.2 m out', d >= 2.2 + 1 + 1 - 1e-9, d.toFixed(3));
}
{ // legacy v1 blocks (centre distance) still load
  const t7 = fresh();
  const b = makeBlock(top, { ...P(), gap: undefined, dist: 5 });
  const s1 = { ...toStored(b, 1, 'old', 'x'), v: 1 };
  const res = appendPlaced(t7, [s1]);
  check('a stored v1 block (centre distance 5 m) re-validates under the legacy rule', res.accepted.length === 1, JSON.stringify(res.dropped));
  const res2 = appendPlaced(fresh(), [{ ...s1, v: 2 }]);
  check('the same block claimed as v2 is refused (not on the gap grid)', res2.accepted.length === 0);
}
{ // nearest valid spot
  const bad = P({ gap: 4.5, rise: 1.2, size: 0.8 });
  const sug = suggestPlacement(t, bad, 'unreachable');
  const ok = sug && validatePlacement(t, { ...bad, gap: sug.gap, rise: sug.rise }, 'ann');
  check('a refused block gets a nearby suggestion that validates', !!sug && ok.ok, sug ? `gap ${sug.gap} rise ${sug.rise}: ${ok.message}` : 'none');
}
done();
