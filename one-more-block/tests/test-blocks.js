// node tests/test-blocks.js
import { check, near, done } from './_t.js';
import { pose, prof } from '../src/core/blocks.js';
import { newPlayer, stepPlayer } from '../src/core/physics.js';
import { toLocal } from '../src/core/blocks.js';

const base = { x: 3, y: 10, z: -2, hx: 1, hz: 1, yaw: 0.4, depth: 1.5 };
const kinds = [
  { ...base, id: 0, kind: 'still' },
  { ...base, id: 0, kind: 'slider', P: 4, o: 1, ax: 0.6, az: 0.8, A: 3 },
  { ...base, id: 0, kind: 'slider', P: 8, o: 2.5, ax: 1, az: 0, A: 5 },
  { ...base, id: 0, kind: 'sinker', P: 2, o: 0.5, D: 1.2 },
  { ...base, id: 0, kind: 'breather', hx: 1.5, hz: 1.5, P: 8, o: 3 },
  { ...base, id: 0, kind: 'rotor', hx: 0.7, hz: 2.3, P: 4, o: 0 },
  { ...base, id: 0, kind: 'rotor', hx: 0.7, hz: 2.3, P: 2, o: 1.5 },
];
for (const b of kinds) {
  let same = true;
  for (const t of [0, 1, 37, 299, 451]) same = same && JSON.stringify(pose(b, t)) === JSON.stringify(pose(b, t + 600)) && JSON.stringify(pose(b, t)) === JSON.stringify(pose(b, t + 6000));
  check(`${b.kind} P=${b.P} pose repeats every 600 ticks`, same);
}
{ // slider travel
  const b = kinds[1]; let mn = Infinity, mx = -Infinity;
  for (let t = 0; t < 600; t++) { const p = pose(b, t); const s = (p.x - b.x) * b.ax + (p.z - b.z) * b.az; mn = Math.min(mn, s); mx = Math.max(mx, s); }
  check('slider end-to-end travel equals A', near(mx - mn, b.A, 1e-9), (mx - mn).toFixed(6));
}
{ // rotor turns 90 degrees per period
  const b = kinds[5];
  const y0 = pose(b, 0).yaw, y1 = pose(b, 4 * 75 - 1).yaw;
  check('rotor turns exactly 90 degrees per period', near(y1 - y0, Math.PI / 2, 1e-9), ((y1 - y0) * 180 / Math.PI).toFixed(4));
  check('rotor holds after its quarter', near(pose(b, 75).yaw, pose(b, 299).yaw, 1e-12));
}
{ // breather minimum
  const b = kinds[4]; let mn = Infinity; for (let t = 0; t < 600; t++) mn = Math.min(mn, pose(b, t).hx / b.hx);
  check('breather minimum scale = breatherCore (0.2)', near(mn, 0.2, 1e-9), mn.toFixed(4));
}
check('profile: move, hold, move back, hold', prof(0) === 0 && prof(0.25) === 1 && prof(0.4) === 1 && prof(0.75) === 0 && prof(0.9) === 0);
// A player standing still on a moving block stays grounded and returns to the same local spot.
for (const b of [kinds[1], kinds[3], kinds[5], kinds[2]]) {
  const blocks = [{ ...b }];
  const p0 = pose(blocks[0], 0);
  const s = newPlayer(p0.x + 0.2, p0.y, p0.z - 0.1, 0);
  const l0 = toLocal(p0, s.x, s.z);
  let grounded = true;
  for (let t = 1; t <= 600; t++) { stepPlayer(s, { mx: 0, mz: 0, jump: false, sprint: false }, blocks, [0], t); if (s.g !== 0) grounded = false; }
  const l1 = toLocal(pose(blocks[0], 600), s.x, s.z);
  // A rotor's period count is taken mod 2 (half-turn symmetry), so its local frame may be flipped.
  const sameSpot = (near(l0[0], l1[0], 1e-6) && near(l0[1], l1[1], 1e-6)) || (b.kind === 'rotor' && near(l0[0], -l1[0], 1e-6) && near(l0[1], -l1[1], 1e-6));
  check(`stand on ${b.kind} P=${b.P} for a cycle: grounded and back in place`, grounded && sameSpot, `${l0.map((v) => v.toFixed(4))} -> ${l1.map((v) => v.toFixed(4))}`);
}
done();
