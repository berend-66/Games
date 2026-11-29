// node tests/verify-solver.js
// Jump solver verification.
//  A. Static gaps: the solver's largest robust gap against (1) a continuous closed form per bot
//     variant and (2) an independent reference model of the bot and the landing rule written in
//     this file from DESIGN.md 2.2 / 9.2 (it does not call stepPlayer or the bot).
//  B. Moving destinations whose centre stays put (sinker, breather): the reference model's flight
//     paths plus the analytic block pose predict, slot by slot, which take-off times work; compared
//     with the solver's sweep.
//  C. Sub-slot integrity for every kind (slider, sinker, breather, rotor, moving source): the
//     solver samples every 6 ticks (50 ms); here every tick of the cycle is tried, to show that a
//     window it reports has no holes between its samples and how long it really is.
import { check, done } from './_t.js';
import { CFG } from '../src/config.js';
import { pose } from '../src/core/blocks.js';
import { jumpWindow, robustAt, FULL_WINDOW } from '../src/core/solver.js';
import { POLICIES, VARIANTS } from '../src/core/bot.js';

const C = CFG.player, SV = CFG.solver, dt = C.dt;
const out = {};

// ------------------------------------------------------------ the reference model
// One bot attempt, sprint policy with a full hold, from rest on the centre of a still block A,
// aiming at the (fixed) centre of B. Returns the per-tick states after each step, ignoring B.
function refPath(A, Bc, variant, n = 260) {
  const lat = variant === 'left' ? SV.aimOffset : variant === 'right' ? -SV.aimOffset : 0;
  const margin = variant === 'early' ? SV.earlyMargin : SV.nominalMargin;
  let x = A.x, z = A.z, y = A.y, vx = 0, vz = 0, vy = 0, grounded = true, coy = 0, buf = 0, prevJump = true, cut = false;
  let jumped = false, trig = false, lost = 0;
  const path = [];
  for (let k = 1; k <= n; k++) {
    // controller (reads the state after the previous tick)
    let tx = Bc.x, tz = Bc.z;
    if (lat) { const ddx = Bc.x - x, ddz = Bc.z - z, dd = Math.hypot(ddx, ddz) || 1; tx += (-ddz / dd) * lat; tz += (ddx / dd) * lat; }
    const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz) || 1e-9;
    let wx = dx / d, wz = dz / d;
    if (grounded && !jumped) {
      if (variant !== 'late' && (Math.abs(x - A.x) > A.hx - margin || Math.abs(z - A.z) > A.hz - margin)) trig = true;
    } else if (!grounded) {
      if (!jumped && variant === 'late') { lost++; if (lost >= SV.lateTicks) trig = true; } else if (!jumped) trig = true;
      const sp = Math.hypot(vx, vz);
      if (d < sp * SV.brakeTime + SV.brakeSlack) { if (sp > 0.5) { wx = -vx / sp; wz = -vz / sp; } else { wx = 0; wz = 0; } }
    }
    const jump = trig;                                     // full hold
    // physics (DESIGN.md 2.2)
    const max = C.sprintSpeed, wish = wx !== 0 || wz !== 0;
    const rate = grounded ? (wish ? C.groundAccel : C.groundFriction) : (wish ? C.airAccel : 0);
    const ex = wx * max - vx, ez = wz * max - vz, e = Math.hypot(ex, ez);
    if (e > 1e-9) { const f = Math.min(1, rate * dt / e); vx += ex * f; vz += ez * f; }
    if (jump && !prevJump) buf = C.jumpBufferTicks;
    prevJump = jump;
    if (buf > 0 && (grounded || coy > 0)) { vy = C.jumpVelocity; grounded = false; coy = 0; buf = 0; cut = false; jumped = true; }
    if (buf > 0) buf--;
    const prevY = y;
    if (!grounded) {
      if (coy > 0) coy--;
      if (vy > 0 && !jump) cut = true;
      const g = vy > 0 ? (cut ? C.gravityCut : C.gravityRise) : C.gravityFall;
      vy = Math.max(-C.terminalFall, vy - g * dt); y += vy * dt;
    }
    x += vx * dt; z += vz * dt;
    if (grounded && (Math.abs(x - A.x) > A.hx + C.ledgeForgive || Math.abs(z - A.z) > A.hz + C.ledgeForgive)) { grounded = false; coy = C.coyoteTicks; }
    if (!grounded && y < A.y && y + C.height > A.y - A.depth) {    // side push-out from A (axis-aligned A)
      const pxe = A.hx + C.radius - Math.abs(x - A.x), pze = A.hz + C.radius - Math.abs(z - A.z);
      if (pxe > 0 && pze > 0) { if (pxe < pze) x = A.x + Math.sign(x - A.x) * (A.hx + C.radius); else z = A.z + Math.sign(z - A.z) * (A.hz + C.radius); }
    }
    path.push({ x, y, z, vx, vz, vy, prevY, grounded, jumped });
  }
  return path;
}
// Landing rule against B for one tick (the shipped rule; DESIGN.md 2.2 plus the side toe catch).
// Returns 'land', 'push' (body against the side: a fail for the bot) or null.
function landRule(st, P, PP) {
  const c = Math.cos(P.yaw), s = Math.sin(P.yaw);
  const ddx = st.x - P.x, ddz = st.z - P.z, lx = ddx * c + ddz * s, lz = -ddx * s + ddz * c;
  const inLand = Math.abs(lx) <= P.hx + C.ledgeForgive && Math.abs(lz) <= P.hz + C.ledgeForgive;
  const crossed = st.prevY >= PP.y - 0.02 && st.y <= P.y, toe = st.y < P.y && st.y > P.y - C.toeCatch;
  let touching = toe && !inLand && Math.abs(lx) <= P.hx + C.radius && Math.abs(lz) <= P.hz + C.radius;
  if (touching) {
    const vlx = st.vx * c + st.vz * s, vlz = -st.vx * s + st.vz * c;
    if (Math.abs(lx) > P.hx + C.ledgeForgive && !(vlx * lx < 0)) touching = false;
    if (Math.abs(lz) > P.hz + C.ledgeForgive && !(vlz * lz < 0)) touching = false;
  }
  if (st.vy <= 0.01 && ((inLand && (crossed || toe)) || touching)) return 'land';
  if (st.y < P.y && st.y + C.height > P.y - P.depth && Math.abs(lx) < P.hx + C.radius && Math.abs(lz) < P.hz + C.radius) return 'push';
  return null;
}
// Does a path launched at t0 land on B? (B may move; its centre must not, for the path to be valid.)
function refLands(path, B, t0) {
  const lowB = B.y - (B.D || 0);
  for (let k = 0; k < path.length; k++) {
    const st = path[k], t = t0 + k + 1;
    const r = landRule(st, pose(B, t), pose(B, t - 1));
    if (r === 'land') return true;
    if (r === 'push') return false;
    if (st.jumped && st.vy < 0 && !st.grounded && st.y < lowB - 1.0) return false;     // the bot gives up only after jumping
  }
  return false;
}

// ------------------------------------------------------------ A. static gaps
const A0 = { id: 0, kind: 'still', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4 };
const Bblk = (gap, rise, hb) => ({ id: 1, kind: 'still', x: 1.1 + hb + gap, y: rise, z: 0, hx: hb, hz: hb, yaw: 0, depth: 1.4 });
// Largest gap that still lands, scanning down from 6.5 m (policy 0 = sprint, full hold, as in the closed form).
function solverMaxGap(rise, hb, variants) {
  for (let i = 650; i >= 50; i--) {
    const g = i / 100, bl = [A0, Bblk(g, rise, hb)];
    if (variants.every((v) => robustAtVariant(bl, v))) return g;
  }
  return 0;
}
import { attempt } from '../src/core/bot.js';
function robustAtVariant(bl, v) { return attempt(bl, 0, 1, 0, POLICIES[0], v, [0, 1]).ok; }
function refMaxGap(rise, hb, variants) {
  for (let i = 650; i >= 50; i--) {
    const g = i / 100, B = Bblk(g, rise, hb);
    if (variants.every((v) => refLands(refPath(A0, B, v), B, 0))) return g;
  }
  return 0;
}
// Continuous closed form: the body must reach B's side (centre within radius of its edge) no later
// than the moment the feet are toeCatch below B's top, so
//   gap = v * T(rise - toeCatch) + radius - (hx - x_takeoff),   T(h) = V/g_rise + sqrt(2 (H - h) / g_fall)
// with take-off x_takeoff = hx - 0.08 (nominal), hx - 0.45 (early), hx + 0.25 + 4 ticks of run, from 2.7 cm lower (late).
const V = C.jumpVelocity, H = V * V / (2 * C.gravityRise);
const T = (h) => V / C.gravityRise + Math.sqrt(Math.max(0, 2 * (H - h) / C.gravityFall));
function closedGap(rise, variant) {
  const v = C.sprintSpeed, hx = 1.1;
  if (variant === 'late') { const drop = 0.5 * C.gravityFall * (4 * dt) ** 2; return v * T(rise - C.toeCatch + drop) + C.radius - (hx - (hx + C.ledgeForgive + 4 * v * dt)); }
  const m = variant === 'early' ? SV.earlyMargin : SV.nominalMargin;
  return v * T(rise - C.toeCatch) + C.radius - m;
}
{
  const rows = [];
  let refAgree = true, closedAgree = true;
  for (const rise of [0, 0.4, 0.8, 1.0, 1.2]) {
    const row = { rise };
    for (const v of VARIANTS) {
      const s = solverMaxGap(rise, 1.1, [v]), r = refMaxGap(rise, 1.1, [v]);
      const cf = v === 'left' || v === 'right' ? null : closedGap(rise, v);
      row[v] = { solver: +s.toFixed(2), reference: +r.toFixed(2), closedForm: cf == null ? null : +cf.toFixed(2) };
      if (Math.abs(s - r) > 0.0101) refAgree = false;
      if (cf != null && Math.abs(s - cf) > 0.08) closedAgree = false;
    }
    const robustSolver = Math.min(...VARIANTS.map((v) => row[v].solver));
    // the solver's own robust measure (all five variants, best policy)
    let jw = 0; for (let g = 0.5; g < 7; g += 0.01) { if (jumpWindow([A0, Bblk(g, rise, 1.1)], 0, 1, [0, 1]).w > 0) jw = g; else if (jw) break; }
    row.robust = { minOverVariants: +robustSolver.toFixed(2), jumpWindow: +jw.toFixed(2), binding: VARIANTS.filter((v) => row[v].solver === robustSolver).join('/') };
    rows.push(row);
  }
  check('A. per-variant reach: solver equals the independent reference model (to 1 cm)', refAgree);
  check('A. per-variant reach: solver within 8 cm of the continuous closed form (nominal, early, late)', closedAgree);
  check('A. robust reach (jumpWindow > 0) equals the minimum over the five variants', rows.every((r) => Math.abs(r.robust.jumpWindow - r.robust.minOverVariants) < 0.0101));
  // The generator sizes gaps as a fraction of CFG.tower.reach; it must match this measurement.
  const [r0, r1] = CFG.tower.reach;
  check('A. CFG.tower.reach matches the measured robust reach (within 6 cm) and reach - 0.1 (the largest gap the generator lays) stays below it',
    rows.every((r) => Math.abs(r0 - r1 * r.rise - r.robust.jumpWindow) <= 0.06 && r0 - r1 * r.rise - 0.1 < r.robust.jumpWindow),
    rows.map((r) => `${r.rise}: cfg ${(r0 - r1 * r.rise).toFixed(2)} vs ${r.robust.jumpWindow}`).join(', '));
  for (const r of rows) console.log(`   rise ${r.rise}: ` + VARIANTS.map((v) => `${v} ${r[v].solver}/${r[v].reference}/${r[v].closedForm ?? '-'}`).join('  ') + `  -> robust ${r.robust.jumpWindow} (${r.robust.binding})`);
  out.staticReach = rows;
  // Destination size barely matters for reach (the near edge is what counts).
  const sizes = [0.8, 1.1, 1.4].map((hb) => { let g = 0; for (let x = 0.5; x < 7; x += 0.01) { const b = { ...Bblk(x, 0.6, hb) }; if (jumpWindow([A0, b], 0, 1, [0, 1]).w > 0) g = x; else if (g) break; } return +g.toFixed(2); });
  out.reachBySize = { rise: 0.6, halfExtents: [0.8, 1.1, 1.4], gaps: sizes };
  check('A. robust reach at rise 0.6 is the same for destination half extents 0.8 / 1.1 / 1.4 (+-5 cm)', Math.max(...sizes) - Math.min(...sizes) <= 0.05, sizes.join(' / '));
}

// ------------------------------------------------------------ B. moving destination, fixed centre
function slotCompare(name, B, expectPartial = true) {
  const bl = [A0, B];
  const paths = Object.fromEntries(VARIANTS.map((v) => [v, refPath(A0, B, v)]));
  const pred = new Uint8Array(600), sol = new Uint8Array(600);
  for (let t0 = 0; t0 < 600; t0++) pred[t0] = VARIANTS.every((v) => refLands(paths[v], B, t0)) ? 1 : 0;
  for (let t0 = 0; t0 < 600; t0++) sol[t0] = robustAt(bl, 0, 1, t0, POLICIES[0], [0, 1]) ? 1 : 0;
  let agreeTicks = 0, agreeSlots = 0;
  for (let t = 0; t < 600; t++) if (pred[t] === sol[t]) agreeTicks++;
  for (let k = 0; k < 100; k++) if (pred[6 * k] === sol[6 * k]) agreeSlots++;
  const run = (g, step) => { const n = g.length / step; let best = 0, cur = 0, all = 0; for (let i = 0; i < n; i++) all += g[i * step]; if (all === n) return n * step; for (let i = 0; i < 2 * n; i++) { if (g[(i % n) * step]) { cur++; best = Math.max(best, cur); } else cur = 0; } return Math.min(best, n) * step; };
  const ms = (ticks) => Math.round(ticks * 1000 / 120);
  const jw = jumpWindow(bl, 0, 1, [0, 1]);
  const row = { name, predictedMs: ms(run(pred, 1)), solverTickMs: ms(run(sol, 1)), solverSweepMs: jw.w, agreeTicksPct: +(agreeTicks / 6).toFixed(1), agreeSlots };
  check(`B. ${name}: reference model and solver agree on every take-off slot`, agreeSlots === 100 && (!expectPartial || (jw.w > 0 && jw.w < FULL_WINDOW)), JSON.stringify(row));
  return row;
}
{
  const rows = [];
  // A gap that is too long at the base height but fine when the sinker is down: the window is the
  // part of the cycle in which the top is low enough at the moment of landing.
  rows.push(slotCompare('sinker P=4 D=1.2, rise 0.9, gap 4.0', { id: 1, kind: 'sinker', x: 1.1 + 1.0 + 4.0, y: 0.9, z: 0, hx: 1.0, hz: 1.0, yaw: 0, depth: 1.4, P: 4, o: 0, D: 1.2 }));
  rows.push(slotCompare('sinker P=2 D=1.6, rise 1.1, gap 3.9', { id: 1, kind: 'sinker', x: 1.1 + 1.0 + 3.9, y: 1.1, z: 0, hx: 1.0, hz: 1.0, yaw: 0, depth: 1.4, P: 2, o: 1, D: 1.6 }));
  rows.push(slotCompare('sinker P=8 D=0.8, rise 0.6, gap 3.0', { id: 1, kind: 'sinker', x: 1.1 + 1.0 + 3.0, y: 0.6, z: 0, hx: 1.0, hz: 1.0, yaw: 0, depth: 1.4, P: 8, o: 3, D: 0.8 }, false));
  // A breather far enough away that only its big phase can be reached.
  rows.push(slotCompare('breather P=8, rise 0.3, centre 6.2 m away', { id: 1, kind: 'breather', x: 6.2, y: 0.3, z: 0, hx: 1.5, hz: 1.5, yaw: 0, depth: 1.4, P: 8, o: 0 }));
  rows.push(slotCompare('breather P=4, rise 0.0, centre 6.4 m away', { id: 1, kind: 'breather', x: 6.4, y: 0.0, z: 0, hx: 1.5, hz: 1.5, yaw: 0.5, depth: 1.4, P: 4, o: 2 }));
  out.movingFixedCentre = rows;
}

// ------------------------------------------------------------ C. sub-slot integrity
function integrity(name, bl, ia = 0, ib = 1) {
  const idxs = [0, 1];
  const jw = jumpWindow(bl, ia, ib, idxs);
  const P = POLICIES[jw.policy];
  const tick = new Uint8Array(600);
  for (let t0 = 0; t0 < 600; t0++) tick[t0] = robustAt(bl, ia, ib, t0, P, idxs) ? 1 : 0;
  // ticks strictly between two good samples of the solver that fail at tick resolution
  let holes = 0, inside = 0;
  for (let k = 0; k < 100; k++) {
    const g0 = jw.good ? jw.good[k] : 1, g1 = jw.good ? jw.good[(k + 1) % 100] : 1;
    if (g0 && g1) for (let j = 1; j < 6; j++) { inside++; if (!tick[(6 * k + j) % 600]) holes++; }
  }
  let best = 0, cur = 0, all = 0; for (let i = 0; i < 600; i++) all += tick[i];
  if (all === 600) best = 600; else for (let i = 0; i < 1200; i++) { if (tick[i % 600]) { cur++; best = Math.max(best, cur); } else cur = 0; }
  const row = { name, sweepMs: jw.w, tickWindowMs: Math.round(Math.min(best, 600) * 1000 / 120), holes, ticksChecked: inside };
  return row;
}
{
  const S = (o) => ({ id: 1, y: 0.5, z: 0, hx: 1.0, hz: 1.0, yaw: 0, depth: 1.4, ...o });
  const cases = [
    ['slider across P=8 A=5', [A0, S({ kind: 'slider', x: 5.9, P: 8, o: 0, ax: 0, az: 1, A: 5 })]],
    ['slider along P=4 A=3 (toward/away)', [A0, S({ kind: 'slider', x: 5.6, P: 4, o: 1, ax: 1, az: 0, A: 3 })]],
    ['slider diagonal P=8 A=5', [A0, S({ kind: 'slider', x: 5.2, P: 8, o: 2.5, ax: 0.6, az: 0.8, A: 5 })]],
    ['sinker P=2 D=1.6', [A0, S({ kind: 'sinker', x: 5.9, y: 1.1, P: 2, o: 0, D: 1.6 })]],
    ['breather P=8', [A0, S({ kind: 'breather', x: 6.3, y: 0.3, hx: 1.5, hz: 1.5, P: 8, o: 0 })]],
    ['rotor P=2, reachable only end-on', [A0, S({ kind: 'rotor', x: 6.2, hx: 0.7, hz: 2.3, yaw: 0, P: 2, o: 0 })]],
    ['rotor P=4, 1 m off axis', [A0, S({ kind: 'rotor', x: 6.1, z: 1.0, hx: 0.7, hz: 2.3, yaw: 0.3, P: 4, o: 1 })]],
    ['from a slider onto a still block', [{ id: 0, kind: 'slider', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4, P: 4, o: 0, ax: 1, az: 0, A: 2.5 }, S({ kind: 'still', x: 6.6 })]],
    ['from a rotor onto a still block', [{ id: 0, kind: 'rotor', x: 0, y: 0, z: 0, hx: 0.7, hz: 2.3, yaw: 0, depth: 1.4, P: 2, o: 0 }, S({ kind: 'still', x: 7.3 })]],
    ['from a sinker onto a still block', [{ id: 0, kind: 'sinker', x: 0, y: 0, z: 0, hx: 1.1, hz: 1.1, yaw: 0, depth: 1.4, P: 4, o: 0, D: 1.2 }, S({ kind: 'still', x: 5.6, y: 0.3 })]],
  ];
  const rows = cases.map(([n, bl]) => integrity(n, bl));
  for (const r of rows) console.log(`   ${r.name}: sweep ${r.sweepMs} ms, tick-resolution window ${r.tickWindowMs} ms, ${r.holes} failing ticks of ${r.ticksChecked} between good samples`);
  const holes = rows.reduce((a, r) => a + r.holes, 0), checked = rows.reduce((a, r) => a + r.ticksChecked, 0);
  check('C. between any two good 50 ms samples, every intermediate take-off tick also works (all kinds)', holes === 0, `${holes} of ${checked}`);
  check('C. the reported window never exceeds the tick-resolution window by more than one sample', rows.every((r) => r.sweepMs <= r.tickWindowMs + 50));
  check('C. every case has a partial window (a real timing test)', rows.every((r) => r.sweepMs > 0 && r.sweepMs < FULL_WINDOW), rows.map((r) => r.sweepMs).join(','));
  out.subSlot = rows;
}
console.log('\nMEASUREMENTS ' + JSON.stringify(out));
done();
