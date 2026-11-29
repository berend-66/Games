# Low Tide — balance, fairness and AI ladder results

Everything below was measured with the real rules (`src/rules/`) and AI (`src/ai/`) in Node, by the scripts in
this folder. All AI games use node budgets, so every number is reproducible from the seeds given. The budgets
(`tests/lib/sim.mjs`) are Easy = depth 1 (always completes), Medium = 40,000 and Hard = 120,000 evaluations per
turn. For Medium the **depth limit binds first**: with max depth 2 it never used more than 25,164 evaluations
in the pass-3 ladder, so its node budget, its 0.8 s time budget and the browser give the same moves. Hard (max
depth 4) often finishes depth 4 early (the browser playtest position: 41,956 evaluations, 0.7–0.8 s in the
worker against its 2.5 s budget) but does reach its 120,000-evaluation cap in some positions (ladder maximum
120,064); there the time budget in the browser and the node budget in Node can cut different amounts of the
last depth, so Hard's browser play is close to, not identical with, the Node numbers. Raising Hard's depth or
beam was not tried.
Raw summaries are in `tests/results/*.json`: `ladder.json` (all six AI pairings), `fairness.json` and
`fairness-maps.json` (Easy and Medium mirrors), `fairness-hard.json` and `fairness-maps-hard.json` (Hard mirror),
`design.json`, `balance.json`. Runs made before and during tuning are archived in `tests/results/tuning/`.
"CI" is a 95% Wilson interval.

> **Review pass 3 (2026-11-29): section 8 is the current state.** Sections 1–6 describe the first tuning pass
> (raw files `tests/results/tuning/*-pass1.json`), section 7 the second pass. Section 8 re-measures everything
> after the pass-3 rule and AI changes (Spring rounds, tide-aware Easy, the no-stranding filter) and replaces
> the headline numbers of sections 1–3 and 7 where they differ.

Data of sections 1–6 measured with the rules as shipped after the first pass:
**Warden costs 6, Skiff 3, Shipyard 4, Violet (second player) starts with 5 extra shells, and the generator
rejects maps where a Warden needs more than 3 rounds to reach the centre beacon.** Section 5 lists every change.

| Script | What it does |
|---|---|
| `tests/lib/sim.mjs` | Plays one headless match between any two policies and records per-side statistics |
| `tests/lib/pool.mjs`, `simworker.mjs` | Runs many matches on worker threads, one per CPU. `LT_CONFIG` overrides rule numbers for experiments |
| `tests/lib/strategies.mjs` | Five strategy bots: the Medium search with one-sided evaluation weights |
| `tests/lib/variants.mjs` | Calibration runs of the second-player shell bonus (mirrored Easy and Medium games) |
| `tests/lib/mapfeatures.mjs` | Structural map features (tide-time ETAs, island sizes) used to explain first-player wins |
| `tests/ladder.mjs` | AI ladder: each pairing plays N/2 maps twice, once from each side |
| `tests/fairness.mjs` | Mirrored matches (the same AI on both sides) on every map; Coral (first-player) win share and map features |
| `tests/balance.mjs` | Round robin between the strategy bots, plus usage statistics from Medium-vs-Medium games |
| `tests/property.test.mjs` | Randomized invariant tests (section 4) |
| `tests/ui.smoke.cjs` | Playwright: plays one full match through the UI with `window.__game` |
| `tests/design.mjs` | Design health (pass 2): actions per round, boat and tower ablations, lead stickiness, churn |

---------------------------------------------------------------------------------------------------

## 1. AI ladder (`node tests/ladder.mjs 200 <pairs>`, seeds 5000–5099, each map played from both sides)

| Pairing | Games | Winner's share | CI | Win reasons | Notes |
|---|---|---|---|---|---|
| Easy vs Random | 200 | Easy **100%** | 98.1–100 | capital 142, beacons 58 | Random drowns 4.3 units per game |
| Medium vs Random | 200 | Medium **100%** | 98.1–100 | capital 152, beacons 48 | |
| Hard vs Random | 200 | Hard **99.5%** | 97.2–99.9 | capital 153, beacons 47 | lost 1 game, see below |
| Medium vs Easy | 200 | Medium **82.5%** | 76.6–87.1 | beacons 138, capital 60, holdings 2 | Medium wins 83% as Coral and 82% as Violet |
| Hard vs Easy | 200 | Hard **93.0%** | 88.6–95.8 | beacons 116, capital 84 | |
| Hard vs Medium | 200 | Hard **79.5%** | 73.4–84.5 | beacons 157, capital 40, holdings 3 | Hard wins 85% as Coral and 74% as Violet |
| Medium vs Rush bot | 60 | Medium **63.3%** | 50.7–74.4 | | exploit check, see section 3 |
| Hard vs Rush bot | 60 | Hard **81.7%** | 70.1–89.4 | | exploit check |

The ladder is monotone with clear margins: Hard > Medium > Easy > Random. Easy and Medium beat the random
player in all 200 games, Hard in 199. No game threw an exception, and no AI returned an illegal action in any of the 1,320 ladder
games. Other numbers from the same runs:

- **Hard's one loss to Random** (seed 5092, Random as Coral, Spring at round 24): from round 9 to round 22 Hard
  kept all 7 units within 2 hexes of its own capital. It held only its home beacon and banked 53 shells it could
  not spend (unit cap, Village and Tower limits reached), attacking once in the whole game. In round 24 Random
  happened to stand on two beacons, and Hard lost 1–2. The centre and both flank beacons on that map are only
  reachable over long bars, and Hard's 4-ply search found no plan that profited from leaving home. This was not
  fixed. It is a real passivity weakness (1 game in 200 against Random), and a human could exploit it on such
  maps by out-waiting the AI.
- Drownings outside Spring rounds, per side per game: Hard 0.23–0.28, Medium 0.26–0.27 against AIs, Easy 0.20–0.27;
  against Random 0.66–0.70 (Random's units block escape routes).
- Hard builds a Shipyard in 62.5% of games against Medium and 71.5% against Easy (design target: at least 30%).
- Median AI actions per turn 4.8–4.9; mean match length 20.6–22.3 rounds between AIs.
- Before this pass (original costs, no compensation, same seeds): Medium vs Easy 77.0%, Hard vs Medium 75.0%,
  Hard vs Easy 92.0%, all three levels 100% against Random (`results/tuning/ladder-before.json`). The ladder
  needed no AI fix. The design's 30-game measurement of Hard vs Medium (76.7%) holds up over 200 games.

## 2. Map fairness (`node tests/fairness.mjs 300 1 8 easy,medium`, maps from seeds 1–300)

Each map is played by Easy against Easy 8 times (the games differ only in Easy's seeded choice among
near-best plans) and once by Medium against Medium (deterministic). The maps are point-symmetric, so the only
asymmetry is turn order: Coral moves first in every round.

| | Before (original rules) | After (this pass) |
|---|---|---|
| Easy mirror, Coral wins | **63.5%** (CI 61.5–65.4, 2400 games) | **52.7%** (CI 50.7–54.7, 2400 games) |
| Medium mirror, Coral wins | **62.3%** (CI 56.7–67.6, 300 games) | **57.0%** (CI 51.3–62.5, 300 games) |
| Hard mirror, Coral wins | not measured | **45.8%** (CI 32.6–59.7; 48 games on maps 1–48) |
| Centre beacon lit first by Coral (Easy / Medium) | 97.3% / 90.3% | 85.7% / 71.7% |
| Mean Coral share per map, all games pooled | 63.4% | 53.2% |
| Capital wins (Easy / Medium mirror) | 11.5% / 20.3% | 12.0% / 16.3% |
| Draws | 0% / 0.7% | 0.1% / 0.3% |

Other mirror samples with the final rules, as a cross-check: Medium mirror 60.0% Coral over 200 further maps
(seeds 8000–8199, from `balance.mjs`); together with the 300 above that is **58.2% over 500 Medium games**. In
the strategy round robin (mixed bots, sides alternated) Coral won only 43.2% of 600 games. So the compensation
lands near 50% on average but its effect depends on how the AI plays: about +3 points for Easy, +8 for Medium,
−7 for the mixed bots.

**What made the first player win.** With the original rules the map features that predicted Coral wins were
all "how long are the races": the correlation of the per-map Coral share with the Warden's tide-time ETA to the
centre Crag was +0.37 (Runner to the enemy capital +0.37, Warden to the enemy capital +0.36). On the 46 of 300
maps where a Warden needs 4 rounds to reach the centre, Coral won **82.1%**; on the other 254, 60.0%. The
first mover reaches the contested centre beacon first in 90–97% of games, and a longer race gives the second
player fewer chances to contest it before the High tide isolates the centre.

**What was changed** (details in section 5):
1. The generator now rejects maps where a Warden starting on its capital needs more than 3 rounds (tide-time
   ETA on an empty board) to stand on the centre beacon (`tideEta` and `mapFairness` in `src/rules/mapgen.js`).
   This removed about 15% of maps; mean generator retries rose from 1.40 to 1.80 (max 14) over seeds 1–1000.
2. Violet starts with 5 extra shells (`CONFIG.secondPlayerShells`). Calibration runs with the final unit
   costs (Easy 4 or 2 salts plus one Medium game per map on 200 maps, seeds 4001–4200):

   | Violet bonus | +2 | +3 | +4 | +5 | +6 |
   |---|---|---|---|---|---|
   | Easy mirror, Coral % | 64.0 | 50.4 | 48.6 | 54.8 | 40.3 |
   | Medium mirror, Coral % | 67.5 | 61.0 | 62.5 | 58.5 | 43.0 |

   The response is a step function (it depends on which unit pairs Violet can afford in round 1), and +6 tips
   both levels below 45%. +5 was the value that kept both levels closest to 50 at once.

**After the change no map feature predicts the outcome any more**: every correlation with the per-map Coral
share is between −0.23 and +0.08 (the largest is the starting Runner's ETA to its own home beacon, −0.23).

**Per-map spread.** With deterministic Medium play each map is one win or one loss, so a per-map rate cannot be
measured at that level. For Easy (8 games per map) the per-map Coral counts have a variance 1.5 times the
binomial variance expected if every map were exactly 52.7%. So maps do differ somewhat, but which side a map
favours is not stable across AI levels: the side that won the Easy majority on a map also won the Medium game
on only 149 of 300 maps, which is chance. Distribution of the per-map Easy share (8 games each):

| Coral share on the map | 0–20% | 20–40% | 40–60% | 60–80% | 80–100% |
|---|---|---|---|---|---|
| Maps (of 300) | 14 | 95 | 63 | 98 | 30 |

**Never unwinnable or disconnected.** Every accepted map satisfies the existing acceptance rules (dry paths
capital–capital, capital–both flanks and capital–home beacon at Ebb, islands separated at Mid; checked for seeds
1–1000 by `mapgen.test.mjs`). Both sides won games on the same map types: star maps 52.5% Coral, ring maps
54.7%; Spring at 16 / 24 / both: 56.7% / 53.5% / 49.4%.

**Not met:** "accepted maps in 45–55%" holds for Easy (52.7%), for Hard (45.8%, small sample) and for the pooled
share (53.2%), but not for Medium, where the first player still wins 57.0% (CI 51.3–62.5) and 58.2% over all 500 Medium mirrors. Raising
the bonus to +6 dropped the Medium mirror to 43% and Easy to 40%. A smaller compensation unit (for example
alternating who moves first each round) would need a rules and UI change that is beyond this pass.

## 3. Balance and strategies (`node tests/balance.mjs 40 7000 200`)

Five strategy bots use the Medium search with one-sided evaluation weights (`tests/lib/strategies.mjs`):
**rush** (enemy capital and buildings; recruits only Wardens, since only a Warden survives the capital's
militia), **turtle** (Villages, Towers, home defence), **boom** (economy first), **beacons** (beacons above
everything) and **navy** (Shipyard and Skiffs worth much more). They play the plain Medium AI and each other:
40 games per pairing, 20 maps (seeds 7000–7019) from both sides.

### 3.1 Before tuning: an all-Warden rush beat the Medium AI 9 games in 10

| Bot (original costs) | Score vs field | Notes |
|---|---|---|
| Medium (balanced) | 72.5% | |
| Turtle | 73.0% | |
| Boom | 55.5% | |
| Beacons | 52.0% | |
| Navy | 28.5% | |
| Rush (mixed units) | 18.5% | its Runners die to the militia |
| **Rush (Wardens only)** | **78.7%** | beat Medium **90%** of games, Boom 60%, Beacons 93%; capital wins 32% of all round-robin games |

That is a dominant strategy and a real exploit: a player who buys only Wardens and walks them to the enemy
capital beat the Medium AI almost every time. Four variants were tested (30 games per pairing, 100 Medium
mirrors each, `results/tuning/balance-v*.json`):

| Variant | Med | Rush | Turtle | Boom | Beacons | Navy | Mirror: capital wins / decisive | Kept? |
|---|---|---|---|---|---|---|---|---|
| v0 original costs | 55.3 | **78.7** | 67.3 | 50.7 | 30.0 | 18.0 | 23% / 58% | no |
| v1 Warden 6 | 65.3 | 52.0 | 38.7 | 70.7 | 41.3 | 32.0 | 19% / 63% | yes |
| v2 Skiff 3, Shipyard 4 | 55.3 | 62.0 | 70.0 | 50.0 | 28.7 | 34.0 | 23% / 65% | yes (with v1) |
| v3 Runner HP 3 | 60.7 | 58.0 | 59.3 | 53.3 | 40.0 | 28.7 | 8% / 45% | no: fewer decisive games, more drownings, changes the core "Warden kills a Runner" combat |
| v4 = v1 + v2 | 69.3 | 46.7 | 42.0 | 71.3 | 36.0 | 34.7 | 18% / 67% | **shipped** |

### 3.2 After tuning (final rules, 40 games per pairing)

Row = bot, column = opponent, row's score in % (a draw counts half).

| | Medium | Rush | Turtle | Boom | Beacons | Navy | **Overall** (CI) |
|---|---|---|---|---|---|---|---|
| Medium | — | 65.0 | 85.0 | 72.5 | 87.5 | 85.0 | **79.0** (72.8–84.1) |
| Rush | 35.0 | — | 50.0 | 32.5 | 52.5 | 70.0 | **48.0** (41.2–54.9) |
| Turtle | 15.0 | 50.0 | — | 52.5 | 62.5 | 47.5 | **45.5** (38.7–52.4) |
| Boom | 27.5 | 67.5 | 47.5 | — | 65.0 | 60.0 | **53.5** (46.6–60.3) |
| Beacons | 12.5 | 47.5 | 37.5 | 35.0 | — | 60.0 | **38.5** (32.0–45.4) |
| Navy | 15.0 | 30.0 | 52.5 | 40.0 | 40.0 | — | **35.5** (29.2–42.3) |

No one-sided plan dominates any more: the balanced Medium AI beats every specialist, and among the specialists
rush, turtle and boom form a rough cycle within 32–68% of each other. Beacons and navy remain the weakest
specialists (38.5% and 35.5%) but each still beats at least one other plan. Capital captures are 20% of
round-robin games (rush wins 26% of its games that way, turtle 4%).

What each bot actually did, per side per game:

| Bot | Runners | Wardens | Skiffs | Villages | Towers | Shipyards | Harvests | Attacks | Drowned |
|---|---|---|---|---|---|---|---|---|---|
| Medium | 12.9 | 4.3 | 2.0 | 2.8 | 2.7 | 0.69 | 3.3 | 21.6 | 1.25 |
| Rush | 0 | 9.8 | 0 | 2.4 | 1.5 | 1.07 | 0.5 | 18.0 | 0.82 |
| Turtle | 10.4 | 6.4 | 1.3 | 3.2 | 5.6 | 0.68 | 2.1 | 20.2 | 0.32 |
| Boom | 15.7 | 5.9 | 0.3 | 3.0 | 3.3 | 0 | 2.8 | 20.9 | 1.17 |
| Beacons | 16.8 | 1.8 | 0.9 | 1.9 | 2.0 | 0.28 | 2.6 | 18.8 | 1.53 |
| Navy | 10.8 | 1.9 | 5.2 | 1.8 | 0.8 | 1.26 | 2.0 | 18.7 | 0.47 |

### 3.3 Usage and win correlation (200 Medium-vs-Medium games, seeds 8000–8199)

"Win % of the side with more" counts the games where the two sides differ in that count.

| Item | Per side per game | Sides using it | Side with more wins | CI |
|---|---|---|---|---|
| Runners recruited | 15.5 | 100% | 24.5% | 18.8–31.1 |
| Wardens recruited | 3.3 | 100% | 76.3% | 69.4–82.1 |
| Skiffs recruited | 0.79 | 31.5% | 84.2% | 75.6–90.2 |
| Villages built | 2.28 | 99% | 84.6% | 77.1–89.9 |
| Stilt Towers raised | 1.73 | 67.5% | 81.9% | 75.1–87.2 |
| Shipyards built | 0.34 | 33.3% | 92.5% | 85.3–96.3 |
| Harvests | 2.66 | 87.8% | 66.3% | 58.8–73.0 |
| Attacks | 21.3 | 100% | 83.0% | 77.0–87.7 |
| Units drowned | 1.48 | 66.5% | 38.9% | 31.5–46.9 |

These are correlations, not causes. The side that is ahead has spare shells for Villages, Towers and Shipyards,
and the side that is losing replaces its dead units with cheap Runners, so "more Runners" partly means "was
losing". Before tuning, Skiffs were used by 16% of sides and Shipyards by 17%; now 31.5% and 33.3%.

### 3.4 Game shape (final rules)

| | Medium mirror (200) | Strategy round robin (600) |
|---|---|---|
| Win by beacons / capital / holdings tie-break / draw | 76.5% / 22.0% / 1.5% / 0% | 75.3% / 20.0% / 4.7% / 0% |
| Mean length (rounds; 24 is full length) | 22.7 | 22.5 |
| Median round of a capital win | 19 | 16 |
| Final beacon margin 0 / 1 / 2 / 3 / 4 / 5 (non-capital games) | 3 / 62 / 3 / 61 / 0 / 27 | 28 / 230 / 31 / 126 / 6 / 59 |
| Decisive (capital win, or a beacon margin of 2+) | 67.5% | 57.0% |
| Units lost in combat, per side per game | 15.8 | 14.0 |
| Units drowned, per side per game | 1.48 (1.16 of them at Spring) | 0.92 (0.60 at Spring) |
| Games with at least one drowning | 86.5% | 73.3% |

"Usually decisive": 98.5% of Medium mirror games end with a clear winner by beacons or capital (1.5% go to
the holdings tie-break, none are drawn). On the stricter reading (capital win or a margin of 2+), 67.5% of
Medium mirrors are decisive; a third end 3–2 on beacons. Floods kill units in most games, but mostly at Spring
tides (78% of Medium's drownings), when only Crags, Stilt Towers and Skiffs are safe. Outside Spring a
competent AI loses about 0.25 units per game to the tide.

## 4. Rules invariants (`node tests/property.test.mjs 300`)

300 seeded games (random against random, with the Easy AI on one side in every third game), 56,642 actions,
700,627 checks, 0 failures, about 60 s. Checked after every single action and every tide step:

- no land unit outside a Skiff stands on an underwater hex without a Stilt Tower; one unit per hex; Skiff
  cargo links agree; HP in range; at most 7 units per side; shells never negative; the round stays in 1–24;
- `applyAction` never mutates its input; 69,504 fuzzed actions (unknown units, off-map hexes, unknown kinds):
  every illegal one throws and leaves the state unchanged, every one `isLegal` accepts is also in
  `legalActions`, and every listed action is legal;
- undo: popping the controller-style stack of pre-action states returns byte-identical turn-start states
  (1,407 checks), and redoing the same actions reproduces the state exactly;
- replaying a game's action log reproduces its `hashState`; serialize/deserialize round-trips;
- every game ends with a result by round 24;
- the AI at all three levels (697 random mid-game positions) returns only legal action lists. Information only:
  in 1 of those positions Medium or Hard left a unit that could have escaped to drown at the next tide.
  *(Pass 3: this is now a hard check, and the AI has a no-stranding filter; see section 8.4.)*

**Bug found and fixed:** a Village could be built under the player's own beached Skiff, which left a Skiff on
a building hex (Skiffs may never share a hex with a building). `buildSpots` now excludes hexes holding a Skiff,
and `rules.test.mjs` asserts it.

The UI smoke test (`node tests/ui.smoke.cjs`, seed 2024, Medium) plays a whole match in Chromium: the Coral
moves come from the Easy AI inside the page and go through `__game.act`; Violet answers through the real
turn flow (worker AI, playback). Every third turn is ended by clicking the real End Turn button. After every
turn it checks the round and turn counters, that no land unit stands on a flooded hex, and that whole-turn
undo restores the exact turn-start state. It then checks the end screen's verdict and Rematch, and that there
are no console errors or failed requests. Last run (pass 3, seed 2024, Medium): 24 Coral turns, Violet won on
beacons 1–4 (the end screen says "LOSS (Beacons 1–4)"), all checks passed, slowest End Turn to next Coral turn
686 ms.

## 5. Changes made in this pass

| Change | Where | Why (evidence above) |
|---|---|---|
| Warden cost 5 → **6** | `CONFIG.units.warden.cost` | All-Warden rush beat Medium 90% and scored 78.7% overall (3.1) |
| Skiff cost 4 → **3**, Shipyard 5 → **4** | `CONFIG` | Boats were weak and rarely used; usage doubled (3.3) |
| Violet starts with **+5 shells** | `CONFIG.secondPlayerShells` | First player won 62–64% of mirrors (2) |
| Reject maps where a Warden needs 4+ rounds to reach the centre | `validateMap`, `tideEta`, `mapFairness` in `mapgen.js` | Coral won 82% on those maps (2) |
| No Village or Shipyard under a beached Skiff | `buildSpots` in `query.js` | Property test found a Skiff on a building (4) |
| UI and tutorial texts read costs from `CONFIG` | `hud.js`, `screens.js`, `controller.js`, `rules/tutorial.js` | Keep the text in step with the numbers |
| Test hooks: optional `budget.salt` (varies Easy's seeded choice), `profile.w` evaluation weights, `profile.recruit` unit list | `search.js`, `eval.js`, `plans.js` | Used only by the test bots; the shipped profiles do not set them, so the shipped AI evaluates exactly as before |
| `globalThis.__LOWTIDE_CONFIG_OVERRIDE` read when `config.js` loads | `config.js` | Lets the worker threads try rule variants. Nothing in the game sets it |

The tutorial still runs unchanged (the Warden it recruits now costs 6 and remains affordable; `tutorial.test.mjs`
passes all 19 steps).

## 6. What remains off target or untested

- The Medium mirror still favours the first player: 57.0% over 300 maps and 58.2% over 500 (target 45–55%).
  Easy and the pooled share are inside the target.
- Hard mirror: only 48 maps (one game each; about 20 s per game), so its 45.8% has a wide interval (32.6–59.7).
- Per-map fairness cannot be measured exactly with deterministic AIs; the generator rejects maps by a structural
  rule, not by a per-map win rate.
- Hard can turtle passively on maps where every contested beacon lies across long bars (section 1, seed 5092).
- The strategy bots are evaluation-weight variants of one search, not human strategies. A human could find plans
  that none of them tries. The rush exploit (3.1) was found this way, so others may exist.
- Beacons-first and navy play remain the weakest specialist strategies (38.5% and 35.5%).
- Match-length data are AI rounds and actions. There is still no human playtest.

---------------------------------------------------------------------------------------------------

## 7. Review pass 2: design health, AI fix and boat rules (superseded by section 8 where numbers differ)

The design review measured, on Medium self-play: a quarter of the match idle at high water (1.2–2.0 actions per
turn in rounds 7–8, 15–16, 23–24), boats used by few sides and worth nothing (a Medium that never builds boats
scored 44% against Medium), Stilt Towers worth nothing (no-tower Medium 51%), the first player winning 65% of
Medium mirrors, and Hard losing to a random player on seed 5092. `tests/design.mjs` reproduces these numbers
exactly (`tuning/design-before.json`: Coral 26/40, Skiffs 1.13 per side, no-skiff 35/80, no-tower 41/80).

### 7.1 Root cause in the AI, not only in the rules
On seed 5092 Hard parked a Warden on its own unlit home beacon from round 3 to round 22. The evaluation gave
every unit the pull of its best objective, so four units next to one unlit beacon all "owned" that pull;
lighting the beacon removed the objective for all of them and lowered the evaluation by 6.4 (beacon +9, pulls
−15). Fix (`src/ai/eval.js`): each objective's full pull goes to one unit, the others get 35% of their best
pull. With the rules unchanged this alone gave (`tuning/design-e0.json`, same 40 maps): Coral 45%, Skiffs used
by 72.5% of sides, no-skiff Medium 32.5%, round-12 leader wins 75.7%, round-22 leader 74.4%. Also changed:
shells above 10 count 0.1 instead of 0.45; late in the match a side short of a beacon majority pulls harder
(3 → 5); Medium and Hard look ahead to the next Spring tide.

### 7.2 Rule variants tried (`LT_CONFIG=... node tests/design.mjs 40 9100`, Medium, new evaluation)

| Variant | Coral % | Acts/turn high water (mean / min round) | Sides with Skiffs | No-skiff vs Medium | No-tower vs Medium | Round-12 leader wins | Lost in combat / side |
|---|---|---|---|---|---|---|---|
| e0: rules unchanged | 45.0 | 2.60 / 1.49 | 72.5% | 32.5% | 52.5% | 75.7% | 15.1 |
| **e2: Skiff HP 4, +1 vs Skiff only from Meadow, Shipyard 2 (shipped)** | **42.5** | **4.13 / 2.60** | **97.5%** | **32.5%** | **45.0%** | **59.5%** | 16.6 |
| e1: e2 + Tower 3, heal 1 HP on own capital/tower | 35.0 | 4.01 / 2.13 | 91.3% | 30.0% | 61.3% | 72.2% | 15.4 |
| e1b: e1 + Runner 4, bed yield 4 | 62.5 | 5.05 / 2.64 | 100% | 46.3% | 55.0% | 45.2% | 13.4 |
| e3: e1b + catch-up income +1, ready recruits on the capital | 37.5 | 4.94 / 2.54 | 96.3% | 41.3% | 42.5% | 52.9% | 14.2 |

With the old evaluation (`tuning/design-v1..v4.json`) the same rule ideas gave similar boat gains, and towers
recruitable next to (`recruitAtTower`) or radius-2 territory did not help either (no-tower Medium 48.8–56.3%).
Each row is 40 mirrors plus 80 games per ablation, so a Coral share has a ±15-point interval; the rows are read
together, not one number at a time.

Decision: ship **e2** only. It meets the boat targets (Skiffs used by ≥ 60% of sides: 97.5%; no-skiff Medium
≤ 40%: 32.5%) and lifts high-water activity from 1.7 to 4.1 actions per turn; only the very last round (24,
2.6) stays below 3, rounds 7/8/15/16/23 are 3.97/3.55/5.14/4.29/5.24. Tower cost, healing, cheaper Runners and
catch-up income were **not** shipped: none of them brought the no-tower ablation to ≤ 40% while keeping the
first-player share and lead stickiness in range, and catch-up plus ready recruits overshot (round-12 leader
53%). The CONFIG knobs remain (default off) for further study.

### 7.3 Current numbers (`tests/results/design.json`, `ladder.json`, `fairness.json`, `balance.json`)

| Question | Before (pass 1) | Now |
|---|---|---|
| Medium mirror, Coral (first player) win % | 58.2% (500 games); 65% on seeds 9100–9139 | **46.0%** (200 maps, CI 39.2–52.9); 42.5% on 9100–9139 |
| Easy mirror, Coral win % | 52.7% (2400 games) | **62.9%** (800 games, CI 59.5–66.2) — off target, see 7.4 |
| Actions per turn, rounds 7/8/15/16/23/24 | 1.42 1.33 2.04 1.44 2.71 1.16 | 3.97 3.55 5.14 4.29 5.24 2.60 |
| Skiffs per side per game / sides using them | 1.13 / 37.5% | 4.24 / 97.5% |
| No-skiff Medium vs Medium | 43.8% | 32.5% |
| No-tower Medium vs Medium | 51.3% | 45.0% (target ≤ 40% not met) |
| Leader after round 12 / 22 wins | 82.4% / 94.1% | 59.5% / 77.8% |
| Unspent shells at the end, per side | 3.8 | 4.7 |
| Units lost in combat per side | 15.9 | 16.6 (churn target not met) |
| Hard vs Medium | 79.5% | **68%** (100 games, CI 58.3–76.3) |
| Medium vs Easy | 82.5% | **91%** (100 games) |
| Easy / Medium / Hard vs random | 100 / 100 / 99.5% | 100 / 100 / 100% (100 games each) |
| Hard vs random, seed 5092 | lost 1–2 | wins (capital, `tests/ai.test.mjs`) |
| Drowned at a Spring tide per game: Hard / Medium (in Hard–Medium games) | 0.70 / 1.19 | 0.24 / 0.52 |

Strategy round robin (`node tests/balance.mjs 40 7000 200`, 40 games per pairing, both sides): score against the
field — boom 65.5%, plain Medium 63.5%, **navy 57.5%** (was the weakest plan at 35.5%), rush 52.0%, beacons-first
31.0%, turtle 30.5%. No plan dominates (the best scores 65.5%, CI 58.7–71.7). The 200-game Medium mirror on seeds
8000–8199 gives the first player **44.0%**, 12.5% capital wins, mean 23.2 rounds, 0.33 drownings per side at a
Spring tide, 16.4 units lost in combat per side. Every side recruited Skiffs in 99% of mirror games (4.3 per side).

### 7.4 Still off target
- **Easy mirror first-player share 62.9%.** Easy is depth 1 with distance-only ETAs; with the shared pull the
  first mover more often takes the centre beacon (92% of Easy games) and keeps it. The human is always Coral, so
  against Deckhand this tilts the game towards the player, which is acceptable for the easiest level but means
  the Easy mirror no longer shows map fairness. The Medium mirror (46%) is now inside the 45–55% target.
  Alternating initiative per tide cycle (review suggestion) was not implemented: it changes the turn structure
  of the rules, the AI search (same side moving twice) and the controller, and the Medium number no longer
  calls for it.
- **Stilt Towers**: the no-tower ablation is 45%, inside the noise of 50%. Five tower buffs were measured (7.2)
  and none moved it reliably. Towers remain a defensive tool (flood-proof, cover −1, territory) whose value the
  AI does not exploit; a human may value them differently. Not resolved.
- **Churn**: about 16 units lost in combat per side per game and a Runner:Warden ratio of 2.2:1 (target ratio met,
  losses not). The tested fix (Runner 4, bed 4) reduced losses to 13 but pushed the first-player share to 62.5%.
- The last round (24) still averages 2.6 actions per turn.
- All numbers are AI self-play; there is still no human playtest.

---------------------------------------------------------------------------------------------------

## 8. Review pass 3 (current)

### 8.1 What changed
- **Spring rounds** now vary by seed over the High rounds of the last two cycles: `seed % 6` picks 16, 24,
  16+24, 15, 23 or 15+23 (before: `seed % 3` over 16, 24, 16+24). The gauge shows a Spring ten rounds ahead.
- **Easy (Deckhand)** is tide-aware: `strand: true` (it values units that cannot escape the next tide as nearly
  lost and looks ahead to Spring), it may build Shipyards and Skiffs, and its shared-pull factor is 0.15
  instead of 0.35 (`profiles.js` `share`). It keeps depth 1, distance-only ETAs, seeded noise and no
  last-crossing logic. A sweep of the share factor on 200 maps x 4 salts gave Easy-mirror Coral shares of
  54.8% (0.35), 51.4% (0.15) and 56.8% (0.6); 0.15 also kept Easy clearly below Medium.
- **No-stranding filter** for every level (`noStranding` in `src/ai/search.js`): when the chosen plan leaves a
  land unit on a hex the next tide floods, and that unit was safe or could still escape, the first five root
  plans are repaired two ways (drop the stranded units' actions and rescue them; or rescue every unit at risk
  first, then replay the rest of the plan). The rescue is a bounded search (3,000 states in all) over moving or
  boarding each unit to a safe stop and raising a Stilt Tower in place. The plan stranding fewest units wins,
  unless every alternative loses outright. Over 1,182 Hard decisions from random positions (40 games) the filter
  fired 10 times and the slowest of those decisions took 595 ms (mean decision 361 ms at 20,000 evaluations).

### 8.2 Fairness (first-player win share in mirrored games)
| Mirror | Games | Coral (first player) | Notes |
|---|---|---|---|
| Easy (`fairness.mjs 200 1 4 easy,medium`) | 800 (200 maps x 4 salts) | **52.0%** (CI 48.5–55.4) | was 62.9%; inside the 45–55% target |
| Medium (same run) | 200 maps | **48.5%** (CI 41.7–55.4) | deterministic per map: 97 maps go to Coral, 103 to Violet; a per-map coin flip, not a 48.5% chance per game |
| Medium (`balance.mjs` mirror, seeds 8000–8199) | 200 | 48.5% | 10.5% capital wins, mean 23.3 rounds |
| Medium (`design.mjs 40 9100`) | 40 | 37.5% (CI 24.2–53.0) | small sample; the 200-map runs above are the reliable figure |
| Hard (`TAG=-hard fairness.mjs 48 1 1 hard`) | 48 maps | **37.5%** (CI 25.2–51.6) | re-measured on current rules (pass 1 said 45.8%); 18 maps Coral, 30 Violet. **Off target**: at Hard the second player (with its 5 extra shells) is favoured |

By Spring timing (Easy and Medium pooled, 33–34 maps each): Spring on 15: 51.5%, 16: 53.3%, 23: 52.7%,
24: 48.8%, 15+23: 52.7%, 16+24: 48.8%. No Spring placement stands out.

### 8.3 AI ladder (`node tests/ladder.mjs 100 <all six pairs>`, seeds 5000–5049, each map from both sides)
| Pair | Winner's share | As Coral | Drowned per game | Shipyard in % of games |
|---|---|---|---|---|
| Easy vs random | Easy 100% | 100 / 0 | 0.21 / 4.51 | 96 / 94 |
| Medium vs random | Medium 100% | 100 / 0 | 0.13 / 3.41 | 95 / 97 |
| Hard vs random | Hard 100% | 100 / 0 | 0.15 / 2.90 | 99 / 92 |
| Medium vs Easy | **Medium 82%** (CI 73.3–88.3) | Medium 84%, Easy 20% | 0.17 / **0.37** (was 1.48) | 100 / **99** (was 0) |
| Hard vs Easy | **Hard 86%** (CI 77.9–91.5) | Hard 82%, Easy 10% | 0.09 / 0.53 | 100 / 100 |
| Hard vs Medium | **Hard 70%** (CI 60.4–78.1) | Hard 62%, Medium 22% | 0.11 / 0.32 | 100 / 100 |

Drowned outside Spring rounds per game is 0.01–0.06 for every AI. Hard vs Medium still shows a side skew: Hard
wins 62% as Coral and 78% as Violet. Run times on 4 cores (sharing the CPU with browser tests part of the
time): 8 s, 51 s, 373 s, 105 s, 643 s, 762 s.

### 8.4 Rules invariants and the stranding check (`node tests/property.test.mjs 1500`)
1,500 games, 281,017 actions, 3,606,794 checks, 0 failures, 317 s. The AI check now fails if a plan leaves more
units to drown than necessary, where "necessary" is the minimum found by an exhaustive search over moving each
unit at risk to a safe stop (or boarding) or raising a tower in place: 3,186 AI positions, **0** excess
strandings, 3 unavoidable losses (more units at risk than safe hexes and shells for towers). Before the filter
the old per-unit check found 1 stranding in 697 positions (section 4) and 1–2 per 600 games during this pass.

### 8.5 Design health (`node tests/design.mjs 40 9100`, Medium) and strategies (`node tests/balance.mjs 40 7000 200`)
| Question | Pass 2 (section 7.3) | Pass 3 |
|---|---|---|
| Actions per turn at high water, mean / minimum round | 4.13 / 2.60 (round 24) | 4.38 / 2.99 (round 24) |
| No-skiff Medium vs Medium | 32.5% | **25.0%** (CI 16.8–35.5): boats matter |
| No-tower Medium vs Medium | 45.0% | **52.5%** (CI 41.7–63.1): towers still add nothing measurable |
| Units lost in combat per side | 16.6 | 16.9 (design), 16.4 (200-game mirror) |
| Leader after round 12 / 22 wins | 59.5% / 77.8% | 67.6% / 67.6% |
| Sides using Skiffs / Stilt Towers | 97.5% / – | 97.5% / 78.8% |
| Drowned per side per game (200-game mirror) | 0.33 at Spring | 0.23 (0.21 at Spring) |

Strategy round robin (40 games per pairing, both sides), score against the field: plain Medium 66.5%, boom 61.0%,
navy 59.0%, rush 50.5%, beacons-first 38.0%, turtle 25.0%. No specialist beats plain Medium; the best scores
66.5% (CI 59.7–72.7). Run times: design 345 s, balance 1,146 s, fairness (Easy+Medium) 534 s, Hard mirror 698 s.

### 8.6 Still off target or unverified
- **Hard mirror 37.5%** for the first player (48 maps, wide interval). The human always moves first, so against
  Harbourmaster the player carries this handicap; a Hard-specific second-player bonus was not tried, because
  `secondPlayerShells` is a rule shared by all levels and the Easy and Medium mirrors are now on target.
- **Hard vs Medium side skew** (Hard 62% as Coral, 78% as Violet) points the same way.
- **Stilt Towers** (no-tower Medium 52.5%), **churn** (about 16–17 units lost per side) and the quiet **last round**
  (2.99 actions per turn) are unchanged. Not resolved.
- Everything here is AI self-play; there is still no human playtest, so match length in minutes and the feel of
  the difficulty steps are unverified with people.

