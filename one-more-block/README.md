# One More Block

A first-person parkour climb up a tower of floating dark monoliths at dusk. The tower is a musical
instrument: blocks slide, sink, breathe and turn on the beat of a soundtrack synthesised in code, and
every block you land on plays the next note of the tower's tune. Reach the top before night falls,
then add **one more block** of your own, signed with your name. A solver checks that your block can
be reached with a fair timing window before it accepts it.

Everything is drawn in code (three.js shaders, DOM, inline SVG) and every sound is synthesised with
WebAudio. There are no image or audio files and no network requests at runtime.

## Running it

It is a static page with no build step. Serve the repository root (or this folder) with any static
file server and open `one-more-block/index.html`:

```sh
python3 -m http.server 8123        # from the repository root
# then open http://localhost:8123/one-more-block/
```

Opening the file directly from disk (`file://`) does not work, because browsers do not load ES
modules from `file://` URLs.

## Controls

| Desktop | Action |
|---|---|
| Click the view | grab the mouse (pointer lock) |
| Mouse | look |
| W A S D or arrows | move |
| Space | jump (hold for a full jump, tap for a hop) |
| Shift | sprint |
| R | back to your last checkpoint (you lose unbanked points) |
| Esc or P | pause |
| M / Q / G / H | mute / quality / ghost / how to play |

Touch (best effort): the left half of the screen is a movement stick that appears under your thumb
(push it all the way to sprint), drag on the right half to look, hold the JUMP button for height.
Pause and mute buttons sit at the top right with the restart-from-checkpoint button below them; all
three take taps. Landscape is recommended; portrait works. The touch controls follow the last input,
not the device: they appear on the first touch and hide again on mouse or keyboard input, so a
touchscreen laptop with a mouse keeps pointer-lock mouse look.

## Rules

- **The climb.** A tower is 45 jumps in six sections, winding around a beam of light (the Needle).
  Sections introduce, in order: still blocks, Sliders, Sinkers, Breathers, Rotors, then everything.
  Gaps grow, rises grow, blocks shrink, more blocks move and timing windows shrink with height.
- **The beat.** 96 BPM. A full level jump lasts one beat (617 ms of air against a 625 ms beat). The
  world repeats every 8 beats; the 44 px ring at the crosshair shrinks onto the dot over each beat
  and flashes on it (bigger on the two downbeats of the cycle), the eight pips at the bottom show
  where you are in the cycle, and the seams of the block you should jump to next pulse on every beat.
  Moving blocks act on beats and half-beats, and each kind has its own sound and seam colour. Their
  seams brighten over the beat before they act, and faint dashed outlines show where they go.
- **The tune.** Every route block has one note of a D minor pentatonic melody, so any order sounds
  consonant. The melody never plays the same note twice in a row (it reflects off the top and bottom
  of each section's range), and section 1 is a rising phrase.
- **Block kinds.** Sliders glide between two outlined end positions. Sinkers are risers: their home
  top is out of reach of the block before, so you board one while it is down and it lifts you.
  Breathers shrink to a small core (20 %) and regrow. Rotors are spaced along their long axis, so you
  can only cross when the plank points your way. Most moving blocks are timing jumps from section 3 on.
- **Push your luck.** A landing is on the beat if you jumped OR landed within 75 ms of a beat (air
  time shrinks with the rise, so the take-off counts too). Each new block above your last bank grows
  a chain (+1, or +2 on the beat); going back down earns nothing. Your multiplier is
  `min(8, 1 + 0.15 x chain)`. New height since your last bank is worth 100 points a metre times the
  multiplier. Stepping onto an amber Rest platform (one easy hop beside each section's last block)
  banks it, saves your place and resets the chain; landing on the junction shows what banking pays
  now and what lies ahead. Falling (or R) sends you back to your last checkpoint and loses everything
  unbanked; height you forfeited is never paid again.
- **Beat streak.** On-beat landings in a row on new height pay 10 points times the streak (capped at
  16) straight into the bank, so rhythm pays even if you bank at every Rest. An off-beat landing or a
  fall ends the streak; the landing note gains a third and then an octave as the streak grows.
- **Nightfall.** The sun sets as you climb. Each tower's night limit is ten times its proven par
  time (clamped to 6 to 12 minutes), plus 20 seconds for every block players have added. Reach the
  top before dark for a time bonus of 20 points per second left. Medals: gold within 2x par, silver
  within 3.5x par, bronze for any summit. If night falls you can KEEP CLIMBING as practice from your
  last checkpoint.
- **One more block.** After a summit (not in practice mode) you place one block: direction (where
  you look), the gap 1 to 4.5 m measured edge to edge from the block you stand on (its whole swept
  footprint), rise 0.3 to 1.2 m, kind, size, period, offset, slide travel and axis or sink drop, and a
  1 to 16 character signature. It is refused unless the jump onto it has a robust timing window of at
  least 350 ms, it keeps 3.4 m of headroom from the rest of the tower, it never touches the old top,
  it does not spoil the jump before it, and the whole tower still proves end to end with it. When a
  choice is refused, the panel offers the nearest gap / rise that works ("Try gap 3.25 m"). The block
  becomes the new top of that tower for every later climb; every 6th added block is a checkpoint
  (amber seams) that banks like a Rest.
- **Towers.** "First climb" is one fixed short tower (12 jumps: sections 1 and 2 only, at the
  difficulty of the bottom of a full tower, par about 12 s). It leads the title menu until you have
  summited it once, so a new player reaches the build panel and places a first block in the first
  session; after that, today's tower leads. "Today's tower" is seeded from the UTC date. "Random
  tower" draws a seed. "Enter a seed" accepts a number or any text. Practice mode has no nightfall,
  keeps no records and does not allow placing blocks. A run continued with KEEP CLIMBING is practice;
  RESTART TOWER from its pause menu starts a normal run again.
- **Records** (best score, best height, best time and the ghost of your best-time climb) are kept per
  tower in local storage. Best height and best score are saved however a run ends (summit, nightfall,
  leaving, restarting, closing the tab). A best time belongs to the tower as it was: once blocks are
  added, the next summit sets a new one. The ghost is a small diamond with a fading trail.

## How it works

```
index.html            canvas, DOM screens, stylesheet
src/config.js         every tuning number (physics, camera, generator, solver, scoring, placement)
src/core/             pure rules, no DOM, importable from Node
  rng.js              mulberry32, FNV-1a hash32, sub-streams
  blocks.js           block motion: pose(block, tick), exactly periodic over the 600-tick cycle
  physics.js          stepPlayer: the one player step used by the game, the solver and the prover
  bot.js              the "slightly clumsy" bot controller (5 variants x 3 policies)
  solver.js           jumpWindow: sweeps launch time over the cycle, returns the robust window in ms
  generator.js        generateTower(seed): rising helix, section rules, rule C clearance, backtracking
  runner.js           proveTower: drives the bot through the REAL game loop (sim.js) to the top
  placement.js        ONE MORE BLOCK validation, nearest-valid-spot search, storage form, re-validation
  service.js          the heavy placement work (load, validate, place) behind one message handler
  scoring.js          bank / chain / multiplier / time bonus / medals / night limit
  sim.js              newRun, stepRun: the whole rule loop, one tick at a time
  melody.js           D minor pentatonic melody and the chord loop
  ghost.js            ghost recording and Int16/base64 encoding
  storage.js          BlockStore and RecordStore interfaces, local and in-memory implementations
  daily.js            daily seed and tower ids
src/shell/            browser only (the only code that imports three.js)
  main.js             boot, screens, frame loop with a fixed 120 Hz accumulator
  input.js render.js sky.js dunes.js monoliths.js needle.js audio.js hud.js screens.js build-ui.js
  gen-worker.js       module worker: generates towers and runs core/service.js (re-validating stored
                      blocks, build-mode checks, placing); the shell falls back to the main thread
  testhooks.js        window.__game
vendor/three.module.js, vendor/three.core.js   three.js r186 (MIT, see vendor/three.LICENSE)
```

**Physics.** Fixed 1/120 s step independent of frame rate (frame time clamped to 0.1 s, at most 12
steps a frame, camera interpolated between steps). Acceleration and friction, air control, variable
jump height (releasing jump raises gravity), faster fall than rise, 100 ms coyote time (12 ticks), a
jump buffer of 16 ticks (a press up to 116.7 ms before the landing tick still fires, 125 ms before the
jump itself), 0.25 m ledge forgiveness, 0.35 m toe catch (also for a body arriving against a block's
side), moving-platform carry (a block's velocity is never inherited when you leave it). Key presses are
time-stamped and applied at the tick they happened on, so play is identical at any frame rate
(`src/core/frameclock.js`).

**Jump solver.** For a jump A to B, the bot starts at rest on A's centre at each of 100 launch times
(every 50 ms over the 5 s cycle) and runs the real `stepPlayer`. A launch time counts only if all five
variants succeed (nominal, jumping 0.45 m early, jumping late inside coyote time, and aiming 0.4 m to
either side). The window is the longest circular run of good launch times. The generator only keeps
jumps whose window is at least `lerp(900, 300, d)` ms (rounded to 25), and re-rolls moving jumps in
the upper tower that are too easy. The finished tower is then climbed end to end by the bot through
`sim.js`'s `stepRun` (the same loop the game runs), and that climb's time is the tower's par.

**Performance.** All blocks are one `InstancedMesh` with one shader (seams computed from local
coordinates); sky, stars, dunes, needle, ghost and landing marker are one draw call each (6 to 8 in
play). Pixel ratio is capped at 2 (High) or 1 (Low, with 0.75 render scale on touch devices); Low also
uses a coarser dune mesh (128 instead of 192 segments), drops noise, star shimmer, seam halo and the
needle band, and draws seams 1.6x wider. The renderer and its canvas are created once: switching
quality never replaces the canvas, so it keeps pointer lock and the run keeps going (MSAA is fixed
when the page starts, from the quality saved then; a later switch to Low keeps MSAA if it was on).
Phones and tablets default to Low. On High, when frames come too slowly or unevenly while climbing,
the render resolution is lowered first and then the game drops to Low for that session (see
Performance below). Towers are generated
in a worker and cached in local storage (the 8 most recent). Re-validating added blocks, build-mode
checks and placing also run in the worker, and a validated tower is kept in memory per tower and
stored chain, so CLIMB AGAIN does not re-check it.

## Performance

What was looked at (November 2026, after "a bit laggy" from a first play) and what changed. The
measurements come from `tests/perf.cjs` (see Tests); its numbers are from Chromium without a GPU, so
they compare versions of the game, not devices.

- **Motion was already smooth.** The 120 Hz fixed step is drawn interpolated: the camera between the
  player's last two positions and every moving block between its last two poses, both by the same
  fraction. A frame-clock simulation at 60, 75, 120 and 144 Hz, with jitter, with dropped frames and
  at 45 fps shows the drawn time follows the wall clock exactly (always one tick, 8.3 ms, behind). So
  the lag was not stepping in the motion code; it was frames arriving late.
- **The GPU was the likely bottleneck.** High draws at up to 2x the screen's pixel density with 4x
  MSAA. On a laptop screen that is 5 to 6 million pixels and 20 to 24 million samples a frame, which
  integrated graphics often cannot fill 60 times a second, and the old fallback only stepped in
  below about 36 fps (28 ms average over 3 s). Now, on High while climbing, the game checks the
  frames every 1.5 s. A window counts as slow when the average frame time is over 21 ms (below about
  48 fps) or when more than 8% of its frames took over 1.5x the usual frame interval. The second
  rule catches a GPU at 50 to 58 fps on a 60 Hz screen: its average looks fine, but it drops several
  frames a second, and that is what feels like stutter. On a slow window the game first lowers the
  render resolution, in steps sized to how slow the frames are: on a 2x screen from a pixel ratio
  of 2 down to 1, and on a 1x screen from 1 down to 0.75. Only then does it switch to Low, and never
  at more pixels than High had come down to. A fast machine never sees a change. Switching quality
  by hand resets the resolution.
- **The automatic switch to Low lasts for one session.** It used to be saved, so a laptop that was
  slow once (on battery, or held at 30 fps by the browser's energy saver) stayed on Low for good.
  Now the next visit starts on High again and the saved quality is only what the player picked. If
  the player picks a quality by hand after the switch, the game leaves that choice alone for the
  rest of the session. After 20 s without a slow window the resolution steps back up one step; if
  that brings a slow window within 5 s, it stays down for the session.
- **The resolution follows the screen.** When the window moves to a screen with another pixel
  density, the canvas is resized and the reduced resolution is kept inside the limits for the new
  screen.
- **The sky no longer shades the whole screen.** It was drawn first, under everything, so its shader
  ran on every pixel and most of them were then painted over by the dunes and blocks. It is now drawn
  after them with the depth test on, so it only runs where it is visible. The picture is identical.
- **The HUD only touches the page when a value changes.** It used to rewrite every number and style
  every frame, which made the browser redo style, layout and paint for the HUD each frame. The text
  shown is the same. The sun on the dusk bar now moves by a transform instead of `left`, so moving
  it no longer needs a layout (layouts per frame in play went from 1.1 to about 0.2).
- **Less garbage in the frame loop**: the ghost trail, the sound-cue search, the fog colour and the
  block glow no longer create new objects every frame, which makes the browser's garbage collection
  pauses (small hitches) rarer.
- **No doubled beat after a hitch, no lost beat after a pause.** When a frame took longer than
  0.1 s the music scheduler resynced and could queue the beat it had just queued again (one hitch
  in twenty). It now keeps what is already queued. Resuming from the pause menu starts the beat grid
  afresh, so the beat that was queued just before the pause (and played during it) is played again
  on time instead of being skipped.
- **Tried and left out, because they changed the picture:** turning MSAA off on 2x screens (the
  thin block outlines turned dotted and the horizon stair-stepped), a fixed pixel budget for High
  (softer on every 2x screen, even fast ones), and putting the beat ring on its own layer (it went
  blurry when it grows on the downbeat). The resolution watcher above only lowers the resolution on
  machines that cannot keep up.

Numbers from `tests/perf.cjs` (480x270 viewport, fake 60 Hz clock; HEAD before this work vs now,
mid-run scene): JS per frame about 0.8 to 1.3 ms before and 0.65 to 0.9 ms after; layouts per frame
1.0 to 1.1 before and about 0.17 after; draw calls 6 both. These are small on any computer: the main
thread was never what made the game stutter. What helps on a real device is the GPU side above.

**Measuring on your own device.** Add `?perf=1` to the address (for example
`.../one-more-block/index.html?perf=1`). A small panel at the top left, under the height, shows the
frame time over the last 2 s (average, 95th percentile and worst, in ms), the frame rate, the JS
time per frame, draw calls and triangles, the drawing-buffer size, the quality (and MSAA) and the
render scale (1.00 is full resolution; lower means the game has reduced it to keep up). At 60 Hz a smooth game shows an
average near 16.7 and a p95 under about 20; a worst value far above the average means hitches.
Without `?perf=1` the panel is never created and costs nothing.

## Storage interface (for a shared backend later)

All persistence goes through two small interfaces. Every method returns a Promise, so a network
implementation can replace the local one without touching the game.

```js
// The ordered list of blocks added to a tower.
BlockStore = {
  list(towerId) -> Promise<PlacedBlock[]>,                     // ordered by seq, starting at 1
  append(towerId, block, expectedSeq)
    -> Promise<{ok: true, seq} | {ok: false, reason: 'conflict', blocks: PlacedBlock[]}>,
  truncate(towerId, keepCount, expectedCount)                  // drop blocks after the first keepCount
    -> Promise<{ok: true} | {ok: false, reason: 'conflict', blocks: PlacedBlock[]}>
}
PlacedBlock = { v: 2, seq, kind, x, y, z, hx, hz, yaw, depth, P?, o?, ax?, az?, A?, D?, author, placedAt }
// v: 2 blocks sit on the edge-to-edge gap grid; v: 1 blocks (older builds) on the centre-distance grid.

RecordStore = {
  get(towerId) -> Promise<{bestScore, bestHeight, bestTicks} | null>,
  put(towerId, record) -> Promise<void>,
  getSettings() -> Promise<object>, putSettings(object) -> Promise<void>
}
```

- `append` succeeds only if `expectedSeq` equals the current count plus one (optimistic
  concurrency). On a conflict it returns the current list; the game reloads the tower and asks the
  player to place again ("Someone added a block first - place yours again.").
- `towerId` is `daily-YYYY-MM-DD` (UTC), `seed-<seed in base 36>` or `first-climb`.
- Blocks read from storage are untrusted: `appendPlaced` re-validates each one in order (range,
  choices, clearance, reachability with a 350 ms window, not blocking the previous jump) and drops the
  first invalid block and everything after it, then re-proves the whole tower. The game then calls
  `truncate` so the stored chain matches the playable one (otherwise every later append would
  conflict). A new block is proved end to end on a copy of the tower before it is appended.
- `makeLocalStore(storageLike)` implements both interfaces over anything with `getItem`/`setItem`
  (`window.localStorage` in the game, a Map-backed fake in tests). Keys: `omb.v1.blocks.<id>`,
  `omb.v1.record.<id>`, `omb.v1.settings`, `omb.v1.tower.<id>` (generated tower cache),
  `omb.v1.ghosts` and `omb.v1.ghost.<id>` (at most 4 ghosts), `omb.v1.towers` (the tower-cache index,
  at most 8). Cache and ghost writes are best effort and never affect the store; when an essential
  write (record, settings, blocks) hits the quota the caches are evicted and the write retried. Only
  if that fails too does the store fall back to memory, and the title keeps a lasting notice
  ("Progress cannot be saved in this browser...") that is also toasted when the first run starts.
  Stored added blocks that fail re-validation are reported in the same notice line.
- Stored settings and records are validated on load (quality must be high or low, flags must be
  booleans, sensitivity is clamped to 0.5 to 2, the signature must pass `sanitizeName`, record
  numbers must be finite and in range); anything else falls back to its default.
- A server implementation needs only `list` and `append` with the seq check, plus running the same
  `validateBlock` from `src/core/placement.js` on the server before accepting a block.

## Tests

Node 18+ (the folder's `package.json` sets `"type": "module"`):

```sh
cd one-more-block
node tests/test-physics.js      # jump metrics, coyote/buffer, frame-rate independence
node tests/test-blocks.js       # periodic motion, carry
node tests/test-solver.js       # static reach table, moving windows
node tests/test-scoring.js
node tests/test-storage.js
node tests/test-placement.js    # every refusal message, re-validation, tampering (about 30 s)
node tests/test-sim.js          # proven runner through stepRun, night, falls (about 10 s)
node tests/test-generator.js 200   # 200 towers: windows, clearance, proofs, par, height (5 to 10 min)
node tests/fuzz-physics.js      # random inputs through stepRun on 3 towers: no teleports, snaps, overlaps (10 s)
node tests/sim-towers.js 60     # batch statistics
```

Verification harness (results and numbers in `tests/VERIFY.md`):

```sh
node tests/verify-controller.js        # jump shape vs closed form, coyote/buffer per tick, frame-rate independence, carry (1 s)
node tests/verify-solver.js            # reach vs closed form and a reference model, moving windows slot by slot (5 s)
node tests/verify-towers.js 500 4      # 500 towers on 4 worker threads, proofs, real runs, windows by height (about 20 min)
node tests/verify-placement-fuzz.js 3000 4   # random placements: accepted => reachable, off-panel => refused (about 10 min)
node tests/verify-browser.js           # Playwright: starts its own server, scripted-input climb, fall, bank, build, reload
```

Browser regression checks for the third review round (quality switch keeps the lock, labels of
several added blocks, KEEP CLIMBING audio and RESTART TOWER, bad stored settings, blocked storage,
phone rotate pause, landscape Summit fit, first climb to the build panel, beat ring size):

```sh
python3 -m http.server 8123 &   # from the repository root
node one-more-block/tests/regress-browser.js
```

Performance harness (Playwright; title screen and a mid-run scene on High and Low): JS time per
frame, long tasks, allocation rate and top allocating functions, style/layout/paint counts, GC pauses,
draw calls, triangles and uploads per frame, shader programs linked by the first jump, a frame-clock
smoothness simulation, a music-scheduler simulation (hitches and pause/resume); `--gpu` adds a GPU-work proxy (software
render time per frame), `--shots dir` deterministic screenshots for before/after comparison:

```sh
python3 -m http.server 8123 &   # from the repository root
node one-more-block/tests/perf.cjs                         # add --dpr 2, --vw 480 --vh 270, --gpu, --shots /tmp/shots/one-more-block/perf/x
```

Browser smoke test with Playwright (writes screenshots to `/tmp/shots/one-more-block/`):

```sh
python3 -m http.server 8123 &   # from the repository root
node one-more-block/tests/playtest.js
```

`window.__game` exposes `ready`, `snapshot()`, `start({mode, seed, practice})` (mode `daily`, `seed`
or `first`), `setManual(on)`,
`setInput({...})`, `clearInput()`, `step(n)`, `teleport(blockId)`, `botClimb({toBlockId})`,
`tower()`, `solve(fromId, toId)`, `build.{open, set, validate, confirm, status, params}` (`set` and
`validate` resolve to the worker's verdict, with a `suggestion` when refused), `setDusk(f)`,
`setQuality(q)`, `render()`, `storage.clear()`, `showScreen(name)`, `drawCalls()`, `look(yaw, pitch)`
and `touchUI()`.

## Known limits

- Not verified by anyone: no human has played the game, no audio has been listened to (the
  soundtrack, cues and landing notes are checked only as scheduled WebAudio nodes), and no real phone,
  tablet or non-Chromium browser has been tested. Difficulty, feel, touch controls and the audio mix
  need a human playtest on a desktop and a phone.
- Tower generation takes about 2.5 to 5 s in Node on a laptop; on a phone the first visit to a tower
  may take 10 to 20 s (it runs in a worker with a progress bar and is cached afterwards).
- "Fair" is the bot's definition: it steers perfectly but must succeed with early, late and off-centre
  jumps. Late-tower windows go down to 300 ms; humans may find some of those hard. See
  `tests/VERIFY.md` for the measured window distribution by height.
- Windows are measured on take-off samples 50 ms (6 ticks) apart, so a reported window can hide a
  single-tick hole between two good samples where a clumsy variant misses. `verify-towers.js` probes
  random ticks inside the reported windows with random clumsy variants and finds such misses very
  rarely (the count is in `tests/VERIFY.md` 3.4); the windows are not proven continuous tick by tick.
- Placed blocks are stored only in this browser. The storage interface is ready for a shared server,
  but no server exists.
- The frame-rate based quality fallback (checked with simulated frame timings), audio timing and touch controls were only exercised in a
  headless browser with software WebGL, not on real phones.
- Rotors carry you round but do not turn your view (deliberate; it is in How to play).
- Same seed, same tower is only verified between Node and Chromium (both V8). The generator uses
  `Math.sin`/`cos`/`atan2`, whose last bits may differ in other engines; before a shared backend,
  compare the tower fingerprints in `tests/playtest.js` under Firefox and WebKit, or store the
  canonical tower server-side.
- Placed blocks from builds before the gap rule (stored `v: 1`) still load, but blocks whose motion
  changed (breathers now shrink to 20 %) may fail re-validation and are then dropped and truncated.
