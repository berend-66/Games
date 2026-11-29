// node tests/test-solver.js
import { check, near, done } from './_t.js';
import { jumpWindow, FULL_WINDOW } from '../src/core/solver.js';

function maxGap(rise, hb = 1.1) {
  let mg = 0;
  for (let g = 0.5; g < 7; g += 0.1) {
    const bl = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 },
                { id: 1, kind: 'still', x: 1.1 + hb + g, y: rise, z: 0, hx: hb, hz: hb, yaw: 0, depth: 1.4 }];
    if (jumpWindow(bl, 0, 1, [0, 1]).w > 0) mg = g; else break;
  }
  return mg;
}
const table = [[0, 4.4], [0.4, 4.2], [0.8, 3.9], [1.0, 3.7], [1.2, 3.5]];   // after the toe-catch fix (VERIFY.md)
for (const [rise, want] of table) {
  const g = maxGap(rise);
  check(`largest robust gap at rise ${rise} is ${want} m`, near(g, want, 0.1 + 1e-9), g.toFixed(2));
}
// The toe catch takes a body touching the side with its feet up to 0.35 m below the top, so the highest
// catchable rise is about apex (1.52) + 0.35. The game never asks for more than 1.2 m.
check('rise 1.5 is reachable across a 3.2 m gap (toe catch)', near(maxGap(1.5), 3.2, 0.1 + 1e-9), maxGap(1.5).toFixed(2));
check('rise 1.9 is unreachable', maxGap(1.9) === 0 && jumpWindow([{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 }, { id: 1, kind: 'still', x: 2.7, y: 1.9, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 }], 0, 1, [0, 1]).w === 0);
{
  const bl = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 },
              { id: 1, kind: 'slider', x: 5.2, y: 0.4, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4, P: 4, o: 0, ax: 0, az: 1, A: 4 }];
  const r = jumpWindow(bl, 0, 1, [0, 1]);
  check('slider A=4 P=4 across a 3 m gap has a partial window', r.w > 0 && r.w < FULL_WINDOW, `${r.w} ms`);
}
{
  const bl = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 },
              { id: 1, kind: 'sinker', x: 4.2, y: 0.8, z: 0, hx: 1.0, hz: 1.0, yaw: 0, depth: 1.4, P: 4, o: 0, D: 1.2 }];
  const r = jumpWindow(bl, 0, 1, [0, 1]);
  check('sinker jump gives a window and a sweep', r.good && r.good.length === 100 && r.w > 0, `${r.w} ms`);
}
done();
