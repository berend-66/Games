# One More Block: verification report

All numbers below come from the commands listed with them, run on the build machine (4 cores, Node,
headless Chromium with software WebGL). Every harness was re-run on 2026-11-29 after the third review
round (section 9: generatorVersion 7, jump buffer 16 ticks); where a number changed it was replaced.
Nothing here is estimated unless it says so.

| Harness | Command | Result |
|---|---|---|
| Controller | `node tests/verify-controller.js` | 32 of 32 checks pass |
| Solver | `node tests/verify-solver.js` | 13 of 13 checks pass |
| 500 towers | `node tests/verify-towers.js 500 3` | 500 of 500 generated, proven and climbed; 0 problems (790 s on 3 threads, machine shared) |
| Placement fuzz | `node tests/verify-placement-fuzz.js 3000 3` | 3,000 placements; 990 accepted, every one reached by the runner bot; 416 of 416 off-panel and 187 of 187 tampered blocks refused (251 s) |
| Physics fuzz | `node tests/fuzz-physics.js` | 12 of 12: random-input episodes on 3 towers, no teleports, snaps or overlaps |
| Browser | `node tests/verify-browser.js` | 22 of 22 checks pass, screenshots inspected |
| Playtest | `node tests/playtest.js` | 36 of 36 checks pass |
| Round-3 regressions | `node tests/regress-browser.js` | 23 of 23 checks pass (section 9) |
| Unit tests | `test-physics` 13, `test-blocks` 16, `test-solver` 9, `test-scoring` 28, `test-storage` 15, `test-sim` 15, `test-placement` 23, `test-generator 60` 20 | all pass |
| Batch statistics | `node tests/sim-towers.js 60` | 60 towers; par 50.3 to 77.5 s; summit 35.2 to 47.1 m; moving-jump windows 300 ms minimum, 1,300 ms median |

## 1. Controller (`verify-controller.js`)

The reference values are computed in the test from `CFG` alone: a closed form where one exists, and a
6-line reference integrator written from the rules text otherwise. The game's `stepPlayer` is then
compared against them.

| Quantity | Reference | stepPlayer |
|---|---|---|
| Full-hold apex | discrete closed form n V dt - g dt^2 n(n+1)/2 = 1.520417 m (continuous v^2/2g = 1.5577 m, minus the Euler bias v dt / 2 = 3.75 cm) | 1.520417 m (equal to 1e-9) |
| Air time | reference integrator 74 ticks = 616.7 ms (continuous 628.8 ms); one beat is 75 ticks | 74 ticks |
| Flat range, sprint / walk | v x 75 ticks = 4.3750 / 3.1250 m (continuous 4.40 m at sprint) | 4.3750 / 3.1250 m |
| Variable height, hold 1 / 4 / 8 / 12 / 20 / 30 ticks | apex 0.630 / 0.757 / 0.911 / 1.048 / 1.269 / 1.449 m | identical (apex and air ticks) |
| 0 to sprint speed | ceil(7 / (55 dt)) = 16 ticks (133 ms), 0.517 m | 16 ticks |
| Sprint to stop | closed form 0.5156 m | 0.5156 m in 19 ticks |
| Reach from an exact take-off point, rise -1 / 0 / 0.4 / 0.8 / 1.2 / 1.5 m | closed-form landing rule: 5.375 / 4.850 / 4.615 / 4.325 / 3.975 / 3.625 m | identical to 5 mm |
| Highest catchable rise | apex + toe catch = 1.870 m, less the last tick: 1.86 m | 1.86 m |

Coyote time and the jump buffer, tick by tick (1 tick = 8.33 ms):

| Rule | Measured | Design |
|---|---|---|
| Coyote | a press 1 to 12 ticks after leaving the edge jumps (tap or held), 13 or more does not: **100.0 ms** | 100 ms |
| Coyote jump strength | full take-off speed (8.7833 m/s after the jump tick's gravity) even on the last tick | - |
| Buffer (`jumpBufferTicks` 16, raised from 15 in round 3) | a 1-tick press 0 to 14 ticks before the landing tick fires on the first grounded tick; 15 or more is dropped: **116.7 ms before landing**, 125.0 ms before the jump | about 120 ms |
| Buffered press released before landing | a short hop (apex 0.586 m); held through the landing it is a full jump (1.520 m). This is variable jump height working as designed, but a player who taps early gets a small jump | - |
| Air jump | a second press in mid-air never fires (it is buffered for the landing instead) | - |
| Walking or sprinting off an edge | never snaps back onto the block (0 re-landings in 6 directions and speeds) | - |

Frame-rate independence, through the shell's own frame-loop code (`src/core/frameclock.js`, which
`main.js` now calls). A scripted climb with millisecond key time stamps (W, Shift, three jumps, one a
9 ms tap) onto a slider and a sinker:

| Frame pacing | Shipped loop | Old loop (keys read once per frame) |
|---|---|---|
| 30 Hz | identical | jumps at ticks 42, 122; the 9 ms tap was lost |
| 60 Hz | identical | jumps 45, 123; tap lost |
| 144 Hz | identical | jumps 46, 123, 278; landings 104 / 187 / 303 |
| 240 Hz | identical | jumps 46, 124, 278 |
| 45 Hz, frame times +-60 % random | identical | jumps 45, 122; tap lost |
| 90 Hz, frame times +-40 % random | identical | jumps 45, 124, 278 |

"Identical" means all 480 ticks of position, velocity and support are bit-identical (jumps at ticks
46, 124, 279; landings on the slider at 105 and the sinker at 188 and 306). A 3 ms tap that falls
between two ticks still gives exactly one jump at 30, 60 and 144 Hz. A 200 ms hitch runs exactly 12
ticks in that frame (the world slows rather than skipping). One limit: a key edge that falls exactly
on a tick instant (to within floating-point rounding) can resolve to either neighbouring tick.

Carry on moving blocks (player standing 5 cm from a corner for a full 600-tick cycle):

| Block | Grounded throughout | Max drift from the local spot | Peak carry speed (analytic bound) |
|---|---|---|---|
| Slider P=2, A=1.5 | yes | 1.7e-15 m | 7.20 m/s (7.20) |
| Slider P=8, A=5 | yes | 4.5e-15 m | 6.00 m/s (6.00) |
| Sinker P=2, D=1.6 | yes | 0 | 7.68 m/s (7.68) |
| Rotor P=2 | yes | 4.0e-15 m | 17.65 m/s (17.66); was 562 m/s before fix 6.1 |

Also verified: walking on a moving slider gives the same displacement relative to the block as on
still ground (to 1e-9); jumping off a slider moving at 7.19 m/s inherits none of its velocity; a
player at the outer edge of a Breather loses support 175 ms into the shrink while one on the core
never does; a player 2 m out on a Rotor stays 2 m from the pivot (error 3e-15 m).

## 2. Solver (`verify-solver.js`)

### 2.1 Static gaps: solver, independent reference model, closed form

Largest gap (edge to edge, 1.1 m half-extent blocks) per clumsy variant, sprint policy. "Reference" is
a re-implementation of the bot and the landing rule inside the test (DESIGN.md 2.2 and 9.2), sharing
no code with `stepPlayer` or `bot.js`. "Closed form" is
`gap = v T(rise - toeCatch) + radius - (hx - take-off point)`, `T(h) = V/g_rise + sqrt(2(H - h)/g_fall)`.

| Rise | nominal (solver / ref / closed) | early | late | left = right | Robust (jumpWindow > 0) |
|---|---|---|---|---|---|
| 0 | 4.79 / 4.79 / 4.83 | 4.44 / 4.44 / 4.46 | 5.37 / 5.37 / 5.38 | 4.78 / 4.78 | **4.44** (early binds) |
| 0.4 | 4.55 / 4.55 / 4.59 | 4.20 / 4.20 / 4.22 | 5.08 / 5.08 / 5.14 | 4.54 / 4.54 | **4.20** |
| 0.8 | 4.26 / 4.26 / 4.31 | 3.91 / 3.91 / 3.94 | 4.79 / 4.79 / 4.86 | 4.25 / 4.25 | **3.91** |
| 1.0 | 4.09 / 4.09 / 4.15 | 3.74 / 3.74 / 3.78 | 4.67 / 4.67 / 4.70 | 4.08 / 4.08 | **3.74** |
| 1.2 | 3.91 / 3.91 / 3.98 | 3.56 / 3.56 / 3.61 | 4.44 / 4.44 / 4.52 | 3.90 / 3.90 | **3.56** |

Solver and reference agree to the centimetre in all 25 cells; the continuous closed form is 1 to 8 cm
above (it ignores tick quantisation). The robust reach equals the minimum over the five variants, and
the early take-off (0.45 m before the edge) always binds. Destination size does not matter: at rise
0.6 the robust gap is 4.03 m for half extents 0.8, 1.1 and 1.4. `CFG.tower.reach` (4.45 - 0.73 rise)
is within 6 cm of these values at every rise and the largest gap the generator lays (reach - 0.1) is
below them.

### 2.2 Moving destinations: predicted window vs solver, slot by slot

For destinations whose centre does not move, the reference model's flight paths plus the analytic
block pose predict which take-off ticks work. Compared with the solver over the whole cycle:

| Case | Predicted window | Solver, every tick | Solver sweep (50 ms) | Slots that agree |
|---|---|---|---|---|
| Sinker P=4 D=1.2, rise 0.9, gap 4.0 | 1,517 ms | 1,517 ms | 1,500 ms | 100 of 100 |
| Sinker P=2 D=1.6, rise 1.1, gap 3.9 | 775 ms | 775 ms | 750 ms | 100 of 100 |
| Sinker P=8 D=0.8, rise 0.6, gap 3.0 | any time | any time | 5,000 ms | 100 of 100 |
| Breather P=8, rise 0.3, 6.2 m | 2,592 ms | 2,592 ms | 2,600 ms | 100 of 100 |
| Breather P=4, rise 0, 6.4 m | 1,383 ms | 1,383 ms | 1,400 ms | 100 of 100 |

Agreement is 100 % at every tick (600 of 600) in all five cases.

### 2.3 Sub-slot integrity, every kind

The solver samples take-off every 6 ticks. Here every tick of the cycle was tried:

| Case | Sweep | Tick-resolution window | Failing ticks between good samples |
|---|---|---|---|
| Slider across, P=8 A=5 | 1,450 ms | 1,483 ms | 0 of 280 |
| Slider along (toward and away), P=4 A=3 | 1,450 ms | 1,433 ms | 0 of 280 |
| Slider diagonal, P=8 A=5 | 3,000 ms | 2,992 ms | 0 of 295 |
| Sinker P=2 D=1.6 | 800 ms | 800 ms | 0 of 300 |
| Breather P=8 | 2,450 ms | 2,458 ms | 0 of 240 |
| Rotor P=2, reachable only end-on | 1,300 ms | 1,300 ms | 0 of 250 |
| Rotor P=4, 1 m off axis | 2,600 ms | 2,592 ms | 0 of 255 |
| From a slider onto a still block | 1,150 ms | 1,150 ms | 0 of 220 |
| From a rotor onto a still block | 850 ms | 867 ms | 0 of 160 |
| From a sinker onto a still block | 1,500 ms | 1,533 ms | 0 of 290 |

The reported window is never more than one sample (50 ms) longer than the true one. Holes shorter
than a sample do exist in generated towers, though: see 3.4.

## 3. 500 towers (`verify-towers.js 500 3`, generatorVersion 7)

Seeds 1 to 300 plus the 200 daily towers from 2026-11-29 to 2027-06-16, on 3 worker threads (790 s,
re-run in round 3 while another process used about 2.5 of the 4 cores). Version 7 changed only the
melody notes, so every layout number below is identical to the version 6 run, as expected.

| Check | Result |
|---|---|
| Towers generated | **500 of 500**; 0 needed the layout repair (6.5); the generator backtracked 11 times in total |
| Still fallback slots | 109 of 22,500 (0.5 %) |
| Every jump touching a moving block has window >= Wmin(d) | **16,099 of 16,099** (0 violations); 6,401 static jumps all proven |
| Rule C (headroom) | holds for all 612,500 non-consecutive block pairs |
| Consecutive blocks never within 0.6 m over the cycle | holds for all 22,500 pairs |
| Rest hops proven both ways (>= 800 ms) | 2,500 of 2,500 |
| Cached form (as the browser stores it) re-proves with the same par | 500 of 500 |
| Runner bot through the real game loop, NOT practice (night live) | **500 of 500 reach the summit, each at exactly its par, before nightfall** |
| Par | 48.8 to 80.3 s (median 59.4 s; was 44.7 to 56.7 s: the bot now waits for timed jumps); night limit 490 to 720 s |
| Summit above the Start top | 31.1 to 51.8 m (median 40.9 m; risers add their drop) |
| Kinds per tower | still 20.9, slider 8.9, sinker 6.1, breather 4.5, rotor 3.7, plus the Summit |
| Bot landings on the beat | 37.3 % (the bot ignores the beat; with take-off OR landing counting, this is the "by accident" rate) |

### 3.1 Windows by section (difficulty ramp)

Windows in ms for jumps onto or off a moving block. 5,000 ms means any take-off time works.

| Section | Jumps | Touching a moving block | Wmin(d) required | Min window | 10th pct | 25th pct | Median | Share with any-time window | Moving destinations above Wmax |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 3,000 | 0 (0 %) | - | - | - | - | - | - | - |
| 2 | 3,500 | 2,173 (62 %) | 725 to 825 | 800 | 1,150 | 2,100 | 5,000 | 56 % (was 93 %) | 252 of 1,343 |
| 3 | 3,500 | 2,643 (76 %) | 650 to 725 | 650 | 750 | 1,100 | 1,400 | 14 % (was 68 %) | 14 of 1,744 (was 504 of 1,822) |
| 4 | 4,000 | 3,408 (85 %) | 525 to 625 | 550 | 700 | 850 | 1,400 | 8 % (was 56 %) | 2 of 2,428 (was 1,153 of 2,396) |
| 5 | 4,000 | 3,588 (90 %) | 425 to 525 | 450 | 650 | 900 | 1,200 | 6 % (was 44 %) | 5 of 2,630 (was 956 of 2,539) |
| 6 | 4,500 | 4,287 (95 %) | 300 to 400 | 300 | 550 | 700 | 1,100 | 4 % (was 26 %) | 5 of 3,423 (was 1,042 of 3,376) |

Section 2 (sliders only, the introduction) stays mostly untimed; from section 3 on almost every jump
onto or off a moving block is a timing jump (medians 1.1 to 1.4 s of an 5 s cycle).

### 3.2 Windows by height

| Height above Start | Jumps | Touching a moving block | Wmin(d) required | Min window | 10th pct | 25th pct | Median | Any-time share |
|---|---|---|---|---|---|---|---|---|
| 0-5 m | 4,417 | 826 | 775 to 825 | 800 | 1,200 | 2,500 | 5,000 | 67 % |
| 5-10 m | 3,138 | 2,008 | 650 to 800 | 700 | 1,100 | 1,450 | 2,450 | 39 % |
| 10-15 m | 2,281 | 1,818 | 575 to 725 | 650 | 750 | 1,050 | 1,400 | 12 % |
| 15-20 m | 2,528 | 2,123 | 500 to 675 | 500 | 700 | 850 | 1,400 | 8 % |
| 20-25 m | 2,559 | 2,245 | 400 to 650 | 450 | 700 | 900 | 1,300 | 8 % |
| 25-30 m | 2,433 | 2,211 | 325 to 600 | 400 | 650 | 850 | 1,200 | 6 % |
| 30 m and up | 5,144 | 4,868 | 300 to 550 | 300 | 550 | 700 | 1,100 | 4 % |

No window anywhere is below its stated minimum; the tightest are 300 ms at the top of section 6
(need 300). Towers are taller now (risers), so the last band holds everything above 30 m.

### 3.3 Generation time

Under the 3-thread verification load, with another process sharing the machine, each tower took 1.0
to 16.0 s (median 4.2 s, 95th percentile 9.3 s; the uncontended round-2 run measured median 2.8 s).
The first climb (12 jumps) generates in about 0.7 s in Node. Phone times are not measured.

### 3.4 Clumsy take-offs anywhere inside reported windows

For every jump with a timing sweep, 4 random take-off ticks anywhere inside the reported good runs
(including the 5 ticks between samples) were tried with a random clumsy variant and the tower's full
collision set: **64,393 of 64,396 landed (99.995 %)** (seed-2a block 18, seed-55 block 19,
daily-2027-06-12 block 29; windows 1,200 to 1,650 ms). As in the first round, the misses are real holes
shorter than the 50 ms sampling step. First-round examples, for the shape of such a hole:

| Tower | Jump | Take-off tick | Variant | Window | Ticks around it (1 = lands) |
|---|---|---|---|---|---|
| seed-1t | still -> slider, section 5 | 454 | late | 1,200 ms | 1111000011111 |
| seed-45 | slider -> slider, section 2 | 458 | left | 1,150 ms | 1111100000111 |
| seed-5h | sinker -> breather, section 4 | 473 | late | 3,150 ms | 1111110111011 |
| seed-7k | breather -> sinker, section 6 | 520 | early | 1,150 ms | 1111110010000 |

The proof is unaffected (the runner launches on sampled ticks, and every tower is climbed), but a
reported window is not strictly continuous at tick resolution. Closing these would need a finer
sweep (roughly 2x generation time for 3-tick sampling); not done.

## 4. Placement fuzz (`verify-placement-fuzz.js 3000 3`, edge-to-edge gap rule)

3,000 random placements on 6 towers (2 daily), half aimed out from the Needle, half the gaps from the
far end of the range (3 to 4.5 m); accepted blocks were stacked into chains (longest 8; 780 accepted
placements were on top of earlier placed blocks and 609 from a moving top).

| Outcome | Count |
|---|---|
| Accepted | 990 (still 188, slider 182, sinker 251, breather 182, rotor 187) |
| Refused: clearance (rule 3) | 563 |
| Refused: touching the block you stand on | 0 (the gap is measured from the swept footprint, so no panel choice can touch it) |
| Refused: range (rule 2) | 416 |
| Refused: unreachable (rule 4) | 716 (more than before: half the gaps are drawn from 3 to 4.5 m, near the reach limit) |
| Refused: too tight (rule 5) | 79 |
| Refused: signature (rule 7) | 49 |
| Refused: blocks the jump before it (rule 6) | 0 |
| Tampered stored blocks | 187 of 187 refused |
| Off-panel values (continuous or out-of-range gap, rise, size, period) | 416 of 416 refused by rule 2 |

Every accepted block, all 990, was reached by the runner bot driving `stepRun` from the old top at a
random time of the cycle, left a tower that re-proves end to end, survived the storage round trip and
kept clearance. Clumsy take-offs at random ticks inside accepted windows: 3,960 of 3,960 landed.
Accepted windows: minimum 350 ms for every kind; medians 1,150 ms (slider, breather), 1,200 ms
(rotor), 2,750 ms (sinker), any time (still).

Refusals stay conservative: of 182 reachability refusals re-tried by a perfect player, 99 were
possible at some time and 81 with a window of at least 350 ms. Validation time per placement (Node,
3-thread load): median 114 ms, worst 1.5 s. In the game this now runs in the worker.

## 5. Browser (`verify-browser.js`, Playwright, software WebGL)

| Check | Result |
|---|---|
| WebGL | WebGL 2.0 context on the game canvas (ANGLE / SwiftShader), 1280 x 720; title scene draws 6 calls |
| Scripted climb | the in-page driver uses only `setInput` + `step` (the keyboard path into `stepRun`): 4 hops of 92 to 120 ticks each, pending 2.02 m at x2.00 |
| Fall | walking off the tower: a fall losing 403 points, respawn on the Start checkpoint, pending 0, falls 1 |
| Forfeited height | after re-climbing to the first junction pending is 1.011 m = junction (3.03 m) - block 4 (2.02 m): the re-climbed metres are not paid again |
| Banking | hop to the Rest banks exactly pending x multiplier (100 x 1.01 m x 2.05 in the round-2 run; beat-streak points were already in the bank); the Rest becomes the checkpoint |
| R key | a real key press returns to the Rest checkpoint (event `fall:restart`, falls 2) |
| Win | the runner bot reaches the summit from the Rest through `stepRun` (5,421 ticks) |
| Build panel, by DOM clicks | (round 2: a 4.5 m gap, +1.2 m, 1.6 m block, then a 2 m gap) 7 m, +1.2 m, 1.6 m block: "No jump lands there - bring it closer or lower.", CONFIRM disabled; 4.5 m, +0.6 m still block: "Reachable - any time"; CONFIRM stores block 1 |
| Reload | the tower still carries the placed block; scripted input jumps from the Summit onto it and that wins the run |
| Draw calls in play | 6 (budget 8) |
| Console errors, failed requests, external requests | none (only Chrome's "GPU stall due to ReadPixels" performance warnings from screenshots) |

Screenshots, all opened and inspected, in `/tmp/shots/one-more-block/verify-*.png`: title (sky
gradient, tower with cyan and amber seams, menu legible); first-person climb with HUD (height, dusk
bar, score and gamble line, cycle pips, hint); after the fall ("FELL - lost 403" toast, sun low on the
horizon); banked on the Rest ("BANKED +253", Rest hint); Summit screen (gold medal, new bests); build
panel refused (red ghost and message) and valid (green ghost, CONFIRM lit); signed screen with the
magenta block and its "one more block - Verifier" label; the placed block seen from the Summit after a
reload. The only odd element is the "Click to look around" prompt in every play shot, which is
correct: headless runs never get pointer lock.

`tests/playtest.js` (36 checks) and `tests/regress-browser.js` (23 checks, round 3) are listed in the summary table at the top with their current counts.

## 6. Changes made because of this verification

1. **Rotor carry mirrored the player (bug).** At the Rotor's half-turn yaw wrap the carry step moved
   anyone standing off-centre to the opposite side of the pivot in one tick (4.7 m, "562 m/s"). Fixed
   in `physics.js`; peak carry speed is now the analytic 17.65 m/s.
2. **Toe catch did not work from the side (bug against the design text).** The 0.30 m body touched the
   side before the centre was within the 0.25 m ledge forgiveness, so arrivals from the side were
   pushed off; at sprint speed whether a short jump landed depended on the tick phase across a 17.5 cm
   band, at walking speed it never did. Now a falling body moving toward a block, touching its side
   with the feet within 0.35 m below the top, lands and is stepped in. Robust reach rose by 0.24 to
   0.46 m (table 2.1); the highest catchable rise is now 1.86 m (the game never asks above 1.2 m).
3. **Generator reach constant re-measured.** `CFG.tower.reach = [4.45, 0.73]` (was the hard-coded
   4.2 - 0.9 rise), so gaps stay the designed 35 % to 85 % of the real reach; `generatorVersion` went
   to 5 at that point so old caches regenerated (it is 7 now, see sections 8 and 9). A check fails if the constant drifts from the measurement.
4. **Frame-rate dependent input (bug).** Keys were read once per frame; at 30 to 60 Hz a sub-frame tap
   was lost and jump timing varied with the frame rate. Key edges are now time-stamped and applied at
   their tick (`src/core/frameclock.js`, used by `main.js` and `input.js`).
5. **Layout repair.** A seed whose layout fails is laid out again from a salted stream (deterministic,
   up to 4 tries), so a daily tower cannot fail to appear. Not needed by any of the 500 towers; tested
   with a forced failure in `test-generator.js`.

Tried and reverted: raising the "too easy" re-roll budget from 3 to 5 (16 towers): section 4 moving
destinations above Wmax went only from 35 of 74 to 31 of 68, at about 20 % more generation time.

## 7. Off target or not verified

- **Timing pressure in sections 3 to 5** (first round: soft) was fixed in round 2 by changing the
  motions themselves (section 8); any-time shares are now 14 / 8 / 6 / 4 % in sections 3 to 6.
  Whether a 1.1 to 1.4 s median window feels right to humans is not known.
- **Sub-sample holes:** 0.006 % of clumsy take-offs inside reported windows miss (3.4).
- **Humans:** nobody has played it. The bot's on-beat rate is 37 % (take-off or landing); the human
  rate is unknown.
- **Audio** was never heard; **real devices** (frame rate, touch feel, phone generation time) untested;
  Firefox and WebKit untested (same-seed determinism there is unverified).
- **First climb** difficulty and the new beat pulse have not been judged by a human.
- Placement rule 6 never fired in 3,000 placements (it is pre-empted by rules 3 and no-touch); it is
  covered only by the direct unit test.

## 8. Second review round (four lenses: playtest, visual, design, code)

Every finding was reproduced first (reviewer scripts in `/tmp/omb-rev`, `/tmp/ombrev`, `/tmp/omb-review`
were re-run against the old code where they existed), then fixed and covered by a test.

| Finding | Reproduced | Test that now covers it | Result after the fix |
|---|---|---|---|
| Rising sinker ejects the player sideways | `r2.mjs`: P=2, D=1.6, 1.30 m in one tick | `test-physics.js` (318 press timings), `fuzz-physics.js` | 0.000 m/tick worst; with the fix reverted both tests fail (1.30 m; 0.2 to 0.98 m teleports on all 3 towers) |
| Chain farming after a bank | `strat.mjs` seeds 1 to 3 | `test-scoring.js`, `test-sim.js` (3 hops down and back: chain 0) | farm7 / farm14 now earn 11,465 height points against 11,556 for bank-all (was +38 %), and lose time bonus |
| On-beat only true for level jumps | `beat.mjs` air-tick table | `test-scoring.js` | a take-off on the tick counts at any rise |
| Moving blocks rarely timed | `kinds.mjs` | `verify-towers.js` section 3.1 | still -> sinker / rotor / breather any-time share 0 % (was 100 / 71 / 83 %), still -> slider 23 % (was 55 %) on 12 towers |
| Placed chain unwinnable | `place.mjs` | `test-scoring.js`, `test-sim.js` | every 6th placed block banks and saves; night + 20 s per block beyond the cap |
| Cache write demotes the store | `r4.mjs` part D | `test-storage.js` (60k-character quota) | 6 tower caches over quota: store stays persistent, records and blocks reach real storage, an essential write evicts caches first |
| Dropped stored block blocks all appends | `r4.mjs` part C | `test-storage.js` (truncate), shell `loadTower` | the chain is truncated to the valid prefix; next append succeeds |
| Touch: pause / mute / restart dead | `h.mjs` | `playtest.js` phone taps | all three work with real `touchscreen.tap` |
| Hybrid laptop: no mouse look | `i.mjs` | `playtest.js` hybrid context | a mouse click requests pointer lock, touch overlay hides |
| Pause before the Summit screen soft-locks | `d.mjs`, `b1.cjs` | `playtest.js` | P after landing on top: the Summit screen still appears |
| Records only saved on summit / night | `b1.cjs`, `f.mjs` | `playtest.js` | quitting from Pause records best height and score |
| Hint order | `k.mjs` | `playtest.js` | sprint and Rest hints shown after an early on-beat hint |
| Clearance message for the old top / 2.5 to 3.5 m never valid | `sweep.mjs`, `place.mjs` | `test-placement.js` | 0 of 360 gap choices touch the old top; the no-touch case has its own message |
| Build footer overlap, phone landscape panel | screenshots | `playtest.js` geometry checks + screenshots 08b, 19 | body and footer never overlap; landscape panel is a 300 px side column |
| Title clipped on landscape phones | `pl-01` screenshot | `playtest.js` | logo top at 16 px on 844 x 390 |
| Main-thread re-validation | `chain.mjs`, `j.mjs` | (by construction) | runs in the worker; unchanged chains are cached per tower |
| Engine-dependent maths | code reading | `playtest.js` fingerprint check | Node and the Chromium worker agree (V8 only; Firefox / WebKit not available here) |

Screenshots inspected for this round (in `/tmp/shots/one-more-block/`): title desktop and phone, How
to play over Pause, Summit, build panel (refused with suggestion, slider valid with the two-line status,
phone landscape side column), mid-tower view with kind colours, slider arrows and outlines, Low quality,
night screen with KEEP CLIMBING, phone landscape and portrait play, phone pause.

## 9. Third review round (adversarial tester and completeness critic)

| Finding | Fix | Test that covers it | Result |
|---|---|---|---|
| Quality switch replaced the canvas: lost pointer lock, paused the game (also the automatic Low fallback), leaked WebGL contexts | renderer created once; quality changes pixel ratio, seams, halo, dunes, stars | `regress-browser.js` | Q during locked play: still `play`, lock held, 1 canvas; 20 pause-menu toggles: 1 canvas, no context warning; a fresh profile's automatic switch to Low (software WebGL is far over 28 ms a frame) keeps `play` and the lock |
| All signature labels drawn at one spot | each candidate gets its own pose object; labels kept 20 px apart | `regress-browser.js` | three added blocks: labels at y 616 / 421 / 343 on the Signed screen (nearest the centre names the new author), 467 / 420 / 402 in play |
| KEEP CLIMBING left the music silent | `audio.resetMusic()` in the handler | `regress-browser.js` | music scheduler fed by hand (12 x 30 ticks): 3 oscillators before night, 0 at night, 3 after KEEP CLIMBING, `nightMode` false. A weak check: software rendering starves the scheduler, so the counts are small |
| RESTART TOWER after KEEP CLIMBING stayed practice | uses `wasPractice` like CLIMB AGAIN | `regress-browser.js` | practice false, tick 0, falls 0 |
| Stored settings / records unchecked | `cleanSettings`, `cleanRecord` in `main.js` | `regress-browser.js` | `{quality:'banana', muted:'yes', practice:1, sensitivity:99}` gives PRACTICE OFF, SOUND ON, QUALITY HIGH, 2.0x; a record `{bestHeight:'tall', bestScore:1e308}` gives no error and "No climbs of today's tower yet." |
| Storage warning wiped by `setStatus('')`; dropped blocks only in the console | separate `#titleNotice` line; toast on the first run | `regress-browser.js` (localStorage getter throws) | notice still on the title after the tower loads; "PROGRESS CANNOT BE SAVED" toast when the run starts |
| Run kept ticking under the rotate prompt | portrait pauses, landscape or PLAY IN PORTRAIT resumes | `regress-browser.js` at 390 x 844 | tick 97 -> 97 over 1.5 s with the prompt up; back at 844 x 390 the screen is `play` |
| Summit panel taller than a landscape phone | compact end screens under 520 px height (stats in four columns) | `regress-browser.js` | at 844 x 390 the last button ends at 323 px, panel at 336 px, no scroll |
| Signature feature out of reach for new players | FIRST CLIMB: fixed 12-jump tower (sections 1 and 2), leads the title until summited once | `regress-browser.js`, `test-generator.js` | bot summits it in 1,505 ticks; PLACE ONE MORE BLOCK enabled and opens the build panel by a real tap; afterwards today's tower leads. Par 12.4 s, tightest window 1,100 ms, height 6.3 m |
| Beat indicator easy to miss; melody repeats the root | ring 44 px / 2.5 px, bigger flash on downbeats, larger pips, next block's seams pulse on the beat; melody reflects and never repeats, section 1 rises | `regress-browser.js`, `test-generator.js` | ring 44 px; the pulsing block is the next route block; 0 repeated notes in 2,640 pairs (60 towers; 0 in 220,000 pairs over 5,000 seeds by a one-off script); section 1 strictly rising in all 60 |
| Jump buffer 108 ms vs about 120 ms | `jumpBufferTicks` 16 | `test-physics.js`, `verify-controller.js` | press up to 14 ticks (116.7 ms) before landing fires, 15 is dropped |
| Summit-height bound with 0.1 m headroom | bound 25 to 65 m | `test-generator.js 60` | measured 32.6 to 54.9 m |
| VERIFY.md numbers stale (2.2, 2.3, playtest count, generatorVersion) | regenerated from the current `MEASUREMENTS` output | - | breather P=8 2,592 ms, P=4 1,383 ms; sub-slot breather 2,450 / 2,458 ms |
| Load bar lagging its percentage | width transition removed | - | not re-measured (a timing artefact in one screenshot) |
| Solver windows sampled every 50 ms | documented, not changed | `verify-towers.js` jitter | 64,393 of 64,396 clumsy take-offs inside reported windows land (3.4); README states the limit |

Reproduction: the reports' evidence was read and each cause located in the code (shared `P1` pose
object, canvas replacement in `render.js`, missing `resetMusic`, `S.run.practice` in RESTART TOWER,
`Object.assign` of raw settings, `setStatus('')` after the warning, no pause in `updateRotate`). The new
browser checks were written against the reported failure modes but were not run against the pre-fix
code (the folder has no committed earlier version to run them on).

Screenshots inspected for this round (in `/tmp/shots/one-more-block/`): `r-01` Signed screen with three
separate labels, `r-02` three labels in play, `r-03` title with the storage notice, `r-04` phone title
with FIRST CLIMB leading, `r-05` phone portrait pause under the rotate prompt, `r-06` phone Summit with
all buttons visible, `r-07` phone build panel after the first climb, `r-09` first view with the 44 px
ring and pips, plus the playtest set (title, play, Summit, Low quality, phone landscape).
