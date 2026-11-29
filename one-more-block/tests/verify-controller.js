// node tests/verify-controller.js
// Controller verification against values derived from CFG alone (no game code in the reference):
//  1. jump apex, air time and range against a closed form and a 6-line reference integrator;
//  2. coyote time and the jump buffer, tick by tick (1 tick = 8.333 ms);
//  3. frame-rate independence through the shell's own frame loop code (core/frameclock.js);
//  4. carry on moving blocks.
// Prints PASS/FAIL lines plus a JSON block of measurements (copied into tests/VERIFY.md).
import { check, near, done } from './_t.js';
import { CFG } from '../src/config.js';
import { newPlayer, stepPlayer } from '../src/core/physics.js';
import { pose, toLocal } from '../src/core/blocks.js';
import { advanceClock, frameDt, InputTimeline } from '../src/core/frameclock.js';

const C = CFG.player, dt = C.dt, MS = 1000 / CFG.tick.hz;
const out = {};

// ------------------------------------------------------------------ 1. jump shape
// Reference integrator, written from the rules text: semi-implicit Euler, the jump tick applies
// gravity too, "cut" once the button is up while rising, faster fall.
function refFlight(holdTicks, floorY = -Infinity) {
  let y = 0, vy = C.jumpVelocity, cut = false; const ys = [];
  for (let n = 1; n < 400; n++) {
    const held = n <= holdTicks;
    if (vy > 0 && !held) cut = true;
    const g = vy > 0 ? (cut ? C.gravityCut : C.gravityRise) : C.gravityFall;
    vy = Math.max(-C.terminalFall, vy - g * dt);
    y += vy * dt; ys.push(y);
    if (vy < 0 && y <= floorY) break;
  }
  return ys;
}
// Closed form of the discrete apex for a full hold: n rising ticks, apex = n V dt - g dt^2 n(n+1)/2.
const V = C.jumpVelocity, gr = C.gravityRise, gf = C.gravityFall;
const nUp = Math.floor(V / (gr * dt));
const apexDiscrete = nUp * V * dt - gr * dt * dt * nUp * (nUp + 1) / 2;
const apexContinuous = V * V / (2 * gr);
const airContinuous = V / gr + Math.sqrt(2 * apexContinuous / gf);

function measureJump(hold, sprint, floorTop = 0) {
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 500, hz: 500, yaw: 0, depth: 1 }];
  const s = newPlayer(0, 0, 0, 0); let t = 0;
  for (let i = 0; i < 60; i++) { t++; stepPlayer(s, { mx: 1, mz: 0, sprint, jump: false }, b, [0], t); }
  const x0 = s.x; let maxY = -1, jt = -1, lt = -1;
  for (let i = 0; i < 400; i++) {
    t++; stepPlayer(s, { mx: 1, mz: 0, sprint, jump: i < hold }, b, [0], t);
    if (s.jumpedTick === t) jt = t;
    maxY = Math.max(maxY, s.y);
    if (s.landed >= 0) { lt = t; break; }
  }
  return { apex: maxY, air: lt - jt, dist: s.x - x0 };
}
{
  const full = measureJump(999, true), walk = measureJump(999, false);
  const ref = refFlight(999, 0);
  const refApex = Math.max(...ref), refAir = ref.length - 1;              // ref includes the landing tick (first y <= 0)
  check('full-hold apex equals the discrete closed form', near(full.apex, apexDiscrete, 1e-9), `${full.apex.toFixed(6)} vs ${apexDiscrete.toFixed(6)}`);
  check('reference integrator agrees on the apex', near(refApex, apexDiscrete, 1e-12));
  check('discrete apex is the continuous v^2/2g less v*dt/2 (Euler bias), within 2 mm', near(full.apex, apexContinuous - V * dt / 2, 0.002),
    `${full.apex.toFixed(4)} vs ${apexContinuous.toFixed(4)} - ${(V * dt / 2).toFixed(4)}`);
  check('air time equals the reference integrator', full.air === refAir, `${full.air} ticks = ${(full.air * MS).toFixed(1)} ms; continuous ${(airContinuous * 1000).toFixed(1)} ms`);
  check('air time is within one tick of one beat (75 ticks)', Math.abs(full.air - CFG.tick.perBeat) <= 1, `${full.air}`);
  // Horizontal: speed is constant in the air at full input (air accel only acts on a speed error).
  check('sprint range = 7 m/s x (air + 1) ticks', near(full.dist, C.sprintSpeed * dt * (refAir + 1), 1e-9), full.dist.toFixed(4));
  check('walk range = 5 m/s x (air + 1) ticks', near(walk.dist, C.walkSpeed * dt * (refAir + 1), 1e-9), walk.dist.toFixed(4));
  out.jump = { apexMeasured: +full.apex.toFixed(4), apexDiscreteClosedForm: +apexDiscrete.toFixed(4), apexContinuous: +apexContinuous.toFixed(4),
    airTicks: full.air, airMs: +(full.air * MS).toFixed(1), airContinuousMs: +(airContinuous * 1000).toFixed(1),
    sprintRange: +full.dist.toFixed(4), sprintRangeContinuous: +(C.sprintSpeed * airContinuous).toFixed(4), walkRange: +walk.dist.toFixed(4) };
  // Variable height: hold for h ticks.
  const holds = {};
  let allMatch = true;
  for (const h of [1, 4, 8, 12, 20, 30, 999]) {
    const m = measureJump(h, true), r = refFlight(h, 0);
    const ok = near(m.apex, Math.max(...r), 1e-9) && m.air === r.length - 1;
    allMatch = allMatch && ok;
    holds[h === 999 ? 'full' : h] = { apex: +m.apex.toFixed(3), airTicks: m.air, sprintRange: +m.dist.toFixed(3) };
  }
  check('variable height: apex and air time match the reference for holds 1..30 ticks', allMatch, JSON.stringify(holds));
  out.holds = holds;
  // Acceleration: ticks to sprint = ceil(7 / (55 dt)); stop distance under friction.
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 500, hz: 500, yaw: 0, depth: 1 }];
  const s = newPlayer(0, 0, 0, 0); let t = 0;
  while (s.vx < C.sprintSpeed - 1e-9 && t < 100) { t++; stepPlayer(s, { mx: 1, mz: 0, sprint: true, jump: false }, b, [0], t); }
  const want = Math.ceil(C.sprintSpeed / (C.groundAccel * dt));
  const runUp = s.x;
  check('0 to sprint speed in ceil(v / (a dt)) ticks', t === want, `${t} ticks (${(t * MS).toFixed(0)} ms), ${runUp.toFixed(3)} m`);
  const x1 = s.x; let n = 0;
  while (s.vx > 1e-9 && n < 100) { n++; t++; stepPlayer(s, { mx: 0, mz: 0, sprint: false, jump: false }, b, [0], t); }
  const k = C.groundFriction * dt; const nStop = Math.ceil(C.sprintSpeed / k);
  let refStop = 0; for (let i = 1; i <= nStop; i++) refStop += Math.max(0, C.sprintSpeed - i * k) * dt;
  check('sprint to stop distance matches the closed form', near(s.x - x1, refStop, 1e-9), `${(s.x - x1).toFixed(4)} m in ${n} ticks`);
  out.accel = { ticksToSprint: t - n, runUpMetres: +runUp.toFixed(3), stopMetres: +(s.x - x1).toFixed(3), stopTicks: n };
}

// Reach onto a raised block: closed form from the landing rule (feet crossing the top, or up to
// toeCatch below it, with the centre inside the footprint grown by ledgeForgive; a body that
// touches the side first is pushed off). Compared with stepPlayer on a 2-block scene.
function closedReach(rise, rule = 'shipped') {
  const ys = refFlight(999, rise - 1);
  // Player takes off with its centre at x = 0 at full sprint; position after tick n is (n + 1) * v * dt.
  // Find the largest near-edge distance E such that a landing happens. 'shipped': a falling body that
  // touches the side (centre within radius) with its feet within toeCatch below the top is caught;
  // 'old' (before this verification pass): the centre also had to be within ledgeForgive, which is
  // smaller than the radius, so the side push-out usually won.
  const toeReach = rule === 'old' ? C.ledgeForgive : C.radius;
  let best = 0;
  for (let E = 0.5; E < 6; E += 0.005) {
    let landed = false, prevY = 0;
    for (let n = 0; n < ys.length; n++) {
      const y = ys[n], x = (n + 1) * C.sprintSpeed * dt, vyDown = n > 0 && y < prevY;
      const crossed = prevY >= rise - 0.02 && y <= rise, toe = y < rise && y > rise - C.toeCatch;
      if (vyDown && ((x >= E - C.ledgeForgive && (crossed || toe)) || (toe && x >= E - toeReach))) { landed = true; break; }
      if (y < rise && x >= E - C.radius) break;            // body against the side: pushed out, falls
      prevY = y;
    }
    if (landed) best = E; else if (best) break;
  }
  return best;
}
function simReach(rise) {
  let best = 0;
  for (let E = 0.5; E < 6; E += 0.005) {
    const bl = [{ id: 0, kind: 'still', x: -50, y: 0, z: 0, hx: 50, hz: 50, yaw: 0, depth: 1 },
                { id: 1, kind: 'still', x: E + 2, y: rise, z: 0, hx: 2, hz: 2, yaw: 0, depth: 3 }];
    // run up on block 0 and press jump on the tick that starts with the centre at x = 0
    const s = newPlayer(-20, 0, 0, 0); let t = 0, ok = false;
    // reach full speed, then place exactly at x = 0 for the jump tick
    for (let i = 0; i < 40; i++) { t++; stepPlayer(s, { mx: 1, mz: 0, sprint: true, jump: false }, bl, [0, 1], t); }
    s.x = 0; s.g = 0; s.y = 0;
    for (let i = 0; i < 200; i++) {
      t++; stepPlayer(s, { mx: 1, mz: 0, sprint: true, jump: true }, bl, [0, 1], t);
      if (s.landed === 1) { ok = true; break; }
      if (s.y < rise - 2) break;
    }
    if (ok) best = E; else if (best) break;
  }
  return best;
}
{
  const rows = [];
  let agree = true;
  for (const rise of [-1, -0.5, 0, 0.4, 0.8, 1.0, 1.2, 1.4, 1.5]) {
    const a = closedReach(rise), m = simReach(rise), o = closedReach(rise, 'old');
    rows.push({ rise, closedForm: +a.toFixed(3), stepPlayer: +m.toFixed(3), oldRuleContiguous: +o.toFixed(3) });
    if (Math.abs(a - m) > 0.006) agree = false;
  }
  check('reach from an exact take-off point equals the closed-form landing rule (to 5 mm)', agree, JSON.stringify(rows));
  out.reachFromTakeoff = rows;
  // Highest catchable rise: apex (1.520) + toeCatch (0.35) = 1.870 m, less the last tick's fall.
  let maxRise = 0;
  for (let r = 1.5; r <= 2.0; r += 0.01) { if (closedReach(r) > 0) maxRise = r; else break; }
  let simMax = 0;
  for (let r = 1.5; r <= 2.0; r += 0.01) { if (simReach(r) > 0) simMax = r; else break; }
  check('highest catchable rise: closed form and stepPlayer agree, below apex + toeCatch', Math.abs(maxRise - simMax) < 0.011 && simMax < apexDiscrete + C.toeCatch,
    `closed form ${maxRise.toFixed(2)} m, stepPlayer ${simMax.toFixed(2)} m, apex + toe ${(apexDiscrete + C.toeCatch).toFixed(3)} m`);
  out.maxCatchableRise = +simMax.toFixed(2);
}

// ------------------------------------------------------------------ 2. coyote and buffer
function coyote(k, hold = false) {         // press jump on the k-th tick after the tick support was lost
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 2, hz: 2, yaw: 0, depth: 1 }];
  const s = newPlayer(0, 0, 0, 0); let t = 0, off = -1;
  for (let i = 0; i < 300; i++) {
    t++;
    const press = off >= 0 && (hold ? t - off >= k : t - off === k);
    stepPlayer(s, { mx: 1, mz: 0, sprint: false, jump: press }, b, [0], t);
    if (off < 0 && s.g < 0) off = t;
    if (s.jumpedTick > 0) return { ok: true, vy: s.vy, y: s.y };
    if (off >= 0 && t - off > 40) return { ok: false };
  }
  return { ok: false };
}
{
  const okTicks = [];
  for (let k = 1; k <= 16; k++) if (coyote(k).ok) okTicks.push(k);
  const last = Math.max(...okTicks);
  check('coyote: every press 1..12 ticks after leaving the edge jumps, 13+ does not', okTicks.length === C.coyoteTicks && last === C.coyoteTicks,
    `ok ticks ${okTicks.join(',')} -> last ${last} = ${(last * MS).toFixed(1)} ms`);
  const held = [];
  for (let k = 1; k <= 16; k++) if (coyote(k, true).ok) held.push(k);
  check('coyote: same boundary with a held press', held.length === C.coyoteTicks);
  { // walking off an edge never re-lands on the block you left (no sticky edges, no repeated landing notes)
    let relands = 0;
    for (const speed of [false, true]) for (const ang of [0, 0.3, 0.785]) {
      const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.2, hz: 1.2, yaw: 0.2, depth: 1 }];
      const s = newPlayer(0, 0, 0, 0);
      for (let t = 1; t <= 120; t++) { stepPlayer(s, { mx: Math.cos(ang), mz: Math.sin(ang), sprint: speed, jump: false }, b, [0], t); if (s.landed >= 0) relands++; }
    }
    check('walking or sprinting off an edge never snaps back onto it', relands === 0, `${relands} re-landings`);
  }
  // A coyote jump starts with full jump velocity (minus the jump tick's gravity), not a weak one.
  const c12 = coyote(12);
  check('coyote jump at the last tick has the full take-off speed', near(c12.vy, V - gr * dt, 1e-9), c12.vy.toFixed(4));
  out.coyote = { lastTick: last, ms: +(last * MS).toFixed(1), designMs: 100 };
}
function buffer(k, holdTicks = 1) {        // press jump k ticks before the landing tick L (k = 0: on L)
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 50, hz: 50, yaw: 0, depth: 1 }];
  const probe = newPlayer(0, 3, 0, -1); let t = 0, L = -1;
  while (L < 0 && t < 500) { t++; stepPlayer(probe, { mx: 0, mz: 0, jump: false }, b, [0], t); if (probe.landed >= 0) L = t; }
  const s = newPlayer(0, 3, 0, -1); t = 0; let maxY = 0, jumped = -1;
  for (let i = 0; i < 400; i++) {
    t++;
    const press = t >= L - k && t < L - k + holdTicks;
    stepPlayer(s, { mx: 0, mz: 0, jump: press }, b, [0], t);
    if (s.jumpedTick > 0 && jumped < 0) jumped = s.jumpedTick;
    if (jumped > 0) maxY = Math.max(maxY, s.y);
    if (jumped > 0 && s.landed >= 0) break;
    if (jumped < 0 && t > L + 30) break;
  }
  return { fired: jumped === L + 1, jumpedTick: jumped, L, apex: maxY };
}
{
  const ok = [];
  for (let k = 0; k <= 18; k++) if (buffer(k).fired) ok.push(k);
  const last = Math.max(...ok);
  const E = CFG.player.jumpBufferTicks - 2;
  check(`buffer: a 1-tick press 0..${E} ticks before the landing tick fires on the first grounded tick; ${E + 1}+ is dropped`,
    ok.length === E + 1 && last === E && ok[0] === 0, `ok k = ${ok.join(',')} -> earliest press ${last} ticks before landing = ${(last * MS).toFixed(1)} ms (${((last + 1) * MS).toFixed(1)} ms before the jump)`);
  const tap = buffer(last, 1), heldThrough = buffer(last, 60);
  check('buffered jump released before landing is a short hop; held through landing is a full jump',
    near(tap.apex, refFlight(0).reduce((a, b) => Math.max(a, b), 0), 1e-9) && near(heldThrough.apex, apexDiscrete, 1e-9),
    `released ${tap.apex.toFixed(3)} m, held ${heldThrough.apex.toFixed(3)} m`);
  out.buffer = { earliestPressTicksBeforeLanding: last, ms: +(last * MS).toFixed(1), designMs: 120, releasedEarlyApex: +tap.apex.toFixed(3), heldApex: +heldThrough.apex.toFixed(3) };
}
{ // no double jump: holding jump in the air never re-fires; a fresh press in the air without coyote does nothing
  const b = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 50, hz: 50, yaw: 0, depth: 1 }];
  const s = newPlayer(0, 0, 0, 0); let t = 0, jumps = 0;
  for (let i = 0; i < 70; i++) { t++; const j = i < 5 || (i >= 10 && i < 13); stepPlayer(s, { mx: 0, mz: 0, jump: j }, b, [0], t); if (s.jumpedTick === t) jumps++; }
  check('no air jump: a second press in mid-air does not fire', jumps === 1, `${jumps}`);
}

// ------------------------------------------------------------------ 3. frame-rate independence
// The scene: a start platform, a slider and a sinker. Key presses carry millisecond time stamps.
const scene = () => [
  { id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 2, hz: 2, yaw: 0, depth: 1.4 },
  { id: 1, kind: 'slider', x: 5.6, y: 0.5, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4, P: 4, o: 1, ax: 0, az: 1, A: 1.5 },
  { id: 2, kind: 'sinker', x: 10.4, y: 1.0, z: 0.4, hx: 1.1, hz: 1.1, yaw: 0.2, depth: 1.4, P: 2, o: 0.5, D: 0.8 },
];
const KEYS = [
  [100.37, 'KeyW', true], [150.91, 'ShiftLeft', true], [361.13, 'Space', true], [603.6, 'Space', false],
  [1010.2, 'Space', true], [1302.75, 'Space', false], [1620.5, 'KeyW', false], [1622.1, 'ShiftLeft', false],
  [2300.3, 'Space', true], [2309.4, 'Space', false], [2900.4, 'KeyW', true], [2950.6, 'KeyW', false],
];
// mode 'stamped': the shipped loop (each tick sees keys as of its own instant);
// mode 'perFrame': the old loop (keys sampled once per frame, all its ticks share them).
function playAt(frameTimesMs, mode, nTicks = 480) {
  const bl = scene(), s = newPlayer(0, 0, 0, 0), keys = new InputTimeline();
  for (const [tm, code, down] of KEYS) keys.push(1000 + tm, code, down);
  const clk = { acc: 0 }; let last = 0, t = 0; const hist = []; const jumps = [], lands = [];
  for (const now of frameTimesMs) {
    const dtF = frameDt(last, now / 1000); last = now / 1000;
    if (mode === 'perFrame') keys.advanceTo(now);
    advanceClock(clk, dtF, now, (tickMs) => {
      if (t >= nTicks) return;
      if (mode === 'stamped') keys.advanceTo(tickMs);
      t++;
      const has = (c) => (mode === 'stamped' ? keys.has(c) : keys.down.has(c));   // old loop: a plain key set
      const f = has('KeyW') ? 1 : 0;
      stepPlayer(s, { mx: f, mz: 0, sprint: has('ShiftLeft'), jump: has('Space') }, bl, [0, 1, 2], t);
      if (s.jumpedTick === t) jumps.push(t);
      if (s.landed >= 0) lands.push([t, s.landed]);
      hist.push([s.x, s.y, s.z, s.vx, s.vy, s.vz, s.g]);
    });
    if (t >= nTicks) break;
  }
  return { key: JSON.stringify(hist), jumps, lands, t, end: [s.x, s.y, s.z, s.g] };
}
function frames(fps, jitter = 0, seed = 1) {
  let r = seed; const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  const outF = []; let tm = 1000;
  while (tm < 1000 + 6000) { outF.push(tm); tm += (1000 / fps) * (1 + jitter * (2 * rnd() - 1)); }
  return outF;
}
{
  const rates = { '30 Hz': frames(30), '60 Hz': frames(60), '144 Hz': frames(144), '240 Hz': frames(240),
    '45 Hz +-60% jitter': frames(45, 0.6, 7), '90 Hz +-40% jitter': frames(90, 0.4, 3) };
  const res = {}; for (const [k, f] of Object.entries(rates)) res[k] = playAt(f, 'stamped');
  const ref = res['60 Hz'];
  const allSame = Object.values(res).every((r) => r.key === ref.key && r.t === 480);
  check('shipped loop: 480 ticks are bit-identical at 30/60/144/240 Hz and with uneven frames', allSame,
    `jumps at ticks ${ref.jumps.join(',')}, landings ${ref.lands.map((l) => l.join('@')).join(' ')}`);
  check('the scripted climb lands on the slider and the sinker', ref.lands.some((l) => l[1] === 1) && ref.lands.some((l) => l[1] === 2), JSON.stringify(ref.end));
  const old = {}; for (const [k, f] of Object.entries(rates)) old[k] = playAt(f, 'perFrame');
  const diffs = {};
  for (const [k, r] of Object.entries(old)) diffs[k] = { identicalToStamped: r.key === ref.key, jumpTicks: r.jumps.join(','), landings: r.lands.map((l) => l.join('@')).join(' ') };
  out.frameRate = { stampedJumpTicks: ref.jumps.join(','), stampedLandings: ref.lands.map((l) => l.join('@')).join(' '), oldPerFrameSampling: diffs };
  const anyDiff = Object.values(old).some((r) => r.key !== old['30 Hz'].key);
  check('(evidence for the fix) the old once-per-frame key sampling did differ between frame rates', anyDiff);
  const lostTap = Object.entries(old).filter(([, r]) => r.jumps.length < ref.jumps.length).map(([k]) => k);
  out.frameRate.oldLoopDroppedTheNineMsTapAt = lostTap;
  // A 3 ms tap that falls between two ticks still jumps once, at every frame rate.
  {
    const tapKeys = (t0) => { const k = new InputTimeline(); k.push(t0, 'Space', true); k.push(t0 + 3, 'Space', false); return k; };
    let allOne = true;
    for (const fps of [30, 60, 144]) {
      const k = tapKeys(1301.0); const clk = { acc: 0 }; let last = 0, t = 0, jumps = 0;
      const bl = [{ id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 50, hz: 50, yaw: 0, depth: 1 }]; const s = newPlayer(0, 0, 0, 0);
      for (const now of frames(fps)) {
        const d = frameDt(last, now / 1000); last = now / 1000;
        advanceClock(clk, d, now, (tm) => { if (t >= 300) return; k.advanceTo(tm); t++; stepPlayer(s, { mx: 0, mz: 0, jump: k.has('Space') }, bl, [0], t); if (s.jumpedTick === t) jumps++; });
        if (t >= 300) break;
      }
      if (jumps !== 1) allOne = false;
    }
    check('a 3 ms tap between two ticks is never lost (one jump at 30/60/144 Hz)', allOne);
  }
  // Hitches: frames longer than 0.1 s are clamped, the world slows down instead of skipping.
  const hitch = [1000, 1016.7, 1216.7, 1233.3]; const clk = { acc: 0 }; let lastS = 0; const per = [];
  for (const now of hitch) { const d = frameDt(lastS, now / 1000); lastS = now / 1000; per.push(advanceClock(clk, d, now, () => {})); }
  check('a 200 ms hitch runs exactly 12 ticks (0.1 s) in that frame; the world slows instead of skipping', per[2] === 12, `ticks per frame ${per.join(',')}`);
}

// ------------------------------------------------------------------ 4. carry on moving blocks
{
  const kinds = [
    { id: 0, kind: 'slider', x: 3, y: 10, z: -2, hx: 1, hz: 1, yaw: 0.4, depth: 1.5, P: 2, o: 0, ax: 0.6, az: 0.8, A: 1.5 },
    { id: 0, kind: 'slider', x: 3, y: 10, z: -2, hx: 1, hz: 1, yaw: 0.4, depth: 1.5, P: 8, o: 2.5, ax: 1, az: 0, A: 5 },
    { id: 0, kind: 'sinker', x: 3, y: 10, z: -2, hx: 1, hz: 1, yaw: 0.4, depth: 1.5, P: 2, o: 0.5, D: 1.6 },
    { id: 0, kind: 'rotor', x: 3, y: 10, z: -2, hx: 0.7, hz: 2.3, yaw: 0.4, depth: 1.5, P: 2, o: 0 },
  ];
  const rows = [];
  for (const b of kinds) {
    // stand near a corner (worst case for carry) for a full cycle
    const bl = [b]; const p0 = pose(b, 0); const lx0 = b.hx - 0.05, lz0 = b.hz - 0.05;
    const c = Math.cos(p0.yaw), s0 = Math.sin(p0.yaw);
    const s = newPlayer(p0.x + lx0 * c - lz0 * s0, p0.y, p0.z + lx0 * s0 + lz0 * c, 0);
    let grounded = true, maxLocalErr = 0, maxSpeed = 0, px = s.x, pz = s.z, py = s.y;
    for (let t = 1; t <= 600; t++) {
      stepPlayer(s, { mx: 0, mz: 0, jump: false, sprint: false }, bl, [0], t);
      if (s.g !== 0) grounded = false;
      const p = pose(b, t), [lx, lz] = toLocal(p, s.x, s.z);
      // a rotor's stored yaw wraps by a half turn: its local frame may flip, the world spot must not jump
      const err = Math.min(Math.hypot(lx - lx0, lz - lz0), b.kind === 'rotor' ? Math.hypot(lx + lx0, lz + lz0) : Infinity);
      maxLocalErr = Math.max(maxLocalErr, err, Math.abs(s.y - p.y));
      maxSpeed = Math.max(maxSpeed, Math.hypot(s.x - px, s.z - pz, s.y - py) / dt); px = s.x; pz = s.z; py = s.y;
    }
    rows.push({ kind: `${b.kind} P=${b.P}`, grounded, maxLocalErrM: +maxLocalErr.toExponential(2), peakCarrySpeed: +maxSpeed.toFixed(2) });
    // peak carry speed bound: slider A * 1.5 / (P/4 beats); sinker D * 1.5 / ...; rotor (pi/2) * 1.5 / (P/4 beats) * radius
    const q = b.P * 0.625 / 4, r0 = Math.hypot(lx0, lz0);
    const bound = b.kind === 'slider' ? b.A * 1.5 / q : b.kind === 'sinker' ? b.D * 1.5 / q : (Math.PI / 2) * 1.5 / q * r0;
    rows[rows.length - 1].speedBound = +bound.toFixed(2);
    check(`carry: standing at the corner of a ${b.kind} (P=${b.P}) for a cycle keeps the local spot, no teleport`, grounded && maxLocalErr < 1e-9 && maxSpeed <= bound * 1.01, `peak carry speed ${maxSpeed.toFixed(2)} m/s (bound ${bound.toFixed(2)})`);
  }
  out.carry = rows;
  // Walking on a slider: the displacement relative to the block equals walking on still ground.
  const sl = kinds[1];
  const run = (blk) => { const bl = [blk]; const p0 = pose(blk, 0); const s = newPlayer(p0.x, p0.y, p0.z, 0);
    for (let t = 1; t <= 60; t++) stepPlayer(s, { mx: 0, mz: 1, jump: false, sprint: false }, bl, [0], t);
    const p = pose(blk, 60); return toLocal(p, s.x, s.z); };
  const onSlider = run(sl), onStill = run({ ...sl, kind: 'still' });
  check('walking on a moving slider: same displacement relative to the block as on still ground', near(onSlider[0], onStill[0], 1e-9) && near(onSlider[1], onStill[1], 1e-9),
    `${onSlider.map((v) => v.toFixed(4))}`);
  // Jumping off a slider mid-move: no inherited velocity.
  {
    const b = { ...kinds[0] }; const bl = [b]; const p0 = pose(b, 0); const s = newPlayer(p0.x, p0.y, p0.z, 0); let vAfter = null;
    for (let t = 1; t <= 40; t++) { stepPlayer(s, { mx: 0, mz: 0, jump: t === 20, sprint: false }, bl, [0], t); if (s.jumpedTick === t) vAfter = [s.vx, s.vy, s.vz]; }
    const pa = pose(b, 19), pb = pose(b, 20); const blockSpeed = Math.hypot(pb.x - pa.x, pb.z - pa.z) / dt;
    check('jumping off a moving slider inherits none of its velocity', vAfter && near(vAfter[0], 0, 1e-12) && near(vAfter[2], 0, 1e-12) && near(vAfter[1], V - gr * dt, 1e-12),
      `block moving at ${blockSpeed.toFixed(2)} m/s at take-off`);
  }
  // Breather: no carry, and a player at the outer edge loses support when it shrinks; the core holds.
  {
    const b = { id: 0, kind: 'breather', x: 0, y: 5, z: 0, hx: 1.5, hz: 1.5, yaw: 0, depth: 1.4, P: 4, o: 0 };
    const stand = (lx) => { const s = newPlayer(lx, 5, 0, 0); let lost = -1;
      for (let t = 1; t <= 600 && lost < 0; t++) { stepPlayer(s, { mx: 0, mz: 0, jump: false, sprint: false }, [b], [0], t); if (s.g < 0) lost = t; } return lost; };
    const edge = stand(1.6), core = stand(0.5);   // core half 0.3 (breatherCore 0.2) + 0.25 ledge forgiveness
    check('breather: edge stander drops when it shrinks, core stander never does', edge > 0 && core < 0, `edge lost support at tick ${edge} (${(edge * MS).toFixed(0)} ms into the shrink)`);
  }
  // Rotor tip: radius from the centre is preserved through the turn.
  {
    const b = kinds[3]; const p0 = pose(b, 0); const s = newPlayer(p0.x + 2.0 * -Math.sin(p0.yaw), p0.y, p0.z + 2.0 * Math.cos(p0.yaw), 0);
    let rErr = 0; for (let t = 1; t <= 600; t++) { stepPlayer(s, { mx: 0, mz: 0, jump: false, sprint: false }, [b], [0], t); rErr = Math.max(rErr, Math.abs(Math.hypot(s.x - b.x, s.z - b.z) - 2.0)); }
    check('rotor: a player 2 m out on the plank stays 2 m from the pivot', rErr < 1e-9 && s.g === 0, rErr.toExponential(2));
  }
}

console.log('\nMEASUREMENTS ' + JSON.stringify(out, null, 1));
done();
