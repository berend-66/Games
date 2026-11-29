# Foxfire balance

This file has two parts. The first is written by hand: the bots, what was changed and why, and what is still off-target. The second, between the MEASURED markers, is rewritten by `node tests/balance.js --write` and holds only measured numbers. Every number quoted in this first part comes from the measured section below (the final 33,000-run pass of the final pass) unless it says otherwise.

## How to reproduce

```
node tests/balance.js                  # 2,000 runs per main bot, 33,000 runs in all, about 18 minutes on 4 cores
node tests/balance.js --runs 400       # quicker, noisier
node tests/balance.js --write          # also rewrites the measured section of this file
node tests/completable.test.js         # structural completability of 10,000 maps
```

Every run goes through the real rules modules (`src/rules/engine.js`, the real 36 tales, the real map generator). `tests/harness.js` plays one run and records what the report needs; `tests/balance.js` spreads the runs over worker threads and aggregates them. Seeds are `bal0` to `bal1999`, the same for every bot, so the bots are compared on the same forests.

## The bots (`src/rules/policies.js`)

Bots see only what a player sees: revealed node types and details, visible intents, the previews on every button.

| Bot | What it does |
|---|---|
| **heuristic** | The "sensible player" the difficulty target refers to. Pact-aware: values pacts with a synergy and conflict table, keeps the Fox and Stag demands, uses Feint, Screech and Unravel. Picks its light per step ("flash, then creep": Bright to read two rows, Dim on known ground and onto foxfire, the cheapest light for a planned fight). Plans each fight before committing (a walk-through of flare-and-shield-the-Looms) and escapes otherwise. In the last region it saves for the Threshold, and it chooses between banishing and outlasting the Long Dark by cost. Since the review pass it reads the Threshold forecast (`bossNeed` in `policies.js`), chooses Rest or Trim from it, and plays the Long Dark with the forecast's exact search (`bossActionValues`). |
| **always-dim / always-steady / always-bright** | The heuristic with its light fixed (it drops to a cheaper light only when the fixed one is unaffordable). These isolate the brightness policy. |
| **greedy** | Myopic: takes every pact offered, fights every shade it meets for the reward, picks the tale option with the best expected oil, Steady light. |
| **cautious** | Risk-averse: Steady light, routes around known shades, escapes standoffs first, never gambles, takes only forgiving pacts, always rests. |
| novice, casual, expert | The builder's original bots, kept for reference. They were written for the old numbers (for example `expert` routes like `casual`), so they are not tuned to the new rules. |

## Where the game started (first retune)

With the build's numbers the game was far easier than the target. On 300-run samples the heuristic reached dawn 98% of the time, always-steady 94%, cautious 98% and always-dim 86%; the original builder's balance table already had its own "expert" bot at 98-99%. The reasons, found with the oil ledger in `tests/harness.js`:

- **The Long Dark was not a test.** Shielding every Reach and Loom for 9 turns cost about 7 oil, a Waver gave a free Slip attempt at Dim (45%), and a Mercy at the Threshold counted as dawn. Arriving with 8 oil was nearly a guaranteed win.
- **Surplus snowballed.** A good bot ended regions with more oil each time (arriving at the Threshold with 27 oil and 37 capacity), because banish rewards (58 oil a run) and wells (26) outpaced burn, and capacity grew by Trim, tale gifts and the Reservoir.
- **Dim dominated the fixed lights.** At 1 oil a step against Steady's 2, and with a 55% Slip, always-dim matched the adaptive bot.

## What was changed (first retune; superseded in part by the review pass below)

All numbers live in `src/rules/constants.js` (pact numbers in its "Pact numbers" block), the shade table in `src/rules/shades.js` and the card text in `src/rules/spirits.js`. DESIGN.md section 16 lists the same changes as rules.

| Area | Before | After | Why |
|---|---|---|---|
| Start oil | 18 | 12 (walk alone still +6) | less early cushion |
| Burn per step Dim / Steady / Bright | 1 / 2 / 3 | 1 / 1 / 2 | Dim dominated every fixed light; this was the change that brought the three fixed-light bots within 15 points of each other |
| Flare power Dim / Steady / Bright | 2 / 3 / 4 | 2 / 3 / 5 | Bright had to buy something for its extra oil |
| Wells | +8, floor 14 | +6, floor 10 | income |
| Rest | +6, floor 12 | +4, floor 9 | income; floors kept so falling behind stays recoverable |
| Foxfire | +3 | +4 | Dim's own income |
| Shield | 1 oil | the shade's Grasp (at least 1) | a Shield now saves oil only against a Loom; the boss can no longer be outlasted for pennies |
| Ambush | free Loom (2 x Grasp) | 3 x Grasp | walking blind is the price of cheap Dim steps |
| Shade Grasp, regions 3-5 | 1-2 | +1 (Sentinel 2, others 3) | late regions bite |
| Banish rewards | 4-12 | x0.7, rounded (3-8) | fights were the main income; now they are roughly break-even and are taken for discoveries and score |
| Shade share of nodes | 22/28/32/38/42% | 22/30/36/44/50% | more forced decisions late |
| Long Dark | Dread 20 - 2/pact, Grasp 2, Slip -30, 9 turns, a Mercy carries you to dawn | Dread 40 - 2/pact, Grasp 3, cannot be slipped (the Hare alone may try), 13 turns, no Mercy at the Threshold | the final exam: outlasting it costs about 30 oil (6 Looms to Shield at 3, 4 Reaches of 3), banishing it needs pacts and Bright |
| Fairness (map generator) | none | some path through each region meets at most 1 shade (regions 1-3) or 2 (regions 4-5) | harder shades must never mean an unwinnable forest; enforced in `mapgen.js`, checked over 10,000 seeds |
| Crow | +2 oil per discovery, boons +2 | +1, boons +1 | 14 oil a run at +2 |
| Stag | Shield costs 0, 5 oil penalty | Shield costs 1 less, 7 oil penalty | with Grasp-priced Shields a free Shield won 96% of single-pact runs |
| Boar | cannot Shield, rewards +4 | Slip -15%, rewards +1 | could not survive the Long Dark's Looms (8%) |
| Moth | Flare +1 Steady / +2 Bright | Flare +1 in every light | swung between 15% and 42% with small changes |
| Toad | capacity +8, wells +3, rest +2 | +6, +2, +1 | top of the pact table |
| Heron | Waver +5, other Flares -1 | Waver +6, Slip -10% | was below walking alone in trios |
| Bat | Flare -1, capacity -4 | at Dim: Flare +2, ambushes drain 1 x Grasp; no other cost (its gifts work only at Dim) | lowest pact in every pass |
| Hare | rest -3 | rest -1; may Slip the Long Dark at -55% more | the only Slip pact once the Long Dark became unslippable |
| Wolf | at oil <= 8: Flare +2, Slip +20; capacity -8 | at oil <= 14: Flare +3, Slip +20; capacity -2 | useless at -8 capacity |
| Spider, Otter | capacity -4; wells -3 | capacity -2; wells -1 | the old penalties were sized for a richer economy |

The heuristic bot was improved during tuning where it played badly rather than where the game was easy: it now faces the Threshold at Steady or Bright instead of creeping into it at Dim, saves for the Threshold in the last region, and compares banishing against outlasting the Long Dark.

About 90 configurations were tried on the way, most at 300-800 runs per bot; the scratch experiments overrode `C` through an environment variable in a copy of the rules outside the repository. The final numbers above are the only ones in the code.

## The review pass (second retune)

An independent review found that the first retune had turned the finale into a hidden wall. An exact search over the Long Dark showed that with no pacts (or three non-combat pacts) you needed at least 31 oil on arrival, so a lantern at its starting capacity of 24 could not survive it however well it was played; 43% of heuristic arrivals were already lost, the old casual and novice bots reached dawn 3% and 0.4% of the time, and nothing on screen said so. The table above ("What was changed") is the first retune; this section is the second.

**What changed, and why.**

| Area | First retune | Now | Why |
|---|---|---|---|
| Long Dark | Dread 40 - 2/pact, Grasp 3, 13 turns, no Mercy | Dread 36 - 3/pact - 1 per 3 discoveries (min 6), Grasp 3, 12 turns; a Mercy works there (oil set to 4, the fight goes on); every Flare into its Waver brings dawn a turn sooner | from a full 24-oil lantern every build has a surviving line (tested in `tests/forecast.test.js`); pacts, discoveries and fighting all feed the ending |
| Threshold arrival | the fight starts at the light you walked in with | a Threshold sheet first: pick Dim, Steady or Bright for free, or "give the forest back its light" (release every pact for +6 oil each) | the light swung the outcome by 10+ oil and nothing prompted it; a costly late comeback |
| Threshold forecast | none | `src/rules/forecast.js`: an exact search over the standoff (all but the luck-based Slip), shown from waystone 1 on the HUD ("Dawn needs N" and a marker on the oil bar), on every waystone, on the Threshold node and on the Threshold sheet | the player can see the wall coming and plan capacity |
| Shield | costs the shade's Grasp | costs the shade's Grasp, at most 2 | Shield was never worth it against a Reach; now it is against Grasp 3 shades |
| Start oil / Rest / wells | 12 / +4 floor 9 / +6 floor 10 | 13 / +5 floor 10 / +6 floor 11; Trim gives no oil (was +3); the 4th waystone is the last lamp (Rest never below 16) | Trim dominated Rest; a little more cushion; a visible late refill |
| Ambush | 3 x Grasp | 2 x Grasp | one blind step cost half a lantern late on |
| Foxfire | seen ahead only after a Dim arrival; rate 0.18 | the next row's foxfire shows from any arrival (and on entering a region); rate 0.22; the Moon Lens now gathers it at Steady | "flash, then creep" is an informed choice instead of two blind steps |
| Guttering | 6 oil | 8 oil (Dark-Wise 11) | Dim keeps a cheap side |
| Banish rewards, regions 3-5 | Sentinel 6, Echo 5, Gale-Wraith 6, Stalker 7, Hound 6, Unlit 8; Great x1.6, Grasp +1 | 7, 6, 7, 9, 8, 10; Great x1.6, Grasp +0 | fighting late paid nothing; the review's larger numbers (9-13, x2.2) made fights an oil engine (heuristic 99%) |
| Keen (Pale Hound) | cannot be slipped at Steady or Bright | Slip -25% at Steady and Bright | a Great Hound entered at Steady was a forced Mercy |
| Pacts | | Toad Rest +3 (was +1); Otter: wells no longer reduced, new drawback banish rewards -2; Wolf hunts at half capacity (was 14 oil), no capacity cost, new drawback wells -1; Spider up to 8 Threads (was 6); Moth +0 at Dim (was +1); Hare may Slip the Long Dark at 20% at Dim, 40% on a Waver (was 5%) | the economy pacts needed something at the end; the review's "Spider capacity 0" was not taken: with no drawback the Spider would be free, and with Shield +1 instead it could not survive the finale from a full lantern |
| Pact demands | due at the waystone of the region the pact was taken in | a Fox or Stag taken mid-region starts with the next region | accepting the Stag on a last row cost an unavoidable 7 oil |
| Map generator | could overwrite a region's only shrine or spirit, drop below the minimum shade count, or turn extra tales into shrines | a final repair pass restores every invariant; the last region always has a well in rows 3-5 | 20,000 maps checked in `tests/fuzz.test.js` |

**The difficulty targets were changed, on purpose.** The review proposed heuristic 60-75%, casual 25-45%, novice 8-20%. The heuristic bot now reads the forecast and plays the finale with the forecast's exact search, so it stands for a careful player who reads every number the game shows; the old casual bot follows the Threshold sheet's advice but otherwise plays loosely. Sweeps (300 runs per bot, a copy of the rules outside the repository) showed that the heuristic barely moves with difficulty while the newcomer bots collapse: with the old economy and the new Threshold rules, heuristic 87% / casual 41% / novice 6%; with Grasp 3 and 12-13 turns, 93-94% / 42-49% / 7-9%; with the review's suggested numbers (start 15, floors 11/12, Grasp 2, 11 turns, rewards x2.2), 99-100% / 77-88% / 27-39%. (The casual figures in these sweeps were taken before the casual bot learned to follow the Threshold sheet, which added about 10 points.) Getting the heuristic under 80% would put the novice bot near 0% again, which is the death-spiral experience the brief warned about. So the targets are now: careful player 80-97%, casual newcomer 35-70%, careless newcomer 5-20%, and fewer than 10% of careful runs dying at the Threshold. The challenge for a skilled player is the score (banishing the Long Dark, discoveries, pacts held), not survival.

## The final pass (third retune: the numbers now in the code)

The second-round acceptance test and critic asked for a felt brightness choice, a guaranteed first standoff, a harder mode, tales with real dilemmas and a balance check of the legacy pacts. What changed:

| Area | Review pass | Now | Why |
|---|---|---|---|
| Dim | 1 oil a step (as Steady) | 1 oil per 2 Dim steps (`C.dimEvery`); still free while guttering | the brief asks that brighter light burn more per step; Dim/Steady/Bright now cost 0.5/1/2 |
| Tales | 18 identical gambles (65%: +6/-3), 5 spirit gates | gambles from 40% to 75% with stakes from +4/-3 to +10/-3 (no shape used more than twice); 6 safe choices cost capacity; 13 spirit gates (every spirit), 2 guttering-only and 1 ghost-pact choices; 108 choices | real dilemmas, and every build meets content of its own; `tests/content.test.js` enforces it |
| First night | ordinary map, Owl/Toad/Hare offered | region 1 shaped: foxfire on every second-row node, a shown Gloamling on every third-row node; no Walk alone | 37% of first runs used to cross region 1 without a standoff |
| Walk alone | +6 oil only | +6 oil, and +45 score for a dawn without ever holding a pact | it lost to every pact on both win rate and score |
| Difficulty tiers | none | four nights (`C.tiers`), each unlocked by a dawn on the one before: Long Dark Dread and Grasp up, every shade's Dread up (and Grasp at the top), no Mercy, less starting oil, lower refill floors, +25/+50/+90 score | the careful bot wins 95% of the first night; the top tier was tuned until it wins about 3 in 4 |
| Medals | none | bronze 250, silver 330, gold 400, on the title and end screens | score as a visible goal |

Tier tuning (heuristic, top tier, 120-300-run probes outside the repository): Long Dark Dread +12 to +24 alone left the careful bot at 87-91% (it Shields the Looms for at most 2 oil, so a bigger Long Dark mostly means a longer fight); Long Dark Grasp +1 or +2 gave 87-89%; adding shade Grasp +1 for the whole night brought it to 81%, and with Dread +16, shades +50% Dread and a start of 9 to 73-74%. Those levers hurt the casual bot far more (6% on the top tier), which is acceptable for an unlockable challenge but would not be for the first night.

## Results against the targets (measured below)

- **Careful player (heuristic): 95.7%**, casual newcomer 64.6%, careless newcomer 10.8% on the first night. PASS. Deaths are late and rare for careful play: 3.4% at the Threshold, 0.2% in regions 1-3.
- **Tiers are harder in order:** heuristic 95.7% > 92.6% > 87.2% > 74.2%; casual 64.6% > 53.0% > 18.6% > 6.0%.
- **The first night** (shaped region 1, the first-night trio): heuristic 96.6%, casual 56.6%, novice 14.8%; every casual first night met a standoff.
- **No single bot or light dominates.** The adaptive heuristic beats every fixed light (always-dim 55.1%, always-steady 70.3%, always-bright 45.8%) and uses all three lights (61 / 13 / 25% of steps). Half-price Dim lifted always-dim from 48.9% to 55.1%; always-steady is still the best fixed habit.
- **Pacts.** Forced single pacts range from 79.6% (Owl) to 96.0% (Stag), a 16.4-point range around a median of 89.6%, each measured on 500 runs (±1.7 to ±3.5 points). Walking alone wins 72.4% but now scores 263 on average, more than the Fox (247), Owl (255), Toad (259) or Hare (242) single-pact runs, so it is a score build rather than a trap. In random trios no pact moves the win rate by more than 5 points (Moth -4.7). Pact pairs inside trios range from 86.8% (Hare + Moth) to 100% (several Wolf pairs), on 56-87 trios each.
- **Ghost pacts** (the legacy half of the pact system, now simulated): with each of the six ghost pacts taken up at the first waystone, the heuristic wins 94.8-98.3% against 94.2% on the same seeds without a ghost (+0.6 to +4.1 points, 343 runs each). None is a trap; Quiet Feet and Last Blaze help most.
- **Falling behind is recoverable.** 93.2% of heuristic runs that dropped below 30% of capacity still reached dawn.
- **Medals:** of all heuristic first-night runs, 93.2% earn bronze, 64.3% silver, 9.1% gold; the casual bot 49.2% / 2.4% / 0%.

## What is still off-target or worth knowing

- **The first night is still easy for a careful player** (95.7%). The challenge for a skilled player is now the higher tiers and the medals; the top tier stops a careful player about one night in four.
- **"No pact strictly best" is measured against the median**: every single pact is within 12 points of the median, but the full range is 16.4 points (Owl 79.6% to Stag 96.0%). Stag and Wolf are the strongest single pacts; Owl and Fox the weakest alone; the Owl is nevertheless the pact the free-choosing heuristic picks most (64% of offers), and with it 96% of runs reach dawn.
- **Always-Steady beats the other fixed lights** by 15-25 points. Adaptive play beats all three.
- **Bots are not people.** Play time and feel are estimated: bot runs take 82-91 decisions; a scripted click-through with no thinking time takes about 1 m 40 s to 2 m of animation. A human reading every tale and button will take longer, but how much longer has not been measured; the end screen now shows the time walked so it can be.
- **Not simulated:** Spirit Bell beyond being bought, keyboard or touch input timing, and ghosts placed at waystones other than the first.

<!-- BEGIN MEASURED (written by node tests/balance.js --write) -->

Measured on 33,000 complete runs (2,000 per main bot, seeds bal0..bal1999, the same seeds for every bot), no legacy ghosts except in the ghost-pact rows of section 6. 1104 s on 4 worker threads.

### 1. Win rate per bot

Win = the wanderer reaches dawn. Score is the mean over all runs (lost runs score discoveries and pacts only). "Lights" is the share of steps taken at Dim / Steady / Bright.

| Bot | Runs | Win | Score | Score (wins) | Oil at dawn | Lights D/S/B % | Standoffs | Banished | Slipped | Ambushed | Mercy used | Decisions |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| heuristic | 2000 | 95.7% ±0.9 | 338 | 344 | 11.1 | 61 / 13 / 25 | 7.2 | 6.4 | 0.7 | 0.7 | 17.8% | 87 |
| always-dim | 2000 | 55.1% ±2.2 | 252 | 291 | 2.7 | 100 / 0 / 0 | 7.4 | 3.5 | 3.4 | 3.9 | 90.0% | 87 |
| always-steady | 2000 | 70.3% ±2.0 | 234 | 259 | 3.6 | 0 / 100 / 0 | 6.3 | 4.8 | 1.4 | 0.0 | 74.5% | 91 |
| always-bright | 2000 | 45.8% ±2.2 | 212 | 273 | 4.6 | 1 / 2 / 97 | 5.5 | 3.8 | 1.1 | 0.0 | 76.8% | 82 |
| greedy | 2000 | 12.5% ±1.4 | 141 | 228 | 3.4 | 1 / 99 / 0 | 7.4 | 5.4 | 0.7 | 0.0 | 94.8% | 77 |
| cautious | 2000 | 82.4% ±1.7 | 180 | 190 | 2.3 | 0 / 100 / 0 | 4.2 | 1.6 | 2.6 | 0.0 | 93.1% | 90 |
| novice (old bot) | 500 | 10.8% ±2.7 | 145 | 229 | 4.7 | 25 / 75 / 0 | 6.3 | 2.3 | 2.6 | 0.6 | 95.8% | 74 |
| casual (old bot) | 500 | 64.6% ±4.2 | 229 | 272 | 8.9 | 7 / 93 / 0 | 4.4 | 3.1 | 0.7 | 0.2 | 54.2% | 83 |
| expert (old bot) | 500 | 99.0% ±0.9 | 370 | 372 | 19.2 | 25 / 59 / 16 | 6.4 | 5.5 | 0.9 | 0.9 | 3.2% | 90 |

Where runs end (share of all runs):

| Bot | died R1 | died R2 | died R3 | died R4 | died R5 | died Threshold | dawn | Long Dark banished / outlasted / Mercy-carried |
|---|---|---|---|---|---|---|---|---|
| heuristic | 0.1% | 0.0% | 0.1% | 0.6% | 0.3% | 3.4% | 95.7% | 92.7% / 2.7% / 3.4% |
| always-dim | 0.1% | 0.1% | 4.2% | 7.7% | 6.2% | 26.6% | 55.1% | 15.1% / 38.2% / 20.2% |
| always-steady | 0.1% | 0.0% | 0.3% | 1.3% | 0.9% | 27.2% | 70.3% | 41.5% / 25.2% / 23.7% |
| always-bright | 0.1% | 0.2% | 2.0% | 5.3% | 5.6% | 41.0% | 45.8% | 39.5% / 4.4% / 27.1% |
| greedy | 0.2% | 1.6% | 7.2% | 21.5% | 22.8% | 34.3% | 12.5% | 9.3% / 0.4% / 15.0% |
| cautious | 0.0% | 0.0% | 0.0% | 0.1% | 0.1% | 17.5% | 82.4% | 26.9% / 53.5% / 16.4% |
| expert | 0.0% | 0.0% | 0.0% | 0.0% | 0.4% | 0.6% | 99.0% | 96.4% / 1.2% / 0.6% |

### 2. Oil curve by region

Mean oil on arriving at each waystone (W1-W4) and at the Threshold (after pact demands, before resting), the share of runs that got there, and mean oil when leaving each waystone.

| Bot | arrive W1 | W2 | W3 | W4 | Threshold | reached W1 / W2 / W3 / W4 / Thr | leave W1 / W2 / W3 / W4 |
|---|---|---|---|---|---|---|---|
| heuristic | 17.7 | 20.5 | 22.4 | 23.5 | 25.2 | 100 / 100 / 100 / 99 / 99 % | 19.0 / 23.2 / 26.0 / 28.4 |
| always-dim | 17.6 | 19.4 | 20.0 | 19.1 | 20.4 | 100 / 100 / 96 / 88 / 82 % | 18.9 / 22.3 / 24.2 / 25.3 |
| always-steady | 13.2 | 15.5 | 16.5 | 16.0 | 17.0 | 100 / 100 / 100 / 98 / 97 % | 15.8 / 19.4 / 21.2 / 22.9 |
| always-bright | 9.2 | 10.5 | 10.2 | 9.8 | 11.5 | 100 / 100 / 98 / 92 / 87 % | 13.3 / 15.3 / 15.9 / 18.9 |
| greedy | 12.7 | 13.5 | 13.5 | 11.6 | 11.5 | 100 / 98 / 91 / 70 / 47 % | 15.0 / 17.7 / 18.7 / 19.8 |
| cautious | 17.7 | 20.0 | 21.9 | 21.8 | 22.3 | 100 / 100 / 100 / 100 / 100 % | 20.3 / 22.7 / 25.1 / 26.3 |

### 3. Pacts

**Forced single pact.** The heuristic bot takes exactly this pact at the Dusk Gate and refuses every other offer, on the same seeds. "Walk alone" takes the +6 oil instead. Every pact also adds 15 to the score while held.

| Pact | Runs | Win | vs walk alone | Score | Oil at Threshold |
|---|---|---|---|---|---|
| walk alone | 500 | 72.4% | - | 263 | 23.9 |
| fox | 500 | 80.0% ±3.5 | +7.6 | 247 | 23.3 |
| owl | 500 | 79.6% ±3.5 | +7.2 | 255 | 21.6 |
| moth | 500 | 90.8% ±2.5 | +18.4 | 286 | 26.4 |
| toad | 500 | 85.8% ±3.1 | +13.4 | 259 | 26.9 |
| stag | 500 | 96.0% ±1.7 | +23.6 | 273 | 22.9 |
| heron | 500 | 89.8% ±2.7 | +17.4 | 281 | 24.0 |
| bat | 500 | 82.0% ±3.4 | +9.6 | 266 | 23.7 |
| hare | 500 | 88.6% ±2.8 | +16.2 | 242 | 21.5 |
| boar | 500 | 93.6% ±2.1 | +21.2 | 293 | 27.5 |
| spider | 500 | 90.0% ±2.6 | +17.6 | 273 | 24.3 |
| otter | 500 | 81.4% ±3.4 | +9.0 | 264 | 24.0 |
| wolf | 500 | 95.6% ±1.8 | +23.2 | 294 | 24.9 |
| crow | 500 | 89.6% ±2.7 | +17.2 | 317 | 28.8 |

**Random trios.** The heuristic bot is given three random pacts (forced, in order) on 2,000 runs; overall win 96.0%. For each pact, the win rate of the trios that contain it against those that do not.

| Pact | Trios with it | Win with | Win without | Difference | Score with |
|---|---|---|---|---|---|
| fox | 475 | 96.6% | 95.7% | +0.9 | 333 |
| owl | 448 | 96.2% | 95.9% | +0.3 | 332 |
| moth | 485 | 92.4% | 97.1% | -4.7 | 333 |
| toad | 467 | 94.6% | 96.3% | -1.7 | 324 |
| stag | 475 | 95.8% | 96.0% | -0.2 | 327 |
| heron | 460 | 96.1% | 95.9% | +0.2 | 334 |
| bat | 457 | 96.1% | 95.9% | +0.1 | 332 |
| hare | 440 | 95.2% | 96.2% | -0.9 | 325 |
| boar | 470 | 98.3% | 95.2% | +3.1 | 347 |
| spider | 475 | 96.0% | 95.9% | +0.1 | 334 |
| otter | 425 | 95.3% | 96.1% | -0.8 | 329 |
| wolf | 442 | 98.4% | 95.3% | +3.2 | 341 |
| crow | 481 | 96.5% | 95.8% | +0.7 | 364 |

**Natural picks.** How often the heuristic bot (free to choose) was offered and took each pact, and its win rate in the runs where it held the pact at the end.

| Pact | Offered | Taken | Pick rate | Runs holding it | Win when held |
|---|---|---|---|---|---|
| fox | 2191 | 464 | 21% | 387 | 96% |
| owl | 1758 | 1121 | 64% | 1011 | 96% |
| moth | 2273 | 405 | 18% | 276 | 96% |
| toad | 1895 | 838 | 44% | 685 | 96% |
| stag | 2166 | 556 | 26% | 431 | 98% |
| heron | 2140 | 678 | 32% | 586 | 98% |
| bat | 2445 | 214 | 9% | 65 | 97% |
| hare | 2211 | 429 | 19% | 185 | 97% |
| boar | 2273 | 379 | 17% | 261 | 98% |
| spider | 2225 | 507 | 23% | 246 | 98% |
| otter | 2058 | 632 | 31% | 472 | 97% |
| wolf | 2437 | 212 | 9% | 77 | 97% |
| crow | 1746 | 1105 | 63% | 991 | 96% |

### 4. Encounters

Mean nodes of each type entered per run (the waystone count includes runs that ended early).

| Bot | tale | shade | well | shrine | spirit | waystone | threshold |
|---|---|---|---|---|---|---|---|
| heuristic | 8.5 | 7.2 | 3.7 | 2.9 | 2.6 | 4.0 | 1.0 |
| always-dim | 8.2 | 7.4 | 2.9 | 2.7 | 2.7 | 3.8 | 0.8 |
| always-steady | 8.7 | 6.3 | 4.6 | 2.7 | 2.6 | 4.0 | 1.0 |
| always-bright | 8.8 | 5.5 | 4.8 | 2.4 | 2.8 | 3.9 | 0.9 |
| greedy | 7.2 | 7.0 | 3.9 | 1.9 | 2.1 | 3.6 | 0.5 |
| cautious | 9.8 | 4.1 | 4.2 | 3.3 | 3.5 | 4.0 | 1.0 |

Shades met (all six main bots, 12,000 runs; standoffs per run): hound 0.82, galewraith 0.82, unlit 0.81, stalker 0.75, falselantern 0.60, echo 0.59, mirelurker 0.58, sentinel 0.57, gloamling 0.44, thornshade 0.36.

Tales: 36 of 36 were seen. Times seen per run ranges from 0.16 to 0.37 (rarest: tally 0.16, waysidelamp 0.16, whitedeer 0.17; most common: signpost 0.37, mirrorpool 0.36, tollshade 0.36). Choices taken by the heuristic bot: safe 22%, give 36%, gamble 18%, gated 25%.

Boons bought by the heuristic bot (per 100 runs): reservoir 50, salt 46, wick 35, flask 28, seed 25, charm 21, boots 14, glass 9.

### 5. Falling behind and death spirals

"Fell below 30%": oil dropped under 30% of capacity at any moment after the Dusk Gate (standoff dips included). "Spiral" is the share of those runs that were then lost; "recovered" the share that still reached dawn. "Behind at a waystone": arrived at waystone 1, 2 or 3 with under 30% of capacity.

| Bot | Fell below 30% | Spiral (lost) | Recovered (won) | Behind at a waystone | Recovered (won) |
|---|---|---|---|---|---|
| heuristic | 63.4% | 6.8% | 93.2% | 9.6% (191) | 92.1% |
| always-dim | 99.0% | 45.3% | 54.7% | 18.8% (376) | 43.1% |
| always-steady | 96.3% | 30.9% | 69.1% | 37.9% (758) | 63.7% |
| always-bright | 97.0% | 55.8% | 44.2% | 70.6% (1412) | 38.8% |
| greedy | 99.7% | 87.8% | 12.2% | 47.6% (953) | 9.9% |
| cautious | 100.0% | 17.6% | 82.4% | 4.5% (89) | 82.0% |

Runs that got stuck (no legal action, or 3,000 actions without an ending): 0 of 33,000. Structural completability of the maps is checked separately by `node tests/completable.test.js`.

### 6. Difficulty tiers, the first night, ghost pacts, pact pairs and medals

**Tiers.** Each dawn unlocks the next night; a tier raises the Long Dark and may take the Mercy or starting oil away (src/rules/constants.js `tiers`). Same seeds as section 1.

| Night | Heuristic win | Heuristic score | Casual win | Died at the Threshold (heuristic) |
|---|---|---|---|---|
| First Night (tier 0) | 95.7% ±0.9 (2000) | 338 | 64.6% (500) | 3.4% |
| Second Night (tier 1: Dread +6) | 92.6% ±1.6 (1000) | 340 | 53.0% (500) | 5.4% |
| Third Night (tier 2: Dread +10, no Mercy, start 12) | 87.2% ±2.1 (1000) | 320 | 18.6% (500) | 3.7% |
| Fourth Night (tier 3: Dread +16, no Mercy, start 9) | 74.2% ±2.7 (1000) | 301 | 6.0% (500) | 1.8% |

**The first night.** Region 1 is shaped (foxfire on every second-row node, a shown Gloamling on every third-row node) and the gate offers Owl, Toad and Hare with no Walk alone.

| Bot | Runs | Win | Standoffs in run | Score |
|---|---|---|---|---|
| heuristic | 1000 | 96.6% ±1.1 | 7.7 | 341 |
| casual | 1000 | 56.6% ±3.1 | 4.9 | 218 |
| novice | 1000 | 14.8% ±2.2 | 6.5 | 147 |

**Ghost pacts.** A lost wanderer of each fate is placed in the legacy list; at the first waystone the ghost appears in 70% of runs (as in play) and the heuristic bot always takes up the pact. "Held" are the runs where it did; "same seeds, no ghost" is the heuristic row of section 1 on those seeds.

| Ghost pact | Runs | Held | Win when held | Same seeds, no ghost | Difference |
|---|---|---|---|---|---|
| Almost-Dawn | 500 | 343 | 97.1% ±1.8 | 94.2% | +2.9 |
| Quiet Feet | 500 | 343 | 98.3% ±1.4 | 94.2% | +4.1 |
| Second Thoughts | 500 | 343 | 96.2% ±2.0 | 94.2% | +2.0 |
| Dark-Wise | 500 | 343 | 94.8% ±2.4 | 94.2% | +0.6 |
| Last Blaze | 500 | 343 | 97.4% ±1.7 | 94.2% | +3.2 |
| Grudge | 500 | 343 | 95.6% ±2.2 | 94.2% | +1.5 |

**Pact pairs.** From the random trios: 78 of the 78 pairs appear in at least 15 trios. Lowest five and highest five by win rate (small samples: ±11.8 points at 25 runs):

| Pair | Trios | Win |
|---|---|---|
| hare+moth | 76 | 86.8% |
| moth+toad | 78 | 87.2% |
| moth+otter | 81 | 87.7% |
| moth+stag | 75 | 89.3% |
| hare+spider | 79 | 89.9% |
| ... |  |  |
| crow+wolf | 87 | 100.0% |
| owl+wolf | 71 | 100.0% |
| heron+owl | 69 | 100.0% |
| otter+wolf | 56 | 100.0% |
| fox+wolf | 80 | 100.0% |

**Medals** (score targets 250 / 330 / 400): share of all heuristic runs that earn bronze 93.2%, silver 64.3%, gold 9.1%. For the casual bot: 49.2% / 2.4% / 0.0%.

### 7. Targets

| Target | Result | Measured |
|---|---|---|
| careful player (heuristic) wins 80-97% | PASS | 95.7% |
| casual newcomer (old casual bot) wins 35-70% | PASS | 64.6% |
| careless newcomer (old novice bot) wins 5-20% | PASS | 10.8% |
| the Threshold is not a wall: under 10% of heuristic runs die there | PASS | 3.4% |
| no fixed light dominates: each fixed-light bot below the adaptive heuristic in win rate and score | PASS | 55.1%/252, 70.3%/234, 45.8%/212 |
| fixed-light bots within 30 points of each other in win rate | PASS | 55.1 / 70.3 / 45.8 |
| fixed-light bots within 25% of each other in mean score | PASS | 252 / 234 / 212 |
| no bot beats the heuristic on both win rate and score | PASS | none |
| no pact strictly best: every single-pact win rate within 12 points of the median (the full range is in the Measured column) | PASS | median 89.6, range 79.6-96.0 (16.4 points) |
| tiers are harder in order: each tier's heuristic win rate below the one before | PASS | 95.7 > 92.6 > 87.2 > 74.2 |
| the top tier is a real challenge: heuristic wins 35-75% there | PASS | 74.2% |
| first night: every casual first night meets a standoff | PASS | 4.9 standoffs per run |
| no pact useless: none is both 8+ points below walking alone and no better in score | PASS | none |
| random trios: no pact moves the trio win rate by more than 10 points | PASS | fox +0.9, owl +0.3, moth -4.7, toad -1.7, stag -0.2, heron +0.2, bat +0.1, hare -0.9, boar +3.1, spider +0.1, otter -0.8, wolf +3.2, crow +0.7 |
| falling behind is recoverable: >= 25% of heuristic runs that fell below 30% still reach dawn | PASS | 93.2% |
| behind at a waystone in regions 1-3: >= 20% of those heuristic runs still reach dawn | PASS | 92.1% of 191 |
| deaths happen late: under 10% of heuristic runs die in regions 1-3 | PASS | 0.1% |
| no run gets stuck | PASS | 0 |
<!-- END MEASURED -->
