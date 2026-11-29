# Foxfire

A run-based lantern RPG for the browser. One night, one lantern, one resource. Walk a small cloaked wanderer from dusk to dawn across five regions of a branching forest; every decision is the same question in a different coat: how much light is this worth?

A run is 30 steps and about 85-90 decisions; the aim is 20-30 minutes, but that is an estimate, not a measurement (see Known limits; the end screen shows how long you walked). Portrait-first; works with mouse, touch and keyboard. No build step, no dependencies, no asset files: every picture is drawn with Canvas2D and every sound is synthesised with WebAudio.

## Play

Serve the repository root (or this folder) with any static file server and open `foxfire/`:

```
cd ..                      # the repository root
python3 -m http.server 8000
# open http://localhost:8000/foxfire/
```

(`npx http-server` works the same way.) Opening `index.html` straight from the file system will not work in most browsers because the game uses ES modules.

## Rules in one screen

- **Oil is everything.** It is your health (reach 0 and the dark takes you), your sight, your strength and your money. You start with 13 in a lantern that holds 24.
- **Pick a light, then a path.** Each step you choose Dim (1 oil per 2 Dim steps: a paid Dim step makes the next one free), Steady (1) or Bright (2) and walk one row forward on the node graph. Tap a path to see what each light would show from there (dashed rings on the map, and a "Dim / Steady / Bright shows..." line); after each step a line says what your light showed. Steady reveals what the next row holds; Bright reveals two rows and the details (a shade's name and Dread, a tale's title, a shrine's wares). Dim reveals nothing, but it is the light that gathers **foxfire** (+4 oil). Foxfire on the row ahead glows green whatever light you arrived with, so "flash, then creep" is a real choice: look ahead at Steady or Bright, then step onto the glow at Dim. Walking blind onto a shade you had not revealed is an **ambush**: it drains 2 x its Grasp before you can act.
- **Guttering.** At 8 oil or less, Dim steps are free and more fireflies gather. Two tale choices open only while guttering.
- **Nodes.** Tales (36 short scenes with 2-3 choices each, 108 in all; gambles from 40% to 75%; 30 choices need Dim, Bright, a particular pact (every spirit opens at least one), a guttering lantern or a ghost pact), shades (standoffs), wells (+6, and never below 11; or scry the region), shrines (buy a lasting boon), spirits (offer a pact), and a waystone at the end of each region (rest +5 and never below 10; the fourth waystone is the last lamp and never leaves you below 16; trim the wick for +4 capacity; or commune with a spirit).
- **Standoffs.** A shade has Dread, Grasp and a fixed cycle of intents: Reach (drains Grasp), Loom (drains double), Waver (drains nothing; your Flares hit +2 and Slips get +20%). Each turn: **Flare** (2 oil: Dread minus 2/3/5 by light), **Shield** (costs the shade's Grasp, at least 1 and at most 2: block this turn), **Slip** (free: 55/35/15% by light, +10% per failed try) or **Hold**. Every button shows exactly what will happen, including when it would put your light out or spend your Mercy (the button turns red); at Dim the intent is hidden and the buttons say what a Waver would add. After 9 turns a shade gives up. Bright shows the next intent too.
- **Pacts.** 13 spirits; hold up to 3 (plus one ghost pact). Each bends one rule of the oil economy and asks for something back, e.g. the Fox shows all foxfire but wants 2 Dim steps per region; the Moth makes your Flares stronger but forbids Slipping. A Fox or Stag taken mid-region starts asking from the next region.
- **Mercy.** Once a night the fireflies will not let your lantern go out: you are set to 4 oil instead. At the Threshold the fight then goes on.
- **The Threshold.** At the end of region 5 the Long Dark waits: Dread 36, minus 3 per pact and 1 per 3 discoveries; Grasp 3. You choose the light you face it with, for free, and may "give the forest back its light" (release every pact for +6 oil each). It cannot be slipped (only the Hare may try). Banish it, or outlast it: after 12 turns dawn comes anyway, and every Flare into its Waver brings dawn a turn sooner. From the first waystone the HUD shows **"Dawn needs N"**: the oil you will need on arrival, computed by an exact search over the fight. Once the fight has begun the chip is solved from the fight as it stands ("You can banish it", "You can outlast it" or "Dawn: N short").
- **Score at dawn:** 2 x oil left + 15 x pacts + 10 x discoveries + 50 for dawn + 25 if you banished the Long Dark + 10 per unused mercy + 45 if you never held a pact ("Walk alone" at the gate is the hard road) + the night's tier bonus. **Medals** at 250 / 330 / 400 are shown on the title and end screens.
- **The first night** (no run yet in this browser): the gate offers Owl, Toad and Hare in plain words ("good for a first night", exact rules folded away) and no Walk alone, and region 1 is shaped so every path meets foxfire on its second row and a shown, weak Gloamling on its third. That forest therefore differs from the same seed on a later night.
- **Nights (difficulty tiers).** Each dawn unlocks the next of four nights, chosen on the title screen: the Long Dark gets more Dread and Grasp, every shade more Dread (and Grasp on the Fourth Night), the Mercy goes, you start with less oil and refills have lower floors; each is worth more score at dawn (+25 / +50 / +90). The Threshold forecast includes all of it. Discoveries are named finds in tales, the first foxfire in each region, the first banish of each shade type, Great shades, and spirits and ghosts met.
- **Legacy.** Wanderers you lose are remembered (localStorage). One may wait at a later waystone as a ghost, offering a pact that reflects how they fell, or asking you to light their lantern. A run you abandon from the menu is recorded in Best Runs but leaves no ghost.
- **Modes.** *Tonight's Path* uses the local date as the seed (`foxfire-YYYY-MM-DD`), so everyone gets the same forest today. *Wander* uses a random 6-letter seed, or one you type. Runs autosave after every action; *Resume* appears on the title screen (a save from another version is set aside), and starting a new night asks before replacing it.

## Controls

| | Mouse / touch | Keyboard |
|---|---|---|
| Choose light | the three buttons at the bottom | 1 / 2 / 3 |
| Choose a path | tap a glowing node (touch: tap to preview, tap again or press Walk; mouse: click walks, hover previews) | A / S / D or arrow keys, Enter to walk |
| Standoff | the action buttons | F Flare, S Shield, L Slip, or the number on each button |
| Every other sheet and panel | the buttons on the sheet | the number shown on each button; Enter for the highlighted one; focus moves to the sheet when it opens |
| Journal, menu, sound | the chips and icons in the top bar | J, H, M; Esc closes panels |

The end screen ignores keys for 0.8 s, so a key held through the last turn cannot skip the result. The **?** button opens the menu: *Save and return to title*, *Abandon run*, How to Play, a "tap once to walk" switch and a 1x/2x animation speed switch. Panels close with their X or a tap outside them. On a phone held sideways the game asks to be turned upright.

## Files

```
index.html, style.css
src/rules/   pure, DOM-free rules (no Math.random, Date, DOM or storage)
  rng.js constants.js spirits.js ghosts.js shades.js boons.js tales.js names.js
  mapgen.js derive.js (every modifier) sight.js standoff.js core.js engine.js score.js legacy.js bots.js policies.js
  forecast.js (the Threshold forecast: exact search over the Long Dark)
src/ui/      main.js (router, frame loop, input, window.__game) store.js (localStorage, sanitised) scene.js mapview.js actors.js
             sheets.js hud.js dom.js anim.js audio.js perf.js (the ?perf=1 frame-time box) pacing.js (frame skipping on
             fast screens, lower canvas density on struggling devices)
tests/       *.test.js, run-all.js, harness.js + balance.js (balance report, BALANCE.md), smoke.test.js, browser.test.js,
             review.browser.test.js, final.test.js, final.browser.test.js, lib.js, perf.cjs (performance harness)
DESIGN.md    the design document, with change logs for each pass at the end
package.json only marks the .js files as ES modules for Node; there is nothing to install.
```

## Tests

All tests run with plain Node 18+ from this folder:

```
node tests/run-all.js          # content, mapgen, rules, standoff, determinism, completable, policies,
                               # forecast, review, final, fuzz (about 2 min)
node tests/forecast.test.js    # the Threshold forecast against an exact search through the real engine
node tests/review.test.js      # regressions for every rules finding of the review pass
node tests/fuzz.test.js        # 20,000 maps and 5,000 random-policy runs with invariants checked
node tests/completable.test.js # structural completability of 10,000 maps, dead-end states, termination
node tests/balance.js          # balance report: 33,000 runs: 6 bots, single pacts (500 each), trios, tiers,
                               # first nights, ghost pacts, medals (about 18 min on 4 cores)
node tests/balance.js --write  # ...and rewrite the measured section of tests/BALANCE.md
node tests/smoke.test.js       # Playwright: plays a winning and a losing run through the page via window.__game
node tests/browser.test.js     # Playwright: serves the repo root, plays on phone, desktop and 360 px,
                               # writes screenshots to /tmp/shots/foxfire/
node tests/review.browser.test.js  # Playwright: the review's UI findings (hover, menu, saves, keys,
                               # dates, layout at 360x640 and landscape, Threshold sheet)
node tests/final.test.js       # final pass, rules side: in-fight forecast vs an exact engine search, lethal
                               # previews, save validation, first-night maps, half-price Dim, light preview,
                               # storage sanitising, tiers, medals (also part of run-all)
node tests/final.browser.test.js   # final pass, UI side: Long Dark chip, damaged storage, coach marks vs
                               # sheets at 360x640, standoff fit, end-screen key grace, long seeds, toasts,
                               # first night, light preview, music level, 320 px
node tests/perf.cjs            # performance harness (Playwright + DevTools): frame cost, draw calls, allocations,
                               # style/layout counts per scene; --shots / --diff for before/after screenshots
```

Each test file prints PASS/FAIL lines and exits non-zero on failure.

## Automation hooks

`window.__game` exposes: `version`, `state()` (deep copy), `decide(policy)` (the action a bot would take, without taking it), `snapshot()`, `legal()` (every legal action with a preview), `act(action)`, `forecast()` (the Threshold forecast), `leaveRun()`, `abandon()`, `step(policy)` (one bot action), `autoplay(policy = 'casual', maxActions = 500)`, `newRun(seed, { mode, legacy, firstRun, tier })`, `setSpeed(0 | 1 | 2)` (0 resolves every animation instantly), `setTime(t | null)` (force the sky for screenshots), `screen()`, `toTitle()`, `showOverlay('help' | 'best')`, `visual()` (glow radius, sky t, map lanes, end-panel age), `audio()` (context state, master gain, output RMS), `storage.clear()`, `storage.dump()`. Policies: `heuristic` (the sensible pact-aware player used for the difficulty target), `always-dim`, `always-steady`, `always-bright`, `greedy`, `cautious` (all in `src/rules/policies.js`), and the original `novice`, `casual`, `expert`, `steady`, `sneak` (all-Dim expert), `hunter` (Bright expert, formerly `greedy`).

## Balance

Tuned in three passes; the full report, every change and the reasons are in [`tests/BALANCE.md`](tests/BALANCE.md). Final pass, 33,000 runs on the same seeds:

| Bot | First night | Second | Third | Fourth |
|---|---|---|---|---|
| heuristic (careful: reads the forecast, adaptive light, exact finale) | 95.7% | 92.6% | 87.2% | 74.2% |
| casual (old bot: Steady, loose play, follows the Threshold sheet) | 64.6% | 53.0% | 18.6% | 6.0% |

On the first night: novice (random paths, always Flares) 10.8%, cautious 82.4%, always-dim / always-steady / always-bright 55.1% / 70.3% / 45.8%, greedy 12.5%. Single pacts with the heuristic bot range from 79.6% (Owl) to 96.0% (Stag), 500 runs each, against 72.4% for walking alone (which now scores more than four of the single pacts); in random trios no pact moves the win rate by more than 5 points; each of the six ghost pacts, taken up at the first waystone, changes the win rate by +0.6 to +4.1 points. 93.2% of heuristic runs that fell below 30% of capacity still reached dawn. Medals for heuristic runs: bronze 93%, silver 64%, gold 9%.

## Performance

**What was wrong.** Players saw the game stutter, the fireflies and floating lights most of all. The lights themselves move correctly: every position is worked out from the clock, never nudged a fixed amount per frame or rounded to whole pixels (`node tests/perf.cjs --motion` checks this at 60, 120 and 144 Hz with uneven frames). They stuttered because frames were being dropped. The script behind each frame was cheap (under 1.5 ms). The expensive part was drawing the pixels: the canvas is the size of the screen at twice the pixel density (2880 x 1800 on a 1440 x 900 laptop), and every frame repainted all of it from scratch. In order of cost:

1. The sky was a full-screen gradient, filled anew every frame.
2. The four ridges and their trees were rebuilt every frame from paths of 1,700 to 5,000 segments, along with their bands of mist and the marsh water.
3. The darkness around the lantern was a full-screen radial gradient, filled anew every frame.
4. The map's tinted wash was a large gradient, also filled every frame.
5. Floating numbers and region banners used canvas `shadowBlur`, which blurs the text again on every frame.
6. Separately, a few actions (buying at a shrine, ending a standoff, a waystone) froze the screen for 30 to 65 ms while the Threshold forecast ran its exact search.

**What changed.** The picture is the same: screenshots before and after differ by at most a few levels out of 255 (gradient dithering), apart from things that depend on timing, such as toasts.

- The sky is painted into a strip one pixel wide and stretched across the screen. It only changes from top to bottom, so the result is identical.
- Each ridge layer is painted once into its own bitmap, cropped to the rows it can actually show, and copied to the screen every frame. A layer is repainted only when its colours change by one step of 8-bit colour, and never more than one layer per frame. At rest, the bitmap is drawn at the layer's exact sub-pixel position. While walking, it slides smoothly.
- The darkness is a flat fill outside the lantern's square plus a copy of a gradient picture that is made once.
- The map wash is a stretched one-pixel strip, like the sky.
- Each floating text's soft shadow is blurred once and then reused.
- The canvas is marked opaque, so the browser does not blend it with the page behind it.
- The grass on the stage hill is drawn in one stroke instead of one stroke per blade.
- The forecast search packs its memo keys into numbers instead of building strings. It is about 3 times faster (worst case 48 ms down to 14 ms over a run) and its results are unchanged.
- The far ridges used to jump by up to 2.4 px the moment you took a step. Now they glide to their new place over the walk.

A second pass, after an independent review, dealt with what happens around a step, which is when you watch things move:

- For a second or so after each step the sky changes colour, and a ridge bitmap was repainted on every single frame to keep up (one ridge is a path of up to 5,000 segments). Now no ridge is repainted while walking (the bitmaps slide, and their colours are at most a level or two behind), and at rest at most about 15 a second. In the 1.5 s after a step that is 10 to 12 repaints instead of 21 to 39.
- The lantern twitched as a step started and ended: its swing and the wanderer's bounce switched on and off at once. They now fade in and out with the step (`node tests/perf.cjs --motion` shows the lantern's largest change of speed between two frames: 0.019 px/ms at 120 Hz, was 0.126; 0.018 at 144 Hz, was 0.159).
- The map's lantern light and the fireflies that gather to the lantern used the lantern's place from the frame before, so they trailed it by 2 to 5 px while walking. They now use this frame's place.
- On 120 and 144 Hz screens, scenes where nothing moves quickly are drawn at every second refresh (60 or 72 frames a second); steps, effects and stage changes still use every refresh. Positions depend only on the clock, so nothing moves differently; it halves the drawing work while you read and decide. `?fps=max` turns it off.
- If a device keeps delivering frames late and unevenly for about 6 seconds, the canvas drops from 2 to 1.5 pixels per CSS pixel: slightly softer, about half the pixels to fill. It happens at most once per page load. A steady 30 fps (battery saver), a background tab or the odd hitch does not trigger it. `?dpr=2` keeps full sharpness. It is off in automated test browsers.
- The soft shadow behind floating numbers and banners is now made without relying on how a browser treats text drawn off the canvas (a possible problem on Safari). It looks the same as before (checked against the browser's own shadow at 1x, 1.5x, 2x and 3x: at most 6 levels out of 255 apart).

**Measured** with `node tests/perf.cjs` in headless Chromium with the canvas drawn on the CPU. This measures the cost of drawing a frame, not a real device's speed. Figures are the median processor time per frame, before and after:

| Scene | Before | After |
|---|---|---|
| Title, phone 390 x 844 at 2x | 17.5 ms | 8.7 ms |
| Map in the pines, phone | 24.1 ms | 10.8 ms |
| Map in the marsh, phone | 19.4 ms | 10.0 ms |
| Tale on stage, phone | 18.3 ms | 9.1 ms |
| Map on the ridge, laptop 1440 x 900 at 2x | 54.1 ms | 21.9 ms |
| Title, laptop | 55.8 ms | 18.2 ms |

Second pass, the same measurement taken again under a busier machine (median, two interleaved runs): phone scenes 15 to 21 ms before, 9 to 12.5 ms now; laptop ridge 65 to 68 ms before, 23 to 29 ms now. In the 1.5 s after a step (which here also opens an encounter on the stage), the median frame on the laptop ridge is 34 to 50 ms, against 32 to 52 ms after the first pass; the worst frame fell from 46-148 ms to 43-99 ms. What remains there is drawing the map and the stage at the same time while one fades into the other, not the ridges.

**Checking your own device.** Open the game with `?perf=1` added to the address (for example `.../foxfire/?perf=1`). A small box in the bottom-left corner shows, over the last 2 seconds:

- `frame`: the time between frames (average, 95th percentile and worst) and the frame rate. 16.7 ms is 60 fps.
- `script`: the time the game's own code took per frame.
- `canvas`: the canvas size, its pixels per CSS pixel next to the screen's (`lowered` once it dropped to 1.5) and how often the ridge bitmaps were repainted.
- `screen`: the screen's measured refresh rate, and whether still scenes are drawn at every second refresh.

`frame` counts the frames that were drawn, so on a 120 Hz screen it shows about 16.7 ms while nothing moves. If `frame` is much larger than `script`, the browser is struggling to draw the pixels. The game draws on a 2D canvas, so there is no draw-call count (that figure is only shown by the 3D games). The box costs nothing when it is off. `?live=1` draws everything the old way, for comparison; `?fps=max` draws every refresh; `?dpr=2` (or another number) fixes the canvas sharpness.

## Known limits

- Difficulty is tuned against bots, not people. A careful player that reads every number wins the first night almost always (bot: 95.7%); the higher nights and the medals are the challenge (the Fourth Night stops the careful bot about one night in four, and the casual bot 94 nights in 100).
- Play time is not measured with a person. Runs take 82-91 decisions; a scripted click-through with no thinking time (`decide()` + real clicks and taps, animations at 1x) took 2 min 2 s on desktop and 1 min 40 s on phone viewports. The 20-30 minute target therefore depends on reading time, which is unknown; it may well come in under 20 minutes. The end screen and Best Runs show the time walked so real runs can be measured.
- Audio: the music and ambience start on the first tap and reach the speakers at a peak RMS of about 0.17 in headless Chromium (raised in the final pass, with a compressor). Nobody has listened to it on a phone; how it sounds is untested.
- WebGL is not used. Visuals were judged from headless Chromium screenshots, not on a physical phone.
- Persistence is local only (best runs, legacy ghosts, field notes, settings, autosave). With storage blocked the game still plays, without those features; values of the wrong shape in storage are ignored, and a damaged or hand-edited save is set aside.
- Phone landscape is not laid out: the game shows a "turn the phone upright" card below 480 px of height. At 320 x 480 the map rows are tight (the node discs shrink with them).
- The first night's forest differs from the same seed on later nights (its first region is shaped as a lesson), so a first-time player's "Tonight's Path" is not quite everyone's.
