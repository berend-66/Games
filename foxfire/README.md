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
             sheets.js hud.js dom.js anim.js audio.js
tests/       *.test.js, run-all.js, harness.js + balance.js (balance report, BALANCE.md), smoke.test.js, browser.test.js,
             review.browser.test.js, final.test.js, final.browser.test.js, lib.js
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

## Known limits

- Difficulty is tuned against bots, not people. A careful player that reads every number wins the first night almost always (bot: 95.7%); the higher nights and the medals are the challenge (the Fourth Night stops the careful bot about one night in four, and the casual bot 94 nights in 100).
- Play time is not measured with a person. Runs take 82-91 decisions; a scripted click-through with no thinking time (`decide()` + real clicks and taps, animations at 1x) took 2 min 2 s on desktop and 1 min 40 s on phone viewports. The 20-30 minute target therefore depends on reading time, which is unknown; it may well come in under 20 minutes. The end screen and Best Runs show the time walked so real runs can be measured.
- Audio: the music and ambience start on the first tap and reach the speakers at a peak RMS of about 0.17 in headless Chromium (raised in the final pass, with a compressor). Nobody has listened to it on a phone; how it sounds is untested.
- WebGL is not used. Visuals were judged from headless Chromium screenshots, not on a physical phone.
- Persistence is local only (best runs, legacy ghosts, field notes, settings, autosave). With storage blocked the game still plays, without those features; values of the wrong shape in storage are ignored, and a damaged or hand-edited save is set aside.
- Phone landscape is not laid out: the game shows a "turn the phone upright" card below 480 px of height. At 320 x 480 the map rows are tight (the node discs shrink with them).
- The first night's forest differs from the same seed on later nights (its first region is shaped as a lesson), so a first-time player's "Tonight's Path" is not quite everyone's.
