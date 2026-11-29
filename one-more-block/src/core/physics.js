// The one and only player physics step (DESIGN.md 2.2). Used by the game, the jump solver,
// the tower prover and the tests. Fixed step of CFG.player.dt; everything is deterministic.

import { CFG } from '../config.js';
import { pose, toLocal, toWorld } from './blocks.js';

const C = CFG.player;
const P0 = {}, P1 = {}, PP = {}, PW = {};

export function newPlayer(x, y, z, groundIndex = -1) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, g: groundIndex, coy: 0, buf: 0, prevJump: false, cut: false,
    jumpedTick: -1, landed: -1, impactVy: 0,
  };
}

export function stepPlayer(s, inp, blocks, idxs, t) {       // s mutated in place
  s.landed = -1;
  if (s.g >= 0) {                                    // 1. carry by the block we stand on
    const b = blocks[s.g], p0 = pose(b, t - 1, P0), p1 = pose(b, t, P1);
    if (b.kind !== 'breather') {                     // breather scales about its centre: no carry
      // A rotor's yaw is stored mod a half turn (blocks.js), so it drops by pi at some period
      // boundaries. The plank looks the same, but carrying through that jump would mirror the player
      // across the pivot; carry with the true (small) rotation of this tick instead.
      let pc = p1;
      if (b.kind === 'rotor') {
        const k = Math.round((p1.yaw - p0.yaw) / Math.PI);
        if (k !== 0) { PW.x = p1.x; PW.y = p1.y; PW.z = p1.z; PW.yaw = p1.yaw - k * Math.PI; pc = PW; }
      }
      const [lx, lz] = toLocal(p0, s.x, s.z);
      [s.x, s.z] = toWorld(pc, lx, lz);              // translation and rotation carry; camera yaw is NOT rotated
    }
    s.y = p1.y; s.vy = 0;
  }
  const max = inp.sprint ? C.sprintSpeed : C.walkSpeed;   // 2. horizontal
  const wish = (inp.mx !== 0 || inp.mz !== 0);
  const rate = s.g >= 0 ? (wish ? C.groundAccel : C.groundFriction) : (wish ? C.airAccel : 0);
  const dx = inp.mx * max - s.vx, dz = inp.mz * max - s.vz, d = Math.hypot(dx, dz);
  if (d > 1e-9) { const k = Math.min(1, rate * C.dt / d); s.vx += dx * k; s.vz += dz * k; }
  if (inp.jump && !s.prevJump) s.buf = C.jumpBufferTicks;  // 3. jump: buffer, coyote
  s.prevJump = !!inp.jump;
  if (s.buf > 0 && (s.g >= 0 || s.coy > 0)) {
    s.vy = C.jumpVelocity; s.g = -1; s.coy = 0; s.buf = 0; s.cut = false; s.jumpedTick = t;
  }
  if (s.buf > 0) s.buf--;
  const prevY = s.y;
  if (s.g < 0) {                                     // 4. gravity
    if (s.coy > 0) s.coy--;
    if (s.vy > 0 && !inp.jump) s.cut = true;         // once cut, stays cut for this rise
    const g = s.vy > 0 ? (s.cut ? C.gravityCut : C.gravityRise) : C.gravityFall;
    s.vy = Math.max(-C.terminalFall, s.vy - g * C.dt);
    s.y += s.vy * C.dt;
  }
  s.x += s.vx * C.dt; s.z += s.vz * C.dt;            // 5. integrate
  if (s.g >= 0) {                                    // 6. still supported?
    const p = pose(blocks[s.g], t, P1), [lx, lz] = toLocal(p, s.x, s.z);
    if (Math.abs(lx) > p.hx + C.ledgeForgive || Math.abs(lz) > p.hz + C.ledgeForgive) { s.g = -1; s.coy = C.coyoteTicks; }
  }
  if (s.g < 0) for (const i of idxs) {               // 7. collide
    const b = blocks[i], p = pose(b, t, P1), pp = pose(b, t - 1, PP), [lx, lz] = toLocal(p, s.x, s.z);
    const inLand = Math.abs(lx) <= p.hx + C.ledgeForgive && Math.abs(lz) <= p.hz + C.ledgeForgive;
    const crossed = prevY >= pp.y - 0.02 && s.y <= p.y;          // feet crossed the top this tick
    const toe = s.y < p.y && s.y > p.y - C.toeCatch;             // generous toe catch
    // The toe catch also takes a falling body that has just touched the side (centre within radius of
    // the footprint, which is wider than ledgeForgive): without this the side push-out below won
    // and the toe catch almost never worked for arrivals from the side (tests/VERIFY.md).
    // Only for a body moving in toward the block, so walking off an edge never snaps you back.
    let touching = toe && !inLand && Math.abs(lx) <= p.hx + C.radius && Math.abs(lz) <= p.hz + C.radius;
    if (touching) {
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw), vlx = s.vx * c + s.vz * sn, vlz = -s.vx * sn + s.vz * c;
      if (Math.abs(lx) > p.hx + C.ledgeForgive && !(vlx * lx < 0)) touching = false;
      if (Math.abs(lz) > p.hz + C.ledgeForgive && !(vlz * lz < 0)) touching = false;
    }
    // A top that moved UP this tick (a rising sinker) can overtake feet that are still rising more
    // slowly, e.g. just after a jump off it. Catch those too whatever the sign of vy: otherwise the
    // body ends up inside the block and the side push-out below throws it off the edge.
    const rising = p.y > pp.y + 1e-9;
    if ((s.vy <= 0.01 || (rising && inLand)) && ((inLand && (crossed || toe)) || touching)) {
      if (!inLand) {                                              // step in onto the supported area
        const cx = Math.max(-p.hx - C.ledgeForgive, Math.min(p.hx + C.ledgeForgive, lx));
        const cz = Math.max(-p.hz - C.ledgeForgive, Math.min(p.hz + C.ledgeForgive, lz));
        [s.x, s.z] = toWorld(p, cx, cz);
      }
      s.impactVy = s.vy; s.y = p.y; s.vy = 0; s.g = i; s.landed = i; s.coy = 0; break;
    }
    const bottom = p.y - p.depth;
    if (s.y < p.y && s.y + C.height > bottom) {
      const ex = p.hx + C.radius - Math.abs(lx), ez = p.hz + C.radius - Math.abs(lz);
      if (ex > 0 && ez > 0) {
        if (prevY + C.height <= bottom + 0.05 && s.vy > 0) { s.y = bottom - C.height; s.vy = 0; }   // head bump
        else {                                                    // side push-out along least penetration
          const c = Math.cos(p.yaw), sn = Math.sin(p.yaw); let nlx = lx, nlz = lz, nx, nz;
          if (ex < ez) { const sg = Math.sign(lx) || 1; nlx = sg * (p.hx + C.radius); nx = c * sg; nz = sn * sg; }
          else         { const sg = Math.sign(lz) || 1; nlz = sg * (p.hz + C.radius); nx = -sn * sg; nz = c * sg; }
          const vn = s.vx * nx + s.vz * nz; if (vn < 0) { s.vx -= vn * nx; s.vz -= vn * nz; }
          [s.x, s.z] = toWorld(p, nlx, nlz);
        }
      }
    }
  }
}

// Blocks a player at (x, y, z) could touch soon: base centre within h metres horizontally
// (plus the block's own swept size) and v metres vertically. Shared by the game and the prover.
export function nearBlocks(blocks, x, y, z, h = CFG.world.nearH, v = CFG.world.nearV, limit = blocks.length) {
  const out = [];
  for (let i = 0; i < limit; i++) {
    const b = blocks[i];
    const r = Math.hypot(b.hx, b.hz) + (b.A || 0) / 2;
    if (Math.hypot(b.x - x, b.z - z) <= h + r && Math.abs(b.y - y) <= v + (b.D || 0)) out.push(i);
  }
  return out;
}
