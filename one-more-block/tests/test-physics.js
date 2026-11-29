// node tests/test-physics.js
import { check, near, done } from './_t.js';
import { CFG } from '../src/config.js';
import { newPlayer, stepPlayer } from '../src/core/physics.js';

const C = CFG.player;
const floor = () => [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 500, hz: 500, yaw: 0, depth: 1 }];

function jump(hold, sprint) {
  const b = floor(); const s = newPlayer(0, 0, 0, 0); let t = 0, maxY = 0, air = 0;
  for (let i = 0; i < 60; i++) { t++; stepPlayer(s, { mx: 1, mz: 0, sprint, jump: false }, b, [0], t); }
  const x0 = s.x; let started = false;
  for (let i = 0; i < 400; i++) {
    t++; stepPlayer(s, { mx: 1, mz: 0, sprint, jump: i < hold }, b, [0], t);
    if (s.g < 0) { air++; maxY = Math.max(maxY, s.y); started = true; } else if (started) break;
  }
  return { apex: maxY, air, dist: s.x - x0 };
}

const full = jump(999, true), walk = jump(999, false), tap = jump(1, true);
check('full jump apex 1.52', near(full.apex, 1.52, 0.02), full.apex.toFixed(3));
check('air time 74 ticks', near(full.air, 74, 1), String(full.air));
check('sprint distance 4.38', near(full.dist, 4.38, 0.05), full.dist.toFixed(3));
check('walk distance 3.13', near(walk.dist, 3.13, 0.05), walk.dist.toFixed(3));
check('tap apex 0.63', near(tap.apex, 0.63, 0.02), tap.apex.toFixed(3));

{ // acceleration
  const b = floor(); const s = newPlayer(0, 0, 0, 0); let t = 0;
  while (s.vx < 6.99 && t < 100) { t++; stepPlayer(s, { mx: 1, mz: 0, sprint: true, jump: false }, b, [0], t); }
  check('0 to 7 m/s in 16 ticks', near(t, 16, 1), String(t));
}

// Coyote time: walk off an edge, press jump n ticks after losing support.
function coyote(n) {
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 2, hz: 2, yaw: 0, depth: 1 }];
  const s = newPlayer(0, 0, 0, 0); let t = 0, off = -1;
  for (let i = 0; i < 300; i++) {
    t++;
    const press = off >= 0 && t - off === n;
    stepPlayer(s, { mx: 1, mz: 0, sprint: false, jump: press }, b, [0], t);
    if (off < 0 && s.g < 0) off = t;
    if (s.jumpedTick > 0) return true;
    if (off >= 0 && t - off > 40) return false;
  }
  return false;
}
check('jump 11 ticks after leaving edge succeeds', coyote(11));
check('jump 13 ticks after leaving edge fails', !coyote(13));

// Jump buffer: press n ticks before landing.
function buffer(n) {
  const b = floor();
  // drop from 3 m to find the landing tick
  const probe = newPlayer(0, 3, 0, -1); let t = 0, land = -1;
  while (land < 0 && t < 500) { t++; stepPlayer(probe, { mx: 0, mz: 0, jump: false }, b, [0], t); if (probe.landed >= 0) land = t; }
  const s = newPlayer(0, 3, 0, -1); t = 0;
  for (let i = 0; i < 400; i++) {
    t++;
    const press = t >= land - n && t <= land - n + 2;      // a short press
    stepPlayer(s, { mx: 0, mz: 0, jump: press }, b, [0], t);
    if (s.jumpedTick > 0) return s.jumpedTick === land + 1;   // the first grounded tick
  }
  return false;
}
// jumpBufferTicks 16: the press tick itself uses one count and the jump fires on the first
// grounded tick, so the earliest press that fires is jumpBufferTicks - 2 = 14 ticks (116.7 ms).
const BUF = C.jumpBufferTicks - 2;
check(`press ${BUF} ticks (${(BUF * 1000 / 120).toFixed(1)} ms) before landing fires on landing`, buffer(BUF));
check(`press ${BUF + 2} ticks before landing does not fire`, !buffer(BUF + 2));
check('the buffer reaches at least 115 ms before landing (brief: about 120 ms)', BUF * 1000 / 120 >= 115, (BUF * 1000 / 120).toFixed(1) + ' ms');

// Frame-rate independence: the same input timeline sampled by 30/60/144 fps frame loops.
function runAtFps(fps) {
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 3, hz: 3, yaw: 0, depth: 1 },
             { id: 1, kind: 'slider', x: 6, y: 0.5, z: 0, hx: 1, hz: 1, yaw: 0.3, depth: 1, P: 4, o: 0, ax: 0, az: 1, A: 2 }];
  const s = newPlayer(0, 0, 0, 0); let acc = 0, t = 0;
  const inputAt = (sec) => ({ mx: sec < 1.2 ? 1 : 0, mz: 0, sprint: sec > 0.3, jump: sec > 0.55 && sec < 0.8 });
  for (let f = 0; f < fps * 4 && t < 300; f++) {
    acc += 1 / fps;
    const inp = inputAt(f / fps);                          // input sampled once per frame
    let n = 0;
    while (acc >= C.dt - 1e-12 && n < 12 && t < 300) { acc -= C.dt; t++; n++; stepPlayer(s, inputAt(t * C.dt), b, [0, 1], t); }
    void inp;
  }
  return JSON.stringify([t, s.x, s.y, s.z, s.vx, s.vy, s.g]);
}
const a = runAtFps(30), b2 = runAtFps(60), c = runAtFps(144);
check('30/60/144 fps give identical end states', a === b2 && b2 === c, a);
// Review fix: jumping off a fast sinker just as it starts to rise used to eject the player sideways
// (the rising top overtook the feet with vy > 0 and the side push-out moved the body to the edge).
{
  const { pose } = await import('../src/core/blocks.js');
  let worst = 0, cases = 0;
  for (const D of [0.8, 1.2, 1.6]) for (const hold of [3, 999]) for (let off = -12; off <= 40; off++) {
    const b = { id: 0, kind: 'sinker', x: 0, y: 10, z: 0, hx: 1, hz: 1, yaw: 0, depth: 1.4, P: 2, o: 0, D };
    let t = 75 + off - 1;                                   // P=2: the rise starts at u = 0.5 = tick 75
    const s = newPlayer(0, pose(b, t).y, 0, 0);
    for (let n = 0; n < 120; n++) {
      t++; const px = s.x, pz = s.z;
      stepPlayer(s, { mx: 0, mz: 0, sprint: false, jump: n < hold }, [b], [0], t);
      worst = Math.max(worst, Math.hypot(s.x - px, s.z - pz));
    }
    cases++;
  }
  check('no sideways ejection off a rising sinker (P=2, any press tick, tap or hold)', worst < 0.1, `${cases} cases, worst ${worst.toFixed(3)} m/tick`);
}
done();
