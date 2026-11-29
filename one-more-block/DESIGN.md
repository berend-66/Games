# ONE MORE BLOCK — Design and Technical Approach

Status: design complete, numbers validated by throwaway Node simulations (see section 12). Nothing is built yet. The executor builds everything in `one-more-block/` from this document. Where this document gives a number, use that number; where it gives code, port it literally.

Units: metres, seconds, radians. Y is up. One physics tick = 1/120 s. One beat = 75 ticks = 0.625 s (96 BPM). The world's motion repeats every 8 beats = 600 ticks = 5.000 s ("the cycle").

---

## 1. Player experience

### 1.1 Goal

You are alone at dusk on a tower of dark floating monoliths above orange dunes, and the tower is a musical instrument. A full jump lasts one beat (617 ms of air against a 625 ms beat), so if you leave on the beat you land on the beat, and every block you land on plays its own note of the tower's melody. A clean climb plays the tune in time. A sloppy climb plays it haltingly. The player should feel three things, in this order:

1. "The jump is mine." The controller forgives late presses, early presses and toe-landings, so failures feel like misjudgement and never like the game eating an input.
2. "I can hear when to go." Moving blocks act on beats, each with its own sound, so timing can be learned with eyes half shut.
3. "Do I bank, or do I go on?" Rest platforms are a side step off the route, never in the way. Stopping banks your points and resets your multiplier. Skipping one keeps the multiplier growing and puts everything since the last bank at risk.

And once, at the very top: "This block is mine." You add one block to the tower, sign it, and every later climb of that tower has to cross it.

### 1.2 The first five minutes

- 0:00 Title screen. The sky, dunes and tower are already rendering behind the title, with the camera slowly orbiting. One large button: CLIMB TODAY'S TOWER. Smaller: RANDOM TOWER, HOW TO PLAY, settings cog. Clicking any button is the user gesture that starts audio.
- 0:03 "Raising the tower" progress bar (generation plus proof, about 3 s on a laptop the first time, instant from cache after). The pad chord fades in.
- 0:08 The player stands on the Start platform (amber seams). Hint line at the bottom: "Click to look. WASD to move. SPACE to jump - hold for height." A soft tick marks every beat; the Needle (a thin beam of light through the tower's axis) pulses with it.
- 0:15 Section 1: six Still blocks, small gaps (1.2 to 1.6 m), low rises. Each landing plays a note. First multiplier readout appears: "+210 x1.75". Hint: "SHIFT to sprint for long gaps."
- 0:45 First junction. An amber Rest platform sits one easy hop toward the Needle. Hint: "Rest platforms bank your points and save your place. Skipping one keeps your multiplier." Most first-time players bank: toast "BANKED +1,340".
- 1:00 Section 2 introduces Sliders. The first one is slow and is always preceded by a Still block to watch it from. Its swoosh marks the beat on which it moves.
- 2:00 First fall, probably. Half-second fade, respawn on the last touched checkpoint, toast "FELL - lost 480". The dusk bar at the top has visibly moved; the sun is lower.
- 3:00 Section 3, Sinkers. The player has by now landed "on beat" at least once by accident: the note plays with a harmony and "ON BEAT +2" flashes. Hint (once): "A full jump lasts one beat. Leave on the tick, land on the tick."
- 5:00 A typical first run is in section 3 or 4 with about half of dusk left. A first-day player usually runs out of light around section 4 or 5 ("Night fell at 24.6 m"), sees best height, and restarts with one button. A first summit normally takes a few attempts; the block-placing reward is deliberately earned.

---

## 2. Rules (complete)

### 2.1 Clock and determinism

- All game rules live in pure modules that take explicit state and input and never touch DOM, `Date`, `performance`, `Math.random` or audio.
- `tick` is an integer. Fixed step `DT = 1/120`. The shell accumulates real time (frame delta clamped to 0.1 s, at most 12 steps per frame) and calls the pure step function.
- Block motion is an analytic function of `tick` only (section 2.4). It never depends on the player. The world clock keeps running through falls and respawns; it is paused only by the pause menu and by the tab being hidden.
- All randomness uses `mulberry32` seeded from a 32-bit integer. Strings are hashed with FNV-1a 32-bit. Sub-streams: `rng(hash32(seed + ":" + label))` with labels `"layout"`, `"melody"`.

### 2.2 Player controller

All numbers live in `src/config.js` under `CFG.player` (section 8.2). Validated values:

| Name | Value | Note |
|---|---|---|
| `dt` | 1/120 s | fixed step |
| `walkSpeed` | 5.0 m/s | |
| `sprintSpeed` | 7.0 m/s | |
| `groundAccel` | 55 m/s² | 0 to sprint in 16 ticks (133 ms), 0.52 m |
| `groundFriction` | 45 m/s² | used when there is no move input; sprint to stop in 0.52 m |
| `airAccel` | 18 m/s² | air control, only when there is move input |
| air friction | 0 | no input in the air keeps horizontal velocity |
| `jumpVelocity` | 9.0 m/s | |
| `gravityRise` | 26 m/s² | rising, jump held |
| `gravityCut` | 65 m/s² | rising, jump released (variable height) |
| `gravityFall` | 39 m/s² | falling (1.5x rise: faster fall than rise) |
| `terminalFall` | 28 m/s | |
| `coyoteTicks` | 12 (100 ms) | |
| `jumpBufferTicks` | 14 (117 ms) | |
| `radius` | 0.30 m | player is a vertical cylinder |
| `height` | 1.70 m | |
| `eyeHeight` | 1.55 m | |
| `ledgeForgive` | 0.25 m | supported while centre is within footprint grown by this |
| `toeCatch` | 0.35 m | falling feet up to this far below a top snap onto it |

Measured results of these numbers (section 12): full-hold jump apex 1.52 m, air time 617 ms (74 ticks), flat distance 4.38 m at sprint and 3.13 m at walk. A 1-tick tap gives apex 0.63 m and 2.22 m at sprint. A 100 ms hold gives 1.05 m and 3.03 m.

Movement rule ("move toward"): the wish vector is the input direction rotated by camera yaw, normalised, times `sprintSpeed` if sprint is held, else `walkSpeed`. Each tick the horizontal velocity moves toward the wish vector by at most `rate * dt`, where rate is `groundAccel` (grounded, input), `groundFriction` (grounded, no input), `airAccel` (airborne, input) or 0 (airborne, no input).

Leaving a moving block: the player keeps only their own velocity. Block velocity is never inherited, horizontally or vertically. This is deliberate: what you see is what the solver proved, and a Slider cannot fling you.

Reference step function. Port this literally into `src/core/physics.js`; the solver's numbers were measured with exactly this code. `blocks` is the tower's block array, `idxs` the indices to collide with, `t` the new tick, `pose(b, t)` is section 2.4.

```js
function stepPlayer(s, inp, blocks, idxs, t) {       // s mutated in place
  s.landed = -1;
  if (s.g >= 0) {                                    // 1. carry by the block we stand on
    const b = blocks[s.g], p0 = pose(b, t - 1), p1 = pose(b, t);
    if (b.kind !== 'breather') {                     // breather scales about its centre: no carry
      const [lx, lz] = toLocal(p0, s.x, s.z);
      [s.x, s.z] = toWorld(p1, lx, lz);              // translation and rotation carry; camera yaw is NOT rotated
    }
    s.y = p1.y; s.vy = 0;
  }
  const max = inp.sprint ? C.sprintSpeed : C.walkSpeed;   // 2. horizontal
  const wish = (inp.mx !== 0 || inp.mz !== 0);
  const rate = s.g >= 0 ? (wish ? C.groundAccel : C.groundFriction) : (wish ? C.airAccel : 0);
  const dx = inp.mx * max - s.vx, dz = inp.mz * max - s.vz, d = Math.hypot(dx, dz);
  if (d > 1e-9) { const k = Math.min(1, rate * C.dt / d); s.vx += dx * k; s.vz += dz * k; }
  if (inp.jump && !s.prevJump) s.buf = C.jumpBufferTicks;  // 3. jump: buffer, coyote
  s.prevJump = inp.jump;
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
    const p = pose(blocks[s.g], t), [lx, lz] = toLocal(p, s.x, s.z);
    if (Math.abs(lx) > p.hx + C.ledgeForgive || Math.abs(lz) > p.hz + C.ledgeForgive) { s.g = -1; s.coy = C.coyoteTicks; }
  }
  if (s.g < 0) for (const i of idxs) {               // 7. collide
    const b = blocks[i], p = pose(b, t), pp = pose(b, t - 1), [lx, lz] = toLocal(p, s.x, s.z);
    const inLand = Math.abs(lx) <= p.hx + C.ledgeForgive && Math.abs(lz) <= p.hz + C.ledgeForgive;
    const crossed = prevY >= pp.y - 0.02 && s.y <= p.y;          // feet crossed the top this tick
    const toe = s.y < p.y && s.y > p.y - C.toeCatch;             // generous toe catch
    if (inLand && s.vy <= 0.01 && (crossed || toe)) {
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
// toLocal(p,x,z): rotate (x-p.x, z-p.z) by -p.yaw.  toWorld(p,lx,lz): rotate by +p.yaw and add (p.x, p.z).
```

Player state: `{x, y, z, vx, vy, vz, g, coy, buf, prevJump, cut, jumpedTick, landed, impactVy}`. `y` is the feet. `g` is the index of the supporting block or -1. Input: `{mx, mz, jump, sprint}` where `(mx, mz)` is the world-space unit wish direction or `(0, 0)`.

In the game, `idxs` is every block whose base centre is within 12 m horizontally and 8 m vertically of the player (recomputed every 30 ticks from a simple list scan; at most about 12 blocks). In the solver `idxs` is given explicitly (section 9.2).

Camera feel (shell only, never in rules; all in `CFG.camera`): base FOV 78°, plus up to 8° scaled by `clamp((speed - 5) / 2, 0, 1)` while grounded or airborne, eased at 8 per second. Head bob: vertical 0.035 m, lateral 0.02 m, phase advancing 3.8 rad per metre travelled, grounded only, fading out in 0.15 s when stopping. Landing dip: `min(0.22, 0.012 * |impactVy|)` metres, a critically damped spring back with omega 18 rad/s. The camera position is interpolated between the previous and current physics state by the accumulator fraction. Settings toggle "Reduce motion" sets bob, dip and FOV kick to zero.

### 2.3 Fall, respawn, restart

- A fall happens when `player.y < lastSupportY - 7` (where `lastSupportY` is the top of the last block stood on) or `player.y < 3` (the dunes never rise above 3 m; the Start platform top is at y = 6).
- On a fall, or when the player presses R: pending points and chain are lost (section 2.6), `falls += 1`, and the player is placed at rest on the centre of the last touched checkpoint, facing the next route block. The shell fades the screen out and in over 0.5 s; the simulation does not pause.
- Checkpoints are the Start platform, each Rest platform once touched, and the Summit platform.

### 2.4 Blocks and their motion

Every block is a box with a flat top. Base fields: `x, y, z` (centre of the top face in the base pose), `hx, hz` (half extents), `yaw`, `depth` (the body hangs this far below the top), `kind`, and for moving kinds `P` (period in beats) and `o` (offset in beats).

`pose(b, tick)` returns `{x, y, z, hx, hz, yaw, depth}`:

```
ease(x)  = x*x*(3 - 2x)
prof(u)  = u < .25 ? ease(4u) : u < .5 ? 1 : u < .75 ? 1 - ease(4(u - .5)) : 0     // move, hold, move back, hold
beat     = tick/75 - o
u        = fract(beat / P)                                                         // always in [0, 1)
still, rest : base pose
slider   : (x, z) += (ax, az) * A * (prof(u) - 0.5)
sinker   : y -= D * prof(u)
rotor    : yaw += (pi/2) * (floor(beat / P) + ease(min(1, 4u)))                    // a quarter turn in the first quarter of each period
breather : hx *= k, hz *= k, with k = 1 - 0.55 * prof(u)                           // shrinks to 45 % and back
```

So every moving block spends the first quarter of its period acting, the second quarter held in the "away" state, the third returning (rotor: holding) and the fourth at home. Because `o` is a whole or half beat and `P` is 2, 4 or 8, every action starts exactly on a beat or half beat. All block states repeat every 8 beats (a Rotor with P = 4 has turned 180° after 8 beats, which is the same rectangle).

### 2.5 Tower structure

- The route is an ordered list of blocks: Start platform, then 45 route blocks in six sections of 6, 7, 7, 8, 8 and 9. The last block of sections 1 to 5 is a Still "junction". The last block of section 6 is the Summit platform. After the Summit come the placed blocks, in order (section 2.8). The top of the tower is the last placed block, or the Summit when there are none.
- Each junction has one Rest platform beside it, on the Needle side, level with it, 1.2 m edge to edge: one easy static hop there and one back. Rest platforms are never on the route.
- The route winds around the vertical axis x = z = 0 (the Needle) at a radius between 11 and 15 m, always in the same rotational direction for one tower.

### 2.6 Scoring: push your luck

State: `banked` (points), `pending` (metres), `chain` (integer), `creditedTop` (metres, the highest block top ever landed on this run; starts at the Start platform's top), `chainVisited` (set of block ids).

- Landing on a route or placed block `b` (event from `stepPlayer`, `landed >= 0`):
  - if `b` is not in `chainVisited`: add it, and `chain += 1`, or `chain += 2` if the landing is on beat. On beat means the landing tick is within 9 ticks (75 ms) of a multiple of 75.
  - if `b.baseY > creditedTop`: `pending += b.baseY - creditedTop; creditedTop = b.baseY`. Height is credited from the block's base `y`, so a Sinker pays the same wherever it is in its travel.
- Multiplier `M = min(8, 1 + 0.25 * chain)`.
- Landing on a Rest platform, the Summit platform, or the top block: BANK. `banked += round(100 * pending * M)`, then `pending = 0`, `chain = 0`, `chainVisited` cleared, and that platform becomes the checkpoint (the top block does not become a checkpoint; reaching it ends the run).
- Fall or R: `pending = 0`, `chain = 0`, `chainVisited` cleared. `creditedTop` is NOT lowered, so the forfeited metres can never be earned again in this run. Re-climbing rebuilds `chain` (the visited set was cleared), which is the route back to a good multiplier.
- HUD shows `banked`, and beside it the live gamble: `+ round(100 * pending) x M`.

Worked example: banking after every section pays about 5 m x 100 x 2.75 = 1,375 per section. Skipping one Rest pays about 10 m x 100 x 4.5 = 4,500 for the same two sections. A no-bank run hits the x8 cap after 28 chain steps.

### 2.7 Dusk, win and lose

- The run timer starts at tick 0 of the run (the moment the tower appears) and counts ticks.
- Every tower has a par: the proven runner's time in ticks (section 9.4). Measured pars are 47.6 to 57.3 s.
- Night limit: `nightTicks = 120 * clamp(roundTo10(10 * parSeconds), 360, 720)`, typically 8 to 9.5 minutes. Dusk fraction `f = tick / nightTicks` drives the sun and sky (section 6.2). At `f >= 0.85` the HUD shows "LAST LIGHT" and the music low-passes.
- LOSE: `tick >= nightTicks` while not on the top block. Screen "Night fell", with banked score, best height, falls, and RETRY / NEW TOWER / TITLE. Pending points are lost.
- WIN: the player lands on the top block. Automatic bank, then a time bonus `20 * floor((nightTicks - tick) / 120)` points. Screen "Summit", with score, time, par, medal, and the button PLACE ONE MORE BLOCK (unless the tower already holds 64 placed blocks).
- Medals by time: Gold at `<= 2.0 x par`, Silver at `<= 3.5 x par`, Bronze for any summit.
- Records stored per tower id and globally: best score, best height (`creditedTop - startY`, on any run end), best time (wins only), and the ghost of the best-time win.
- Practice mode (a toggle on the title screen): no nightfall, no records written, no block placing. The HUD shows "PRACTICE".

### 2.8 One more block

After a win the player places exactly one block, which becomes the new top of that tower.

Build mode: pointer lock is released. The player stands on the old top block. Drag to look; the world keeps moving. A translucent ghost block is shown with a panel of controls.

Parameters and limits (all choices are discrete so the panel is the same on phone and desktop):

| Parameter | Choices |
|---|---|
| Direction | the camera's yaw (continuous) |
| Distance, centre to centre of the old top's base pose | 2.5 to 7.0 m in 0.25 m steps |
| Rise of the new top above the old top's base `y` | 0.3 to 1.2 m in 0.1 m steps (the tower must grow) |
| Kind | Still, Slider, Sinker, Breather, Rotor |
| Size | Still, Slider, Sinker: half extent 0.8, 1.0 or 1.2 (square). Breather: 1.5. Rotor: 0.7 x 2.3 |
| Period `P` | 2, 4 or 8 beats (Rotor: 2 or 4) |
| Offset `o` | 0 to P-1 whole beats |
| Slider travel `A` | 1.5, 2.5 or 3.5 m, and never more than 0.75 x P |
| Slider axis | along the approach direction, or across it |
| Sinker drop `D` | 0.8, 1.2 or 1.6 m |
| Yaw of the block | facing the old top (fixed) |
| Depth | 1.4 m (fixed) |
| Signature | 1 to 16 characters after trimming; letters, digits, space, underscore, hyphen only |

Validation runs 150 ms after every change and again on confirm. The first failing rule is shown in the panel in red, and CONFIRM is disabled:

1. Limit: "This tower is finished - it already carries 64 added blocks."
2. Range: "Out of range - keep it within 7 m and 0.3 to 1.2 m higher."
3. Clearance (section 9.1 rule C): "Too close to the tower - it needs 3.4 m of clear air."
4. Reachability, solver window W = 0: "No jump lands there - bring it closer or lower."
5. Fair timing, 0 < W < 350 ms: "Too tight - the timing window is {W} ms and it must be at least 350 ms."
6. The jump before it still works with the new block as an obstacle (its window must stay at or above 350 ms, or its stored requirement for generated jumps): "It would block the jump before it."
7. Signature: "Sign it with 1 to 16 letters or digits."

On success the panel shows in green "Reachable - {W} ms window" (or "any time" when W is the full 5000 ms). CONFIRM stores the block (section 8.5), plays the win arpeggio, and shows "Your block is part of the tower" with CLIMB AGAIN / TITLE.

Placed blocks loaded from storage are untrusted. On load each is re-validated in order with rules 2 to 6; the first invalid block and every block after it are dropped (and reported with `console.warn`).

---

## 3. Content list

### 3.1 Block kinds

| Kind | Name in UI | Shape (half extents) | Motion | Seam colour | Sound on its action beat |
|---|---|---|---|---|---|
| `rest` (Start, Rest, Summit) | Rest | 2.2 x 2.2 | none | amber `#ffb45a` | none; banking plays a chord |
| `still` | Still | 0.8 to 1.4 square | none | cyan `#4fe3ff` | none |
| `slider` | Slider | as Still | slides along an axis, travel A | cyan, with a bright stripe along the axis | filtered-noise swoosh when a move starts |
| `sinker` | Sinker | as Still | drops by D and comes back | cyan, seams run as horizontal bands | low thump (sine 110 to 70 Hz) when the drop starts |
| `breather` | Breather | 1.5 x 1.5 shrinking to 0.675 | footprint shrinks to 45 % and regrows | cyan outer shell, white-cyan core square that marks the always-solid 45 % | soft noise swell while shrinking |
| `rotor` | Rotor | 0.7 x 2.3 plank | quarter turn about its centre | cyan, with an arrowhead seam on top | two clicks (2 kHz then 3 kHz) when a turn starts |
| placed (any kind) | signed block | per section 2.8 | per kind | magenta `#ff6ad5` | as its kind |

### 3.2 Generator parameter ranges

`d` is the difficulty of a route slot: `d = (slot index) / 44`, from 0 at the first route block to 1 at the Summit. `lerp(a, b, d)`. `R()` is the next uniform random number.

| Parameter | Formula |
|---|---|
| Half extent (Still, Slider, Sinker) | `lerp(1.2, 0.8, d) + 0.2 * R()` |
| Junction half extent | 1.3 |
| Depth | `lerp(1.4, 2.6, R())`; 1.4 after a clearance retry |
| Rise | `min(1.2, max(0.2, lerp(0.55, 1.0, d) * (0.7 + 0.4 * R()) * (1 - max(0, ez))))` |
| Gap, edge to edge along the route | `clamp((4.2 - 0.9 * rise) * lerp(0.35, 0.85, d) * (0.9 + 0.15 * R()) * (1 - ez), 0.8, 4.1 - 0.9 * rise)` |
| Period P | Rotor: 2 or 4, equal odds. Others: one of 2, 4, 4, 8, equal odds |
| Offset o | `floor(R() * P)`, plus 0.5 with probability 0.4 when `d > 0.6` |
| Slider axis | equal odds: tangent to the route, radial, or a random angle |
| Slider travel A | `min(5, lerp(1.5, 0.75 * P, R() * lerp(0.4, 1, d)) * (1 - ez))` |
| Sinker drop D | `lerp(0.8, 1.6, R())` |
| Route radius | previous radius plus `(2R() - 1) * 1.5`, clamped to 11..15 m; the first block is at 13 m |

`ez` is the retry easing term (section 9.1). `4.2 - 0.9 * rise` is the measured robust reach of a sprint jump (section 12).

### 3.3 Sections

| Section | Route blocks | Kind odds: Still / Slider / Sinker / Breather / Rotor | Teaches |
|---|---|---|---|
| 1 | 6 | 100 / 0 / 0 / 0 / 0 | the jump, variable height, banking |
| 2 | 7 | 55 / 45 / 0 / 0 / 0 | Sliders: wait for the beat |
| 3 | 7 | 40 / 25 / 35 / 0 / 0 | Sinkers: height changes on the beat |
| 4 | 8 | 30 / 20 / 20 / 30 / 0 | Breathers: aim for the core, or time the big phase |
| 5 | 8 | 25 / 20 / 15 / 15 / 25 | Rotors: the plank points at you only on some beats |
| 6 | 9 | 15 / 25 / 20 / 15 / 25 | everything, half-beat offsets, the longest gaps |

Fixed slots: the first route block of the tower is Still. The last block of each section is the Still junction (sections 1 to 5) or the Summit platform (section 6). The first block of a kind new to its section uses `ez = 0.2` on its first try (a gentle introduction).

### 3.4 Melody

- Scale: D minor pentatonic. Degree `k` (an integer, may exceed 4) has frequency `293.66 * 2^(S[k mod 5] / 12) * 2^floor(k / 5)` with `S = [0, 3, 5, 7, 10]`.
- Each route block has a fixed note, generated with the `"melody"` sub-stream: start at degree 0; for each next block add a step chosen uniformly from `[-2, -1, -1, +1, +1, +1, +2]`, then clamp to `[base, base + 7]` with `base = [0, 0, 2, 3, 5, 5][section]`. The tune drifts upward as the tower does.
- Rest, Start and Summit platforms play the chord D A D' F' (degrees 0, 3, 5, 6) as a fast upward arpeggio.
- Placed block number `n` (1-based) plays degree `5 + ((hash32(author + ":" + n)) mod 8)`.
- Landing on beat adds the same note one octave up at 40 % gain and the degree three scale steps up at 25 % gain.

### 3.5 Soundtrack layers

Chord loop, one chord per four beats, 16 beats long (pad voicings as frequencies in Hz):

| Bar | Chord | Pad notes | Bass |
|---|---|---|---|
| 1 | Dm9 | 146.83, 220.00, 261.63, 329.63 | 73.42 |
| 2 | Bbmaj7 | 116.54, 174.61, 220.00, 293.66 | 58.27 |
| 3 | F6/9 | 174.61, 220.00, 293.66, 392.00 | 87.31 |
| 4 | Csus2 | 130.81, 196.00, 293.66, 392.00 | 65.41 |

Layers switch on by the section of the highest block reached this run (they never switch off again in a run):

| From section | Layer |
|---|---|
| always | beat tick, pad |
| 2 | kick on beats 1 and 3 of each bar |
| 3 | bass: root on beat 1, root again on the "and" of 2 |
| 4 | hi-hat on every off-beat eighth |
| 5 | arpeggio: the pad notes one octave up, one per eighth note |
| 6 | shimmer: the pad's top note two octaves up, slow tremolo |

---

## 4. Difficulty curve

Difficulty rises through five levers at once, all driven by `d` (section 3.2): gaps grow from 35 % to 85 % of the proven sprint reach, rises grow from about 0.5 m to about 1.0 m, blocks shrink from 1.2-1.4 m to 0.8-1.0 m half extent, more of the blocks move, and the required timing window shrinks.

Solver thresholds for a jump onto or off a moving block (W is the robust take-off window in ms, section 9.2):

- Minimum: `Wmin(d) = roundTo25(lerp(900, 300, d))`. So 900 ms at the bottom, 600 ms at mid tower, 300 ms at the top.
- Maximum, for `d >= 0.35` and moving destinations only: `Wmax(d) = lerp(4500, 1400, (d - 0.35) / 0.65)`. A moving jump easier than this is re-rolled harder (up to three times) so that late sections actually demand timing.
- Jumps between two non-moving blocks have no timing component; their difficulty is the gap fraction, and the solver still proves them with the perturbed attempts.

Measured over 60 generated towers: 1,054 moving jumps, window minimum 400 ms, median 1,600 ms, maximum 4,950 ms; roughly 20 of 45 route blocks are Still, 10 Sliders, 6 Sinkers, 4 Breathers, 4 Rotors.

The player-driven lever sits on top of this: skipping Rest platforms raises the stakes of every jump without changing the tower.

Placed blocks need W >= 350 ms, which is section 6 hardness at worst. A tower therefore gets taller, never unfair.

---

## 5. UI

All UI is DOM over the canvas. One stylesheet in `index.html`. Font stack: `"Avenir Next", "Segoe UI", system-ui, sans-serif`; numbers use `font-variant-numeric: tabular-nums`. Text is `#f4e9dc` on translucent `rgba(12, 10, 24, 0.72)` panels with a 1 px cyan `#4fe3ff` border at 35 % opacity and 10 px radius. Minimum touch target 44 px.

### 5.1 Screens

1. Title. Live scene behind, camera orbiting the tower at radius 34 m, height 14 m, one revolution per 80 s. Title "ONE MORE BLOCK" (letter-spaced, with the O of MORE drawn as a small cyan-seamed square in CSS). Buttons: CLIMB TODAY'S TOWER (with the date and "N blocks added" under it), RANDOM TOWER, ENTER SEED (text field; any text is hashed), HOW TO PLAY, toggles PRACTICE / SOUND / QUALITY. Bottom line: best height and best time for today's tower.
2. Raising the tower. Progress bar with "Raising the tower... 63 %" and under it "Proving every jump".
3. Play (HUD, section 5.2).
4. Pause (Esc, or losing pointer lock, or the pause button). RESUME, RESTART FROM CHECKPOINT, RESTART TOWER, HOW TO PLAY, settings (mouse sensitivity 0.5x to 2x, invert Y, reduce motion, ghost on/off, quality, sound), TITLE.
5. How to play. One scrollable panel, six short entries, each with a small inline SVG diagram: move and look; hold jump for height (coyote and buffer described as "the game is generous with late and early presses"); the beat (a jump lasts one beat); the five block kinds with their icons and sounds; banking and the multiplier; nightfall; one more block.
6. Summit (win). Score breakdown (banked, time bonus), time against par, medal, falls, new records flagged. Buttons: PLACE ONE MORE BLOCK, CLIMB AGAIN, TITLE.
7. Build mode (section 2.8). Panel docked right on desktop (320 px), bottom sheet on phones (max 45 % height). Rows of chip buttons, one row per parameter; a status line (green or red); a text field for the signature (remembered in local storage); CONFIRM and CANCEL (cancel returns to the Summit screen).
8. Signed. "Your block is part of the tower." The camera pulls back 8 m to show the block with its signature label.
9. Night fell (lose). "Night fell at 24.6 m", banked score, best height, falls. Buttons: RETRY, NEW TOWER, TITLE.

### 5.2 HUD layout

Desktop (landscape):

- Top left: height above the Start platform, large ("23.4 m"), with "best 31.0 m" under it.
- Top centre: dusk bar, 240 px wide: a small sun glyph sliding from left to a horizon notch at the right, with the run time "2:41.3" under it. Turns red and shows "LAST LIGHT" at f >= 0.85.
- Top right: banked score, and under it the gamble line "+540 x2.75" which scales up briefly whenever the chain grows. Pause and mute icon buttons to its right.
- Centre: crosshair, a 4 px dot, with the beat ring: a 28 px ring that shrinks onto the dot over each beat and flashes at the beat.
- Bottom centre: the cycle bar, eight pips for the eight beats of the world cycle; the current pip is lit, pips 1 and 5 are larger.
- Bottom left: one-line contextual hints during the first run only (stored flag).
- Toasts appear under the dusk bar for 1.6 s: "ON BEAT +2", "BANKED +1,375", "FELL - lost 480", "CHECKPOINT".
- Signature labels: for the three nearest placed blocks within 14 m and in front of the camera, a DOM label "one more block - {author}" is positioned at the projected block centre.

Phone (landscape, strongly preferred; in portrait show a "rotate your phone" overlay that can be dismissed, after which the game runs in portrait with the same layout scaled):

- The same HUD at 80 % scale, with safe-area insets respected.
- Left half of the screen: a virtual stick that appears where the thumb lands (radius 60 px, dead zone 10 px). Deflection above 85 % sprints.
- Right half: drag to look, 0.25° per CSS pixel.
- Jump: a 96 px circle at the bottom right, 24 px from the edges; hold for height. A touch that starts on it never looks.
- Restart-from-checkpoint and pause: 44 px buttons at the top right.

### 5.3 Controls (desktop)

Click canvas: lock pointer. Mouse: look (0.0022 rad per pixel times sensitivity; pitch clamped to ±88°). W A S D or arrows: move. Space: jump (hold for height). Shift: sprint. R: restart from checkpoint. Esc or P: pause. M: mute. Q: quality. G: ghost. H: how to play.

---

## 6. Art direction

### 6.1 Palette

| Use | Colour |
|---|---|
| Zenith | `#140c33` |
| Upper sky | `#4a2468` |
| Mid sky | `#b6456f` |
| Horizon | `#ff8a3c` |
| Sun disc | `#fff0c2` |
| Dune lit | `#e8793a` |
| Dune shadow | `#5a2545` |
| Fog (start of dusk) | `#d9735a` |
| Fog (night) | `#231438` |
| Monolith body | `#0b0d14` |
| Monolith top face | `#12151f` |
| Seams: route, rest, placed | `#4fe3ff`, `#ffb45a`, `#ff6ad5` |
| Needle and ghost | `#9af2ff` |
| UI text | `#f4e9dc` |

### 6.2 Sky and sun

One inverted sphere (radius 900, 16 x 12 segments) with a `ShaderMaterial`, depth write off, drawn first. The fragment shader takes the normalised view direction `v`: gradient over `h = v.y` through the four sky colours at h = 0.0, 0.12, 0.4 and 1.0 (smoothstep blends); below the horizon it continues the horizon colour. Sun: direction from azimuth 0 and an elevation that falls linearly from +9° at f = 0 to -6° at f = 1; disc `smoothstep(0.9993, 0.9996, dot(v, sun))` plus a glow `pow(max(dot, 0), 24) * 0.6` in orange. As f rises, the horizon and mid colours are multiplied toward the night fog colour (`mix(c, night, smoothstep(0.5, 1.0, f) * 0.8)`), so the last minutes are visibly darker.

Stars: one `THREE.Points` of 1,500 points (400 on Low) on a sphere of radius 800, upper hemisphere only, placed with the seeded generator, size attenuation off, sizes 1 to 2.5 px, opacity `smoothstep(0.15, 0.6, height) * mix(0.25, 1.0, f)` so they come out as dusk deepens. No twinkle on Low; on High a per-point phase gives a 10 % shimmer in the vertex shader.

### 6.3 Dunes

One plane, 700 x 700 m, 96 x 96 segments (48 x 48 on Low), centred under the tower, `ShaderMaterial`. The vertex shader lifts y by `1.1 * sin(0.045x + 0.6 sin(0.021z)) + 0.9 * sin(0.031z + 1.7) + 0.6 * noise(0.08 * xz)` plus 1.5, clamped to 0..3 (the noise term is dropped on Low). The normal comes from the analytic derivative. The fragment shader mixes the dune shadow and lit colours by `dot(n, sunDir)` remapped with a soft knee, adds a thin bright rim where the slope faces the sun, and fades to the fog colour with `1 - exp(-(0.006 * dist)^2)`.

### 6.4 Monoliths

One `InstancedMesh` of a unit box for all blocks (at most 51 generated plus 64 placed), one `ShaderMaterial`, instance matrices rewritten each frame for moving blocks only. Per-instance attributes: `aHalf` (vec3 half extents in metres, so the shader can measure real distances to edges), `aSeam` (vec3 colour), `aKind` (float), `aGlow` (float, 0..1, set by the shell: the block's action pulse and its landing flash).

Fragment shader, all from the local position: the body is near-black with a faint vertical gradient; seams are lines of 3 cm at every box edge, a ring 0.35 m below the top, and vertical seams every 1.0 m around the sides (Sinker: horizontal bands every 0.5 m instead; Rotor: an arrowhead on the top; Slider: one bright stripe on top along its axis; Breather: a square on top at 45 % that marks the solid core). Seam brightness is `0.55 + 0.45 * aGlow`, plus a soft halo falling off over 12 cm on High. The top face carries an inset outline 0.25 m from the edge, which is exactly the generous landing edge mirrored inward, so players learn where safe is. Fog as on the dunes. Bodies are taller than they look wide where depth allows (1.4 to 2.6 m), and the underside fades to nothing over the last 0.4 m so they read as hanging slabs of night.

Breather: the instance is drawn at its current (scaled) footprint; a second, faint, wireframe-like instance at full size shows the size it will return to.

### 6.5 Needle, ghost, labels

- Needle: a cylinder of radius 0.12 m on the axis from y = 0 to the top of the tower plus 20 m, additive blending, colour `#9af2ff` at 25 % opacity, with a brighter band that travels upward 12 m per beat and a flash on each beat.
- Ghost: an additive octahedron, 0.35 m, at the recorded position plus 1.0 m, with a 12-sample fading trail (a line strip). Shown only when a ghost exists for this tower and the setting is on.
- Build ghost block: the same block shader at 45 % opacity, seams green `#7dffb0` when valid and red `#ff5a5a` when refused.

### 6.6 Renderer and quality

`WebGLRenderer` with `powerPreference: "high-performance"`. Tone mapping off; colours are authored directly.

| Setting | High | Low |
|---|---|---|
| Pixel ratio | `min(devicePixelRatio, 2)` | `min(devicePixelRatio, 1)`, and 0.75 render scale on touch devices |
| Antialias | on | off |
| Dunes | 96 x 96, noise on | 48 x 48, noise off |
| Stars | 1,500, shimmer | 400, static |
| Seam halo | on | off |
| Needle band | on | static beam |

The default is High on desktop and Low on touch devices. While climbing on High the game checks every 1.5 s of frames: if the mean frame time is over 21 ms, or more than 8% of the frames took over 1.5x the median frame interval, it lowers the render resolution step by step (down to a pixel ratio of 1, or 0.75 on a 1x screen) and then switches to Low with a toast. That switch lasts for the session only; the stored quality is the player's own choice (see README, Performance). Expected draw calls: sky, stars, dunes, blocks, breather outlines, needle, ghost = 7.

---

## 7. Audio direction

Everything is WebAudio, created on the first user gesture. Master chain: sources into a `DynamicsCompressor` (threshold -14 dB, ratio 4), then a master gain of 0.8, then the destination. Mute sets the master gain to 0 and is stored. A music bus and an effects bus feed the compressor. A shared delay on the effects bus: delay time 0.469 s (a dotted eighth), feedback 0.3, wet 0.25.

Instruments:

- Beat tick: sine at 880 Hz for 25 ms, gain 0.05, on every beat; 1,320 Hz on beats 1 and 5 of the cycle.
- Pad: for each chord note two sawtooth oscillators detuned ±7 cents, into a low-pass at 900 Hz (Q 0.7), gain 0.05 per note, attack 0.4 s, release 0.8 s. In "last light" the cutoff glides to 350 Hz.
- Kick: sine swept from 120 to 45 Hz over 0.12 s, gain 0.5, decay 0.18 s.
- Bass: triangle plus a sine one octave below, low-pass 300 Hz, gain 0.18, decay 0.3 s.
- Hi-hat: a 0.2 s noise buffer made with the seeded generator, high-pass 7 kHz, decay 30 ms, gain 0.08.
- Arpeggio: triangle, gain 0.05, decay 0.15 s.
- Landing note: triangle at the note frequency plus a sine at twice the frequency (30 %), attack 5 ms, exponential decay 0.6 s, gain 0.22, sent to the delay.
- Block cues (section 3.1): only for the three nearest moving blocks within 14 m, gain `0.25 * (1 - dist / 14)`, panned with a `StereoPannerNode` by the block's angle relative to the camera yaw. The cue fires at the start of the block's action quarter.
- Bank: the chord arpeggio at 60 ms spacing plus a 0.4 s high-passed noise shimmer. Fall: five descending scale degrees over 0.4 s. Win: the arpeggio over two octaves. Night: pad cutoff to 200 Hz and a 2 s fade.

Synchronisation: the simulation tick is the master clock. The audio scheduler keeps an anchor `(tick0, audioTime0)`; beat `n` is scheduled at `audioTime0 + (75n - tick0) / 120`, with a 150 ms look-ahead refreshed every frame. If the predicted audio time of the current tick differs from `audioContext.currentTime` by more than 40 ms (a hitch or a pause), the anchor is reset to now. Landing notes and cues are played immediately when their simulation event arrives.

---

## 8. Architecture

No build step. `index.html` loads `src/main.js` as a module. three.js is vendored as `vendor/three.module.js` (plus `vendor/three.core.js` if the installed version's module file imports it; copy every file the module imports and nothing else). Only the shell imports three.js.

### 8.1 File map

```
one-more-block/
  index.html                 canvas, DOM screens, stylesheet
  README.md
  DESIGN.md
  vendor/three.module.js
  src/
    config.js                ALL tuning numbers (CFG)
    core/                    pure, DOM-free, importable from Node
      rng.js                 mulberry32, hash32, pick, range
      blocks.js              ease, prof, pose, toLocal, toWorld, isMoving, sweptRadius
      physics.js             newPlayer, stepPlayer
      bot.js                 POLICIES, VARIANTS, attempt
      solver.js              jumpWindow, robustAt
      generator.js           generateTower (sync), generateTowerSteps (generator function for time slicing)
      runner.js              proveTower
      placement.js           LIMITS, makeBlock, validatePlacement, sanitizeName, revalidateChain
      scoring.js             newScore, onLand, onBank, onFall, multiplier, timeBonus, medal
      melody.js              degreeFreq, blockDegree, CHORDS
      sim.js                 newRun, stepRun  (the whole game rule loop)
      ghost.js               GhostRecorder, encodeGhost, decodeGhost, sampleGhost
      storage.js             BlockStore and RecordStore interfaces, MemoryStore, makeLocalStore(storageLike)
      daily.js               dailySeed(dateString), towerId helpers
    shell/                   browser only
      main.js                boot, screen state machine, frame loop, accumulator
      input.js               keyboard, pointer lock, touch stick, look
      render.js              renderer, scene, quality, camera feel
      sky.js  dunes.js  monoliths.js  needle.js   the shader meshes
      audio.js               engine, scheduler, instruments
      hud.js  screens.js  build-ui.js
      testhooks.js           window.__game
  tests/
    test-physics.js  test-blocks.js  test-solver.js  test-generator.js
    test-scoring.js  test-placement.js  test-storage.js  test-sim.js
    sim-towers.js            batch statistics over many seeds
    playtest.js              Playwright smoke test and screenshots
```

Tests import the core modules with `import` from `.js` files. Add a `package.json` containing only `{"type": "module"}` inside `one-more-block/` so plain `node tests/x.js` treats them as ES modules (Playwright's `playtest.js` then uses `createRequire` to load `playwright`).

### 8.2 `config.js`

One exported frozen object:

```js
export const CFG = {
  tick: { hz: 120, perBeat: 75, cycleBeats: 8 },
  player: { walkSpeed: 5, sprintSpeed: 7, groundAccel: 55, groundFriction: 45, airAccel: 18,
            jumpVelocity: 9, gravityRise: 26, gravityCut: 65, gravityFall: 39, terminalFall: 28,
            coyoteTicks: 12, jumpBufferTicks: 14, radius: 0.3, height: 1.7, eyeHeight: 1.55,
            ledgeForgive: 0.25, toeCatch: 0.35 },
  camera: { fov: 78, sprintFovKick: 8, fovEase: 8, bobY: 0.035, bobX: 0.02, bobRadPerMetre: 3.8,
            dipPerSpeed: 0.012, dipMax: 0.22, dipOmega: 18, mouseRadPerPx: 0.0022, touchDegPerPx: 0.25 },
  world: { startY: 6, killY: 3, fallDrop: 7, radiusMin: 11, radiusMax: 15, radiusStart: 13, radiusStep: 1.5,
           clearance: 3.4, restHalf: 2.2, restGap: 1.2, junctionHalf: 1.3 },
  tower: { sections: [6, 7, 7, 8, 8, 9], kindOdds: [...section 3.3...], generatorVersion: 1 },
  solver: { sweepStepTicks: 6, settleTicks: 24, settleRadius: 0.3, maxAttemptTicks: 600,
            earlyMargin: 0.45, nominalMargin: 0.08, lateTicks: 5, aimOffset: 0.4,
            brakeTime: 0.12, brakeSlack: 0.2, tapHoldTicks: 7,
            wMinBottom: 900, wMinTop: 300, wMaxFrom: 0.35, wMaxStart: 4500, wMaxEnd: 1400,
            placedMinWindow: 350, restMinWindow: 800, maxTries: 14 },
  scoring: { pointsPerMetre: 100, chainStep: 0.25, multMax: 8, onBeatTicks: 9, timeBonusPerSecond: 20,
             nightParFactor: 10, nightMinSeconds: 360, nightMaxSeconds: 720, lastLight: 0.85,
             goldPar: 2.0, silverPar: 3.5 },
  placement: { distMin: 2.5, distMax: 7, distStep: 0.25, riseMin: 0.3, riseMax: 1.2, riseStep: 0.1,
               maxPlaced: 64, nameMax: 16, depth: 1.4 },
  ghost: { sampleEveryTicks: 6, maxStored: 4 },
};
```

### 8.3 Pure API

```js
// rng.js
mulberry32(seed) -> () => number in [0,1)
hash32(string) -> uint32

// blocks.js
pose(block, tick, out?) -> {x, y, z, hx, hz, yaw, depth}
isMoving(block) -> boolean                       // kind not 'still' and not 'rest'
sweptRadius(block) -> number                     // hypot(hx, hz) + (A || 0) / 2
lowestBottom(block) -> number                    // y - depth - (D || 0)

// physics.js
newPlayer(x, y, z, groundIndex) -> PlayerState
stepPlayer(state, input, blocks, idxs, tick)     // mutates state

// bot.js
attempt(blocks, ia, ib, t0, policy, variant, idxs) -> {ok, endTick, landTick}

// solver.js
jumpWindow(blocks, ia, ib, idxs, needMs) -> {w, policy, good}   // w in ms; good: Uint8Array(100) or null when time-invariant
robustAt(blocks, ia, ib, t0, policy, idxs) -> boolean

// generator.js
generateTower(seed) -> Tower
generateTowerSteps(seed) -> Generator yielding {progress: 0..1}, returning Tower

// runner.js
proveTower(tower) -> {ok, parTicks, failedAt, launches: [{from, to, t0}]}

// placement.js
makeBlock(topBlock, params) -> Block
validatePlacement(tower, params, name) -> {ok, code, message, windowMs}
appendPlaced(tower, storedBlocks) -> {tower, accepted, dropped}

// scoring.js, sim.js
newRun(tower, opts) -> RunState                  // opts: {practice}
stepRun(run, input) -> events[]                  // advances one tick
```

### 8.4 State shapes

```js
Block = { id, kind, role,            // role: 'start' | 'route' | 'rest' | 'summit' | 'placed'
          x, y, z, hx, hz, yaw, depth,
          P, o, ax, az, A, D,        // only the fields its kind uses
          section, degree,           // melody degree
          next,                      // id of the next block on the route, or -1
          junctionOf,                // for a rest: id of its junction
          restOf,                    // for a junction: id of its rest
          sol: { w, policy },        // proof of the jump INTO this block from its predecessor
          author, seq }              // placed blocks only

Tower = { v: 1, generatorVersion, seed, id, blocks: Block[],   // index in the array === id
          route: number[],           // start, 45 route blocks (the last is the summit), then placed blocks
          rests: number[], startId, summitId, topId,
          parTicks, nightTicks, placedCount }

RunState = { tower, tick, mode,      // 'play' | 'won' | 'night'
             practice, player: PlayerState, yaw, pitch,
             checkpointId, lastSupportY, falls,
             score: { banked, pending, chain, creditedTop, chainVisited, timeBonus },
             maxSection, nearIdxs, nearAtTick,
             ghost: GhostRecorder }

Event = { type: 'land', block, onBeat, degree } | { type: 'jump' } | { type: 'bank', points, mult }
      | { type: 'fall', lost } | { type: 'checkpoint', block } | { type: 'win', timeBonus } | { type: 'night' }
```

`stepRun` order, per tick: (1) if mode is not `'play'`, return; (2) `tick += 1`; (3) refresh `nearIdxs` if 30 ticks old; (4) `stepPlayer`; (5) if `landed >= 0`: update `lastSupportY`, emit `land`, apply scoring; if the block is a rest or the summit, bank and set the checkpoint; if it is `tower.topId`, bank, add the time bonus, set mode `'won'`, emit `win`; (6) fall test, then respawn and emit `fall`; (7) record a ghost sample every 6 ticks; (8) if `tick >= nightTicks` and not practice and mode is still `'play'`: mode `'night'`, emit `night`. Input for `stepRun` is `{mx, mz, jump, sprint, restart}`; the shell converts keys and camera yaw into `mx, mz`.

### 8.5 Storage interface (document this in the README)

```js
// A BlockStore keeps the ordered list of added blocks for a tower. All methods return Promises
// so that a network implementation can replace the local one without touching the game.
BlockStore = {
  list(towerId) -> Promise<PlacedBlock[]>,                         // ordered by seq, starting at 1
  append(towerId, block, expectedSeq) -> Promise<{ok: true, seq} | {ok: false, reason: 'conflict', blocks}>
}
PlacedBlock = { v: 1, seq, kind, x, y, z, hx, hz, yaw, depth, P, o, ax, az, A, D, author, placedAt }

RecordStore = {
  get(towerId) -> Promise<{bestScore, bestHeight, bestTicks, ghost} | null>,
  put(towerId, record) -> Promise<void>,
  getSettings() -> Promise<object>, putSettings(object) -> Promise<void>
}
```

- `append` succeeds only when `expectedSeq` equals the current count plus one. On a conflict it returns the current list; the game then re-validates the player's block on top of the new chain and either retries or tells the player "Someone added a block first - place yours again." This is what makes a shared backend safe to drop in later.
- `towerId` is `"daily-YYYY-MM-DD"` (UTC date) or `"seed-" + seed.toString(36)`.
- `makeLocalStore(storageLike)` implements both interfaces over any object with `getItem` and `setItem`; the shell passes `window.localStorage`, tests pass a Map-backed fake. Keys: `omb.v1.blocks.<towerId>`, `omb.v1.record.<towerId>`, `omb.v1.settings`, `omb.v1.tower.<towerId>` (the generated tower cache, valid only when `generatorVersion` matches), `omb.v1.ghosts` (index of at most 4 ghosts; the oldest is evicted). Every access is wrapped in try/catch; on failure the game falls back to `MemoryStore` and shows "Progress cannot be saved in this browser."
- `placedAt` is supplied by the shell (an ISO date string). The rules never read the clock.
- Daily seed: `hash32("one-more-block:" + "YYYY-MM-DD")` using the UTC date. A random tower uses a seed the shell draws with `crypto.getRandomValues`.

Ghost encoding: samples every 6 ticks of `x, y, z` as Int16 centimetres and yaw as Int16 of `yaw * 10000 / pi`, concatenated and base64 encoded. A 5 minute run is 6,000 samples, 48 KB raw.

### 8.6 `window.__game` test hooks

```js
window.__game = {
  ready,                                  // Promise resolved when the title screen is interactive
  snapshot(),                             // {screen, towerId, seed, tick, beat, player:{x,y,z,vx,vy,vz,grounded,blockId},
                                          //  yaw, pitch, height, score:{banked,pending,chain,mult}, checkpointId, falls,
                                          //  ticksLeft, mode, practice, quality, muted,
                                          //  tower:{blocks, routeLength, placed, parTicks, nightTicks}}
  start({mode: 'daily' | 'seed', seed, practice}),   // -> Promise, resolves when the run is live
  setManual(on),                          // true: the frame loop stops advancing the simulation
  setInput({mx, mz, jump, sprint, yaw, pitch}),      // held until changed; clearInput() releases
  step(n),                                // advance n ticks synchronously, returns the events
  teleport(blockId),                      // stand the player on a block (no scoring)
  botClimb({toBlockId, maxTicks}),        // drive the proven runner through the REAL stepRun; -> {ok, ticks, events}
  tower(),                                // the full Tower object
  solve(fromId, toId),                    // -> {w, policy}
  build: { open(), set(params), validate(), confirm(name) },
  setDusk(f),                             // visual only, for screenshots
  setQuality('high' | 'low'), render(),   // force one frame
  storage: { clear() }
};
```

---

## 9. Algorithms

### 9.1 Tower generator

```
generateTower(seed):
  R = mulberry32(hash32(seed + ":layout"));  dir = R() < .5 ? +1 : -1
  theta = R() * 2pi;  r = 13
  blocks = [ Start: rest, hx = hz = 2.2, at polar(theta, r), y = 6, yaw = -theta, depth 1.4 ]
  slot = 0
  for each section s, for each j in that section:
    d = slot / 44;  last = (j is the section's last)
    kind = last ? 'still' : (slot == 0 ? 'still' : draw from kindOdds[s])     // drawn ONCE per slot
    ez = (kind is new to this section and not yet used) ? 0.2 : 0;  cl = 0;  easy = 0
    for tries = 0 .. 13:
      if tries >= 11: kind = 'still'                                          // last-resort fallback
      build candidate b from section 3.2 using d, ez, cl
        (last of sections 1-5: hx = hz = 1.3; last of section 6: the Summit, kind 'rest', hx = hz = 2.2)
        along = half extent of the previous block (0.7 for a rotor) + gap + half extent of b (0.7 for a rotor)
        r' = clamp(r + (2R() - 1) * 1.5, 11, 15);  theta' = theta + dir * along / ((r + r') / 2)
        b at polar(theta', r'), y = prev.y + rise, yaw = -theta'
      rule C (clearance): for every earlier block k except the previous one:
          if dist_xz(k, b) < sweptRadius(k) + sweptRadius(b) + 0.8
             and the vertical air between them, upperBottom - lowerTop, is < 3.4   -> reject
        on reject: cl += 1 (next try uses depth 1.4 and adds 0.15 * (cl - 1) to the rise), continue
      if last of sections 1-5: also build its Rest (centre at radius r' - 4.7, same theta', same y,
          hx = hz = 2.2, depth 1.4) and apply rule C to it; on reject treat as a clearance reject
      res = jumpWindow(blocks, prev, b, idxs = [prev - 1, prev, b] (those that exist), need = Wmin(d))
      tooEasy = isMoving(b) and res.w > Wmax(d) and easy < 3
      if res.w < Wmin(d): ez += 0.08; continue
      if tooEasy: ez -= 0.07; easy += 1; continue
      accept: b.sol = {w, policy}; theta = theta'; r = r'; break
    if nothing was accepted: throw (never observed in 60 seeds; the test suite checks 200)
    for an accepted junction: also require jumpWindow(junction -> rest) and jumpWindow(rest -> junction) >= 800 ms
        (both are static, so this is the perturbed spatial proof); store both proofs
    slot += 1
  assign melody degrees (section 3.4)
  proof = proveTower(tower); must be ok; tower.parTicks = proof.parTicks; compute nightTicks
```

`generateTowerSteps` is the same code as a generator function that yields after every slot so the shell can run it in 12 ms slices between frames and draw the progress bar. `generateTower` just drains it. The finished tower (without the `good` arrays) is cached in local storage; cache hits skip generation but still run `appendPlaced`.

`Wmin` and `Wmax` are in section 4.

### 9.2 Jump solver

The solver answers: starting at rest on the centre of block A at tick `t0`, does a simple, slightly clumsy player reach block B and come to rest on its centre? It runs the real `stepPlayer` with the real config.

Policies (tried in this order): `{sprint: true, hold: full}`, `{sprint: false, hold: full}`, `{sprint: false, hold: 7 ticks}`.

Variants (all five must succeed for a start tick to count as robust): `nominal`; `early` (jumps 0.45 m before the edge); `late` (jumps 5 ticks after losing support, inside coyote time); `left` and `right` (aims 0.4 m to the side of B's centre until landing).

```
attempt(blocks, ia, ib, t0, policy, variant, idxs):
  place the player at rest on the centre of pose(A, t0), grounded on A
  minY = min(lowest top of A, lowest top of B) - 6            // lowest top = y - (D || 0)
  for n in 1..600:
    t += 1;  A = pose(a, t);  B = pose(b, t);  target = B centre
    if not on B and variant is left/right: target += perpendicular(B - player) * (+/-)0.4
    d = horizontal distance to target
    if grounded on B:   walk (never sprint) toward the centre while d > 0.15;
                        count consecutive ticks with d < 0.3; at 24 -> success
    else if grounded on A and not yet jumped:
                        run toward target (sprint per policy);
                        m = 0.45 for 'early', else 0.08
                        if variant != 'late' and the player's local position is within m of A's footprint edge -> trigger
    else if airborne:   if not yet jumped: 'late' triggers after 5 airborne ticks; any other variant triggers at once
                        speed = horizontal speed
                        if d < speed * 0.12 + 0.2: brake (wish = opposite of velocity, if speed > 0.5) else steer at target
    else (grounded on any other block): fail
    jump input: pressed on the trigger tick, then held for policy.hold more ticks (full = held throughout)
    stepPlayer(...)
    fail if: back on A more than 10 ticks after jumping; y < minY;
             or jumped, falling, airborne and y < (lowest top of B) - 1.0
  fail (timeout)

jumpWindow(blocks, ia, ib, idxs, needMs):
  if neither A nor B moves: return robust at t0 = 0 for any policy ? {w: 5000, good: null} : {w: 0}
  for each policy:
    good[k] = all five variants succeed from t0 = 6k, for k in 0..99       // one full cycle in 50 ms steps
    w = 50 ms * longest circular run of good slots (100 good slots -> 5000)
    keep the best; stop early once w >= needMs
  return {w, policy, good}
```

The window is therefore the longest continuous stretch of take-off start times, in ms, during which even the clumsy variants succeed. It is conservative in two ways: one policy must cover the whole stretch, and each slot already tolerates about ±60 ms of jump-press error and 0.4 m of aim error.

`idxs` always contains A, B and the block before A; callers add any block within 6 m of the segment A to B (placement validation uses all blocks within 10 m of either).

### 9.3 Placement validation

`validatePlacement(tower, params, name)`: build the block with `makeBlock`, then apply rules 1 to 7 of section 2.8 in order. Rule 3 is rule C of section 9.1 against every block except the current top. Rule 4 and 5 call `jumpWindow(top -> new, need = 350)`. Rule 6 calls `jumpWindow(prev -> top)` again with the new block added to `idxs` and compares against `max(350, stored requirement)` for placed tops or `Wmin(d)` of that slot for the Summit. The returned `message` strings are exactly those of section 2.8.

### 9.4 Simulated runner (the proof)

```
proveTower(tower):
  t = 0
  for each consecutive pair (A, B) on tower.route:
    sol = B.sol   (policy and good[] from generation; recompute with jumpWindow when good[] is absent, e.g. from cache)
    if sol.good is null: t0 = t
    else: k = ceil(t / 6); advance k until good[k], good[k+1] and good[k-1] are all set (indices mod 100);
          if none in 200 steps, take the first good slot;  t0 = 6k
    res = attempt(blocks, A, B, t0, sol.policy, 'nominal', idxs)
    if not res.ok: return {ok: false, failedAt: B.id}
    t = res.endTick                                   // the bot is at rest on B's centre: exactly the next start state
  return {ok: true, parTicks: t, launches}
```

This is a true end-to-end proof because each attempt ends in precisely the state the next one starts from (at rest, on the centre, grounded), and the waiting time on a block is free: the bot is carried by the block and block motion does not depend on the player. The proof also covers every junction's hop to its Rest and back (checked separately, not part of par).

`__game.botClimb` replays `launches` through the real `stepRun`, which proves the game loop and the proof agree.

---

## 10. Verification plan

Node tests (each prints PASS/FAIL lines and exits non-zero on failure):

| Test | Target |
|---|---|
| `test-physics` | full jump apex 1.52 ± 0.02 m; air time 74 ± 1 ticks; flat sprint distance 4.38 ± 0.05 m, walk 3.13 ± 0.05 m; tap apex 0.63 ± 0.02 m; 0 to 7 m/s in 16 ± 1 ticks; a jump pressed 11 ticks after walking off an edge succeeds and at 13 ticks does not; a jump pressed 13 ticks before landing fires on landing and at 15 does not; running the same inputs at simulated 30, 60 and 144 fps frame pacing gives bit-identical end states |
| `test-blocks` | every kind's pose at ticks 0 and 600 is identical; slider end-to-end travel equals A; rotor turns exactly 90° per period; breather minimum scale 0.45; a player standing on a slider, sinker and rotor for 600 ticks stays grounded and returns to the same local position |
| `test-solver` | static reach table: at rise 0 / 0.4 / 0.8 / 1.0 / 1.2 the largest robust gap is 4.2 / 3.9 / 3.6 / 3.3 / 3.1 m (± 0.1) between 1.1 m half-extent blocks; rise 1.5 is unreachable; a slider with A = 4, P = 4 across a 3 m gap has a window strictly between 0 and 5000 ms |
| `test-generator` | 200 seeds: every tower generates without the still fallback being needed more than 2 % of slots; every jump's stored window >= `Wmin(d)`; `proveTower` ok for all; par between 40 and 70 s; summit top 28 to 35 m above the Start platform's top; same seed twice gives deep-equal towers; rule C holds for all block pairs |
| `test-scoring` | the worked examples of section 2.6; forfeited height cannot be re-earned; on-beat gives +2; the cap of x8; time bonus and medals |
| `test-placement` | each of the seven refusals is produced by a constructed case with the exact message; a valid block is accepted; a tampered stored block truncates the chain |
| `test-storage` | append and list round trip; conflict on a stale `expectedSeq`; a throwing storage falls back to memory |
| `test-sim` | a scripted run using `launches` reaches the summit with mode `'won'`; night triggers at `nightTicks`; a fall respawns at the checkpoint and zeroes pending |
| `sim-towers` | prints, for 60 seeds: generation ms, retries, kind mix, window min / median, par. Generation median under 5 s in Node |

Browser (`tests/playtest.js`, Playwright, served by `python3 -m http.server` from the repository root):

- No console errors and no failed or external network requests on load.
- `__game.start({mode:'seed', seed:1})`, `setManual(true)`, `botClimb` to the summit returns ok and `snapshot().mode === 'won'`.
- Build mode: an out-of-range block is refused with the range message; a valid one is confirmed; after a reload `tower().placed` is 1 and `botClimb` still reaches the new top.
- Screenshots to `/tmp/shots/one-more-block/`, each opened and inspected: title; start platform view at dusk f = 0.1; mid tower looking up at f = 0.5; near the summit at f = 0.95 (stars out); a Rest junction; build mode valid and refused; summit screen; night screen; how to play; a 390 x 844 phone viewport with the touch controls; Low quality. Checks: seams visible and cyan, sky gradient correct, HUD legible, nothing clipped at phone size.
- Frame rate is not judged here (software WebGL). Draw calls (`renderer.info.render.calls`) must be 8 or fewer during play.

---

## 11. Risks and mitigations

1. Generation time on phones. Measured 2.4 to 5.0 s per tower in Node on this machine; a phone may take 10 to 15 s. Mitigations already designed in: time-sliced generation with a progress bar, a local cache keyed by tower id and generator version, early exit in `attempt`, policy early-out. If it is still too slow, raise `sweepStepTicks` from 6 to 8 (75 slots, 67 ms resolution) before anything else; do not drop variants.
2. Solver and game drifting apart. The bot must call the same `stepPlayer` with the same `CFG`; `test-sim` and `botClimb` exist to catch any divergence. Never add a second physics path for the player (for example a special case in the shell).
3. First-person jumps are hard to judge. Mitigations: 0.25 m ledge forgiveness, 0.35 m toe catch, the inset outline on every top face, blocks never smaller than 0.8 m half extent, and a faint landing marker: a small ring projected on the surface directly below the player while airborne (shell only, drawn as a second tiny instanced quad; included in the draw-call budget of 8).
4. Audio and simulation falling out of step after a hitch. The simulation is the master and the audio anchor resets beyond 40 ms of error; landing notes are event-driven so they are never late relative to the picture.
5. A human may find a window the bot calls fair too hard, since the bot steers perfectly. The variants cover press timing and aim error; the remaining lever is `wMinTop` (300 ms). If playtests of section 6 feel unfair, raise it to 400 before changing anything else.
6. Rotor carry without turning the camera can surprise. The Rotor is introduced only in section 5 and the How to play panel says so. Do not rotate the camera with the block.
7. Local storage may be unavailable or full (ghosts are the largest item). All access is guarded; ghosts are capped at 4 and dropped first.
8. Pointer lock quirks: losing the lock always pauses; Build mode never uses the lock; touch never requests it.
9. Not validated in simulation, so the executor must check them with the tests above: the Rest side hop (well inside the reach table: 1.2 m gap, level), rule 6 of placement, the clearance rule with Rests included, the on-beat landing rate for human-like play, and every shader.

---

## 12. Validation performed for this document

Throwaway Node simulations (kept outside the repository, not part of the deliverable) implemented the physics step of section 2.2, the bot and window sweep of section 9.2, the generator of section 9.1 without Rest platforms, and the runner of section 9.4. Results:

| Measurement | Result |
|---|---|
| Full-hold jump | apex 1.52 m, air 617 ms, 4.38 m at sprint, 3.13 m at walk |
| Hold 1 / 4 / 8 / 12 / 20 ticks (sprint) | apex 0.63 / 0.76 / 0.91 / 1.05 / 1.27 m; distance 2.22 / 2.45 / 2.74 / 3.03 / 3.44 m |
| Acceleration | 0 to 7 m/s in 16 ticks over 0.52 m; stop from 7 m/s in 0.52 m |
| Largest robust static gap (1.1 m half-extent blocks) by rise | -1.5: 5.0 m; -0.5: 4.5; 0: 4.2; 0.4: 3.9; 0.8: 3.6; 1.0: 3.3; 1.2: 3.1; 1.3: 2.9; 1.4: 2.8; 1.5: none |
| Same at rise 0.6 for destination half extents 0.6 / 0.8 / 1.1 | 3.8 m for all three |
| 60 towers generated | 60 of 60 succeeded, 0 still-fallbacks, 0 clearance rejections, 20 to 52 parameter retries per tower |
| Generation time (Node) | 2.4 s minimum, 3.4 s median, 5.0 s maximum |
| Runner proof | 60 of 60 towers climbed end to end; par 47.6 to 57.3 s, median 50.0 s |
| Summit height above the Start top | 30.0 to 33.1 m, median 31.2 m |
| Moving-jump windows | 1,054 jumps: minimum 400 ms, median 1,600 ms, maximum 4,950 ms |
| Policy used | sprint with full hold for 2,689 jumps, walk with full hold for 11 |

An earlier variant with the route radius between 6.5 and 11.5 m and depths up to 5 m failed the clearance rule on some seeds (one revolution did not gain enough height); the radius of 11 to 15 m and depth of 1.4 to 2.6 m in this document are the fix, and are what the 60-tower run used.

Not simulated: Rest side platforms, placement validation rule 6, scoring, anything visual or audible.

---

## 13. Changes made during the build

The executor followed this document; where it was silent or did not survive implementation and
testing, the build differs as listed here. Everything below is in the code and covered by the tests.

1. **Block orientation.** `yaw = -theta` did not align blocks with the route (with the step function's
   `toWorld`, local x pointed at an arbitrary angle), so square blocks met their neighbours corner
   first and the Rotor's "0.7 along the route" assumption was false. Route blocks now use
   `yaw = theta + dir * pi/2`: local x runs along the route, local z points at the Needle, and the
   "along" half extent is simply `hx`. Placed blocks use `yaw = direction` (local x along the approach).
2. **Exactly periodic motion.** `pose` works in half-ticks (`h = 2*tick - 150*o`), so half-beat
   offsets stay integral, and the Rotor's period count is taken mod 2 (the plank is symmetric under
   a half turn). `pose(b, t)` is now bit-identical to `pose(b, t + 600)` for every kind (the design's
   own test required this; with `tick/75` and an unbounded rotor yaw it did not hold).
3. **Consecutive blocks never touch.** Nothing stopped a Slider (travel up to 5 m) or a Rotor (2.3 m
   half length) from sweeping through the block before it. The generator now samples both footprints
   over the whole cycle and requires 0.6 m of horizontal air at every tick (more than the two 0.25 m
   ledge zones, so landing zones never overlap). On a violation it lengthens the gap by 0.35 m and
   shrinks the travel by 20 % and retries. Placement applies the same test against the old top and
   reports it with the clearance message.
4. **Backtracking.** With the changes above, 4 of 200 seeds hit a slot that no retry could fix (a
   still block after a moving one whose window stayed under `Wmin`; a junction whose Rest failed rule C
   on both sides). The generator now backtracks: it discards the previous slot and lays it out again
   (up to 12 times per tower, deterministic for the seed). 200 of 200 seeds now generate.
5. **Rest side.** A Rest is tried on the Needle side first and, if rule C refuses it, on the outer side.
6. **Jump buffer 15 ticks instead of 14.** The literal step decrements the buffer on the press tick
   and the jump fires on the first grounded tick after landing, so with 14 a press 13 ticks before the
   landing tick was lost. With 15 the design's test holds (13 ticks before: fires; 15: does not). The
   bot never relies on the buffer, so no solver number changes.
7. **Reach table at rise 1.5.** The toe catch makes a 1.5 m rise reachable across a gap of 0.5 m or
   less; the test now checks that, and that 1.6 m is unreachable. Generated and placed rises are capped
   at 1.2 m, so nothing depends on it.
8. **The prover drives the real game loop.** `proveTower` runs `newRun` + `stepRun` (practice mode)
   with the bot controller, without resetting the player between jumps. Before each jump the bot walks
   back to the block's centre and waits for a launch slot inside a run of good slots (up to 6 slots
   are tried; a failed try is rolled back with a run snapshot). Par is the tick at which that
   continuous run lands on the top. `__game.botClimb` uses the same driver on the live run, so its
   time equals par exactly when started at tick 0 (checked in `test-sim` and the Playwright test).
9. **Solver bug in the throwaway simulation.** It kept a later policy only when `runLength * 25 >
   best.w` (half the intended comparison). The build compares windows in ms.
10. **Tower cache** keeps the sweep arrays (as '0'/'1' strings, about 5 KB) so that loading from
    cache needs no solver work; the design said to drop them.
11. **Seeds typed as plain integers** (up to 2^32 - 1) are used as the seed directly; any other text
    is hashed with FNV-1a.
12. **Night limit** is computed from the par of the whole route including placed blocks, so a tower
    that has grown gets a little more light.
13. **Scoring details the design left open.** The Summit and placed blocks count as chain and height
    before the bank. Rest platforms add no chain. A bank event is only reported when something was
    pending or the checkpoint changes. The lost amount on a fall is `round(100 * pending * M)`.
14. **Visuals.** The underside of a monolith fades toward a darkened haze colour instead of becoming
    transparent: dithered transparency read as jagged teeth in screenshots. Stars are drawn with depth
    testing at the far plane so they never show through blocks. The ghost (head plus trail) is a
    single `Points` draw call. Draw calls in play: 6 (7 with the ghost, 8 with the landing marker).
    The title camera orbits at 52 m with a 62 degree FOV and, on wide screens, turns the tower to the
    right of the menu: at 34 m the tower filled the screen behind the buttons.
15. **Placement rule 6** turned out to be pre-empted in practice: any block close enough to obstruct the
    previous jump already fails rule 3 or the no-touch rule. It is kept (and unit-tested directly) as a
    last line of defence for untrusted stored data.
16. **Generation runs in a module worker** (falling back to 12 ms main-thread slices), so the title
    scene keeps animating while a tower is raised.

17. **Rotor carry across the half-turn wrap (bug fix, verification pass).** Because the Rotor's yaw is
    stored mod a half turn (item 2), it drops by pi at some period boundaries. The carry step mapped the
    player through that jump, mirroring anyone standing off-centre to the other side of the pivot in a
    single tick (measured: 4.7 m in one tick, a "carry speed" of 562 m/s). The carry now uses the true
    rotation of the tick (`physics.js`, step 1). Peak carry speed on a P=2 rotor corner is now 17.65 m/s,
    the analytic bound for that radius.
18. **Toe catch from the side (bug fix, verification pass).** The design's "falling feet up to 0.35 m
    below a top snap onto it" did not work for arrivals from the side: the body (radius 0.30 m) touched
    the side before the centre was inside the landing area (ledge forgiveness 0.25 m), so the side
    push-out usually won. At sprint speed a short arrival landed on about 1 tick position in 7 (a
    17.5 cm "lottery band"); at walking speed never. Now a falling body that touches the side while
    moving toward the block, with its feet within `toeCatch` below the top, lands and is stepped in onto
    the supported area. Walking off an edge never snaps back (tested). Effects, all measured
    (`tests/verify-solver.js`): robust static reach is 4.44 / 4.20 / 3.91 / 3.74 / 3.56 m at rise
    0 / 0.4 / 0.8 / 1.0 / 1.2 (was 4.2 / 3.9 / 3.6 / 3.3 / 3.1), and the highest catchable rise is
    1.86 m (apex 1.52 + toe catch; was about 1.5). The game still never asks for more than 1.2 m.
19. **Generator reach constant follows the measurement.** Gaps are sized as a fraction of "the measured
    robust reach" (3.2); that is now `CFG.tower.reach = [4.45, 0.73]` (reach = 4.45 - 0.73 rise; was
    4.2 - 0.9 rise), and the largest gap is `reach - 0.1`. `verify-solver.js` fails if the constant and
    the measured reach drift apart by more than 6 cm. `generatorVersion` is 5, so cached towers are
    regenerated.
20. **Key presses are applied at the tick they happened (frame-rate independence).** The shell used to
    read the keyboard once per frame and feed that state to every tick of the frame, so a jump press
    could land up to one frame (33 ms at 30 Hz) early or late, results differed between 30, 60 and
    144 Hz, and a tap shorter than a frame (measured: a 9 ms tap at 30, 45 and 60 Hz) was lost.
    `src/core/frameclock.js` (shared by the shell and the tests) now gives every tick the wall-clock
    instant it stands for and applies time-stamped key edges at the first tick at or after them; a
    press and release between two ticks still counts for one tick. Scripted climbs are now
    bit-identical at 30, 60, 144 and 240 Hz and with uneven frames.
21. **Deterministic layout repair.** If a seed's layout cannot be completed or proven, it is laid out
    again from a salted random stream (up to 4 attempts), so a daily tower can never fail to appear.
    In the 500-tower verification run no tower needed it.

### 13.1 Measurements of the build

From `node tests/sim-towers.js 60` and `node tests/test-generator.js 200` on the build machine:

| Measurement | Result |
|---|---|
| 200 towers (seeds 7919k + 13) | 200 of 200 generate, every jump window >= `Wmin(d)`, rule C and the no-touch rule hold for every pair, every Rest hop proven both ways, every tower climbed end to end; 52 still-fallback slots of 9,000 (0.6 %) |
| Par (200 towers) | 45.5 to 57.2 s |
| Summit above the Start top (200 towers) | 29.4 to 33.4 m |
| Generation time, Node, 60 towers | 2.4 s minimum, 3.6 s median, 6.3 s maximum |
| Jumps onto or off a moving block (60 towers) | 1,929 jumps; window minimum 400 ms, median 2,900 ms, maximum 5,000 ms |
| Kinds per tower (60 towers) | still 20.8, slider 9.0, sinker 6.2, breather 4.6, rotor 3.5 (plus the Summit) |
| Jump metrics (`test-physics`) | apex 1.520 m, air 74 ticks, sprint 4.375 m, walk 3.125 m, tap apex 0.630 m, 0 to 7 m/s in 16 ticks |
| Static reach (`test-solver`) | rise 0 / 0.4 / 0.8 / 1.0 / 1.2: 4.2 / 3.9 / 3.6 / 3.3 / 3.1 m |

The table above is from the build, before the verification pass (items 17 to 21). Current numbers,
including the 500-tower run and the reach after the toe-catch fix, are in `tests/VERIFY.md`.

## 14. Changes after the four-lens review (round 2)

Each item names the review finding it answers. Measured numbers are in `tests/VERIFY.md` section 8.

**Rules and generator (generatorVersion 6).**
- *Moving blocks were rarely timing jumps.* Sinkers on the route are now risers: the jump targets the
  sinker's LOW top (rise as before) and its home top sits `D` higher, at least 1.95 m above the block
  before (`CFG.tower.riserHome`, `riserDrop` 1.4 to 1.8 m), out of reach (max catchable rise 1.86 m), so
  it can only be boarded while down and then lifts you. Breathers shrink to 20 % (`breatherCore`, was
  45 %); they stay solid at the centre because a breather that vanished would make "arrive, then wait
  for the next jump" impossible to prove. Rotors are spaced by their long half (2.3 m) and their gap is
  at least `reach - 1.6 + 0.15`, so side-on they are out of reach. The too-easy re-roll now starts at
  d = 0.15 (was 0.35), from 3,500 ms (was 4,500), with 6 re-rolls (was 3) and a 0.12 step (was 0.07).
  Any-time share of moving jumps by section: 56 / 14 / 8 / 6 / 4 % (was 90 / 68 / 62 / 47 / 25 %).
- *Chain farming after a bank.* The chain grows only for blocks above the highest platform banked so
  far (`score.chainFloor`, never lowered), once each between banks/falls. A re-climb after a fall still
  rebuilds the chain (its metres are not paid twice, as before).
- *On-beat rule only true for level jumps.* A landing is on the beat if the take-off OR the landing is
  within 9 ticks of a beat (`run.flightJump` is the tick of this flight's jump).
- *x8 cap reached at chain 28.* `chainStep` 0.15 (was 0.25): the cap needs 47 steps.
- *Rhythm reward that survives banking.* Beat streak: consecutive on-beat landings on new height pay
  10 x streak (cap 16) straight into banked; an off-beat landing or a fall resets it.
- *Growing towers strangle themselves.* Every 6th added block (`seq % 6 == 0`) is a checkpoint that
  banks like a Rest (amber seams), and each added block adds 20 s of light beyond the 12-minute cap.
- *Rising sinker ejected the player sideways.* `stepPlayer` step 7 also lands a body whose feet a top
  that rose this tick has overtaken, whatever the sign of vy. Regression: `test-physics.js` and the new
  random-input property test `tests/fuzz-physics.js` (both fail with the old code).

**One more block.**
- The panel's distance is now the edge-to-edge GAP (1 to 4.5 m) from the swept footprint of the block
  you stand on to the new block's swept footprint, so no choice can touch the old top. Stored blocks
  carry `v: 2`; `v: 1` blocks are checked against the old centre-distance grid. The no-touch rule has
  its own message. A refused choice gets a "nearest valid spot" suggestion (bisecting the gap, then the
  rise, at most 8 solver runs). Placing proves the whole tower on a copy before `append`.
- `BlockStore.truncate(towerId, keepCount, expectedCount)`: after re-validation drops blocks the stored
  chain is cut to match, so later appends no longer conflict forever.
- Re-validation, build checks and placing run in the generator worker (`core/service.js`), and the
  validated tower is cached in memory per tower and stored chain.

**Shell.** HUD above the touch layer (pause and mute take taps); buttons in the touch layer keep their
click; the touch controls follow the last input instead of the device; pause is a no-op unless the run
is live and resume routes to the Summit / Night screen; best height and score are saved on every run
end; best time is tied to the tower's placed-block count; hints are one flag each with a queue; a Rest
decision line on junctions; KEEP CLIMBING (practice) after nightfall; CANCEL on the loading screen; the
pause menu shows what leaving loses; How to play resets its scroll and hides the pause menu; build panel
with a scrolling body and an opaque footer (side column on landscape phones); two-line build status
(verdict, then the signature); brighter build ghost; short-height title layout; title toggles show
their state; per-kind seam colours, slider arrows, dashed outlines of where a block goes, a seam
countdown before each action; wider seams on Low; taller far dune ridges.

**Not changed.** Junctions do not become respawn points (the brief defines checkpoints as banking).
Engine-independent trigonometry for the generator is not done (see README known limits).

## 15. Changes after the third review round

- **Quality switch.** The renderer and canvas are created once; a quality change only changes pixel
  ratio, seam width, seam halo, dunes and stars. Replacing the canvas had released pointer lock (so
  the automatic Low fallback paused the game) and leaked a WebGL context per switch. MSAA is fixed by
  the quality in use at page start.
- **First climb.** `generateTowerSteps(seed, id, { sections })` lays out a shorter plan. The first
  climb is a fixed tower (`FIRST_CLIMB` in `core/daily.js`, sections `[6, 6]`, id `first-climb`) whose
  difficulty is that of the bottom of a full tower (slot difficulty is still measured against 45
  blocks). It leads the title until it has been summited once, and its summit offers ONE MORE BLOCK.
- **Melody.** `walkMelody` reflects off its section range instead of clamping and never repeats a
  note; section 1 rises. Same random stream as before, so only the notes changed: `generatorVersion` 7.
- **Beat readability.** Beat ring 44 px with a 2.5 px stroke and a bigger flash on the two downbeats of
  the cycle; larger pips; the seams of the next block on the route pulse on every beat.
- **Jump buffer** 16 ticks (a press up to 116.7 ms before landing fires; 125 ms before the jump).
- **Shell fixes.** Signature labels each use their own pose (they all showed the last block's spot) and
  are kept a line apart; KEEP CLIMBING restores the music; RESTART TOWER after KEEP CLIMBING is a normal
  run; stored settings and records are validated; a lasting title notice when storage fails or stored
  blocks are dropped; portrait on a phone pauses the run under the rotate prompt and landscape resumes
  it; compact end screens on short landscape screens; the load bar has no width transition.
