# Low Tide

A turn-based hex strategy game for one player against the computer, about 10–15 minutes a match.
A small archipelago, a published tide table, and a single question every turn: where will the water be
next round? Sandbars open at low tide and drown anything left on them when the sea comes back.

Everything is drawn in code (Canvas2D) and every sound is synthesised with WebAudio. No build step, no
network requests at runtime, no asset files.

## Running

Serve this folder (or the repository root) with any static file server and open `low-tide/index.html`:

```
python3 -m http.server 8000      # from the repository root
# then open http://localhost:8000/low-tide/
```

Opening `index.html` straight from disk (`file://`) may block ES modules or the AI worker in some
browsers; if the worker cannot start, the AI runs on the main thread with a third of its time budget.

URL parameters: `?seed=N&diff=easy|medium|hard` jumps straight into a reproducible match (the difficulty applies
to that match only and does not change the remembered default; an unknown name is ignored). `daily=1` is honoured
only for today's daily seed. `&debug` shows the AI's search statistics in the desktop log.

**Saving:** the match in progress is saved in `localStorage` after every action and every turn. Reloading the
page (or a phone discarding the tab) resumes it; the title screen offers **Continue**. A saved match of the URL's
seed is resumed even if the URL lost its `daily` flag or the date has changed since (a daily started late in the
evening is still that day's daily tomorrow). Starting a different match from the title, from a URL for another
seed or from the tutorial's last screen asks first: **Continue that match** or **Start the new match**. Everything
read back from storage is validated (`src/rules/validate.js`); an unusable save is deleted, never resumed. The
undo history of the interrupted turn and the tutorial are not saved.

## Rules (short)

- **Board:** 127 hexes, heights 0–5: Deep, Flats, Shore, Meadow, Hill, Crag. The map is point-symmetric.
- **Tide:** 24 rounds, the cycle Mid, Low, Ebb, Ebb, Low, Mid, High, High repeated three times. One or two of
  the High rounds 15, 16, 23 and 24 are a Spring tide, depending on the map seed. A hex is underwater when its
  height is at or below the tide level (Ebb 0, Low 1, Mid 2, High 3, Spring 4). The gauge shows the next ten
  rounds.
- **Start:** 8 shells each, plus 5 for Violet, who moves second (compensation measured in `tests/BALANCE.md`).
- **Round:** tide step (land units on hexes that are now underwater and not on a Stilt Tower drown, shell
  beds under water refill), then your turn (Coral), then the computer's turn (Violet).
- **Turn:** income (capital 2 + 1 per dry Village), then each unit may move once and then take one action
  (attack, seize, harvest, raise tower). Undo is unlimited until you press End Turn.
- **Units** (max 7): Runner (3 shells, 2 HP, attack 1, move 3, slips past Wardens), Warden (6, 4 HP,
  attack 2, move 2, zone of control, counter-attacks for 1), Skiff (3, 4 HP, attack 1, move 4 on water
  without buildings, carries one land unit, beached on dry ground). A land unit boards by moving onto its own
  Skiff; a passenger survives every tide, lands on a dry hex beside the Skiff, but never straight onto the enemy
  capital. Land units may walk past their own Skiffs on dry ground.
- **Combat:** no dice. Damage = attack, +1 if the attacker stands higher, −1 if the target stands on its own
  Stilt Tower, minimum 1. A Skiff counts as height −1, but a land unit gets the +1 against a Skiff only from a
  Meadow or higher. A surviving Warden hits back for 1.
- **Buildings:** Village (4, max 3, +1 income unless flooded), Stilt Tower (5, raised by a unit on its own
  hex, never floods, claims territory, blocks Skiffs, max 5), Shipyard (2, max 1, next to Deep water, lets
  you recruit Skiffs). Villages and Shipyards go in your territory (2 around the capital, 1 around towers).
  Enemy buildings and unlit or enemy beacons are taken with Seize; capitals cannot be seized.
- **Shell beds:** six Flats hexes; Harvest gives 3 shells, the bed refills when it has been underwater.
- **Winning:** start your turn with a land unit on the enemy capital (the capital's militia hits an invader
  for 2 at the start of its owner's turn), or hold more lit beacons after round 24. Ties go to holdings
  (shells plus the cost of units and buildings), then a draw.

`src/rules/config.js` holds every rules number and is authoritative. `DESIGN.md` is the original design with
change notes (sections 13–15); its banner lists where the numbers moved.

## Learning the game

- **Tutorial, part 1 "First Crossing"** (about 3 minutes): moving, the rings and dry-round numbers, harvesting,
  recruiting, seizing a beacon, a Stilt Tower, the End Turn drowning warning, Undo and the gauge preview.
- **Part 2 "High Water"** (about 2 minutes): an attack with the combat card and the high-ground bonus, a
  Shipyard, a Skiff, boarding, sailing at High tide, landing beside Violet's capital and winning by taking it.
  It follows part 1, and the tutorial menu can skip to it.
- On the first run the title's main button is the tutorial, and Daily or Random asks once whether to play it
  first. The first real match shows three short tips at the top of the board (the goal, reading the rings, End
  Turn and the gauge) until the first End Turn; **Hide tips** dismisses them.
- **How to play** (title, menu or H) has illustrated cards for the tide, drowning, fighting, building, Skiffs
  and winning, and the height legend.

## Controls

- **Touch / mouse:** tap your unit to see its range: everything out of reach is darkened, destinations get a
  white ring and dot, and a small number says how many tide steps that hex stays dry (1 = floods next round,
  shown amber; ∞ = not again this match). A Skiff you can board gets a dashed ring and an arrow. Red rings are
  attack targets. Tap a hex to place a ghost, then tap it again or press **Move here** (**Board Skiff**, **Land
  here**). Tap a red ring for the combat card ("Your Runner (2 HP) hits Violet Runner (2 HP) for 2 — destroyed.
  No counter."), then Attack. Seize and Harvest appear on the unit card; Raise Tower is a secondary button (a
  small one inside your capital's territory, where it adds little). With a ghost placed they become "Move + …".
  Recruit / Build opens the build chips; then tap a glowing hex. Tap empty ground or an enemy for its height,
  when it floods and what stands there. Tapping a finished unit or a loaded Skiff shows its card.
- **Hatched amber hexes** flood at the next tide step. **End Turn** warns you if a unit would drown (rings it on
  the board; tap the row to select that unit) or if an enemy Warden can walk into your empty capital.
- **Phone:** Undo (with the number of steps) and End Turn are always on the bottom row. After Violet's turn a
  one-line summary of what it did sits at the bottom of the board (in the side panel on landscape phones; taps
  on it reach the board). Tap the board (or press Space) during Violet's turn to skip the animation. Taps during
  your own move animation are applied right after it.
- **Phone zoom:** when hexes are small, selecting a unit zooms in (up to 1.6x) so its whole range fits, and
  zooms back out when you let it go; the menu has **Zoom on selected unit: on/off**. Pinch zooms 1x–2.5x, drag
  pans, double-tap zooms on a hex (only on an idle board, never from taps that skipped Violet's turn); a manual
  zoom switches the automatic one off until you are back at 1x. Landscape phones get the side-panel layout.
- **Desktop:** hovering previews a move, so one click commits it. Wheel zooms, drag pans.
- **Menu:** Restart, new map, sound, **Animations: fast/normal** (remembered), phone auto-zoom, Resign, Quit.
- **Gauge:** press and hold (or hover) a round to see the board at that tide level.
- **Keys:** Space/Enter end turn (or confirm an open attack card, or skip Violet's playback), Z undo, Esc cancel,
  1–5 build chips, Tab next ready unit, M mute, H how to play.

Difficulties: Deckhand (easy), Mate (medium), Harbourmaster (hard). The default is Deckhand until you have
won a match, then Mate. All three never leave a unit on a hex that floods next round if it could have reached
dry ground (a hard rule applied after the search); Deckhand is weaker by searching one turn deep with
distance-only travel estimates, seeded noise and no last-crossing logic.

## Code layout

```
index.html                 page shell
src/rules/                 pure rules, no DOM: config, rng, hex, tide, mapgen, state, query, apply, validate, tutorial
src/ai/                    pure AI: eta (tide-time reachability), eval, plans (beam), search (alpha-beta + no-stranding filter), profiles, worker
src/ui/                    main (boot, input, __game hooks), controller, render, hud, screens, tutorial driver,
                           coach (first-match tips), audio, storage (validated), style.css
tests/                     plain node scripts
```

## Tests

```
node tests/rules.test.mjs          # every rule of DESIGN section 2 (tide table, movement, combat, buildings, scoring)
node tests/mapgen.test.mjs         # 1000 seeds: symmetry, acceptance conditions, determinism
node tests/ai.test.mjs             # determinism, legality over full games, tide sense, time budget
node tests/tutorial.test.mjs       # both tutorial scripts executed against the rules
node tests/storage.test.mjs        # validation of saves, difficulty and daily records (in-memory localStorage)
node tests/property.test.mjs [N]   # randomized invariants over N games (default 300, about 1 min), incl. "no AI strands a unit"
node tests/selfplay.mjs A B N [nodes] [firstSeed]   # e.g. node tests/selfplay.mjs hard medium 30
node tests/browser.playtest.cjs    # Playwright: real clicks, worker AI timing, autoplay to end screen, both tutorial parts
node tests/browser.review.cjs [part]  # Playwright: earlier review regressions (restart, tutorial, phonebar, save, skip, chaos)
node tests/browser.fixes.cjs [part]   # Playwright: this pass's regressions (daily, guard, corrupt, skipzoom, endrace,
                                   #   endresume, landscape, topbar, firstrun, autozoom, tut2, aimove)
node tests/browser.fullplay.cjs [phone|desktop|landscape] [seed] [difficulty]   # a whole match by real taps/clicks only
node tests/ui.smoke.cjs [seed] [difficulty]   # Playwright: one full match played through window.__game and the real turn flow
node tests/design.mjs [maps] [seed0]   # design health: high-water activity, boat/tower ablations, lead stickiness
```

Balance and fairness studies (multi-threaded, one worker per CPU; results go to `tests/results/*.json` and are
summarised in `tests/BALANCE.md`):

```
node tests/ladder.mjs [games] [pairs] [seed0]       # AI ladder, e.g. node tests/ladder.mjs 100 hard:medium
node tests/fairness.mjs [maps] [seed0] [easySalts] [levels]   # first-player win share per map, mirrored AI
node tests/balance.mjs [gamesPerPair] [seed0] [mirrorGames]   # strategy round robin + usage statistics
LT_CONFIG='{"units":{"warden":{"cost":5}}}' node tests/balance.mjs 30   # try a rule variant (CONFIG override)
```

All runs use node budgets, so they are reproducible. Run times on 4 cores are listed in `tests/BALANCE.md`.
The browser tests start their own static server; they need the `playwright` package and Chromium.

## Test hooks

`window.__game` exposes `input(action)` (an action through the real animated input path), `skip()`, `busy()`,
`epoch()`, `saved()`, `summary()`, `coach()`, `strict` (an illegal AI action throws), `state()`, `screen()`,
`newGame({seed, difficulty, mode, scenario})` (`mode: 'tutorial'`, `scenario: 'highwater'` for part 2), `legal()`,
`act(action)`, `preview(action)`, `forecast(n)`, `doomed(p)`, `undo()`, `endTurn({force})`,
`aiMove({nodeBudget, apply})`, `autoplay({policy, maxRounds, nodeBudget})`, `setSpeed(0|1)`, `setAutoZoom(bool)`,
`tutorial.step()`, `hexToPixel(hex)`, `tap(hex)`, `previewGauge(round)`, `load(state)`, `view()`, `lastAI()`,
`storage`, `rules`, `errors`.

`aiMove({apply: false})` only returns the AI's plan for the side to move. With `apply` (the default) it plays
that plan and ends the turn directly on the state; if that hands the turn to Violet, Violet's normal animated
turn follows, so End Turn is available again afterwards. `act()` applies an action without animation;
`input()` goes through the same path as a tap.

## Known limits

- Every balance number comes from AI self-play (`tests/BALANCE.md`); there has been no human playtest, so the
  10–15 minute match length, the difficulty steps and the feel of the tutorial are unverified with people.
- Side balance: Violet (second) starts with 5 extra shells. Mirrored AI games give the first player 52% at
  Easy (800 games) and 48.5% at Medium (200 maps), but only 37.5% at Hard (48 maps, CI 25–52), so against
  Harbourmaster the human (always first) is at a measurable disadvantage. Details in `tests/BALANCE.md` section 8.
- Stilt Towers still do not measurably help the AI, and combat churn is high (about 16 units lost per side per
  game); round 24 has the fewest actions of any round. Documented in `tests/BALANCE.md`, not fixed.
- Medium always finishes its maximum depth (2) well inside its time budget; Hard often finishes depth 4 in under
  1 s of its 2.5 s but reaches its evaluation cap in some positions. Raising Hard's depth was not tried.
- On portrait phones the board is sized by the island's width (hexes about 17 px across at 390 px wide); the
  auto-zoom on selection makes the active area about 27 px. The layout is not rotated for portrait screens.
- Pinch, double-tap and auto-zoom were tested with Playwright's synthetic touch events, not on a physical phone.
- The tide banner (about two seconds after each tide step) can cover the top row of the board in landscape; it
  passes taps through.
- The undo history of an interrupted turn is not part of the autosave; the tutorial is not saved.
- Hover previews on desktop cover moves; attack previews open on click (then Space/Enter or Attack).
- Audio was checked for errors only; it has not been listened to on real speakers by the author.
