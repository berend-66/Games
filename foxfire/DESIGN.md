# FOXFIRE - Design and Technical Approach

A run-based lantern RPG. One night, one lantern, one resource. 20-30 minutes per run, portrait-first, mouse and touch.

Every number in sections 2-5 marked (T) was tuned with a throwaway Node simulation (map generator, full standoff rules, all 13 pacts, 8 boons, four bot skill levels, 400-1500 runs per configuration). Section 12 lists the measured results and section 13 lists what the simulation did NOT cover. Do not change (T) numbers without re-running the balance sim you will build in `tests/sim.js`.

---

## 1. Player experience

### 1.1 Goal

You are a small wanderer with a lantern, walking from dusk to dawn through a forest that is kinder to people who know when to be dark. The feeling to hit: quiet, a little eerie, never frantic. Every decision is the same question in a different coat: how much light is this worth?

Three design pillars:

1. **Flash, then creep.** Brightness is chosen per step. Bright light shows what is ahead and makes you strong, but costs oil. Darkness is cheap and is the only way to gather foxfire (the forest's own cold light), but walking blind into a shade gets you ambushed. The intended rhythm is: spend a bright step to read two rows, then creep through them in the dark.
2. **The forest catches you.** Wells and waystones fill a nearly empty lantern much more than a full one, a guttering lantern walks for free, and the lantern's capacity is small, so nobody snowballs and nobody spirals. Being low is tense, not terminal.
3. **Pacts are rules, not stats.** Each spirit bends one rule of the oil economy and makes one demand. Three pacts that agree with each other make a build (sneak, hunter, hoarder, edge-walker); three that argue make a hard night.

### 1.2 The first five minutes

- 0:00 Title: night forest, wanderer idle, fireflies. Buttons: Tonight's Path (daily seed), Wander (random seed), How to Play, Best Runs. First tap also unlocks audio.
- 0:20 **Dusk Gate.** Three spirits glow on the path. Each card shows one boon line, one demand line. Pick one, or "Walk alone" (+6 oil). The first-run default trio is fixed (Owl, Toad, Hare: all three are forgiving) so new players never open with Wolf or Moth.
- 0:50 **First step.** The map shows Emberpine Wood: 5 rows of 2-3 nodes and a waystone at the top. Row 1 is already revealed (never a shade). A one-line coach mark points at the brightness selector: "Dim is cheap. Bright sees further. Pick a light, then a path." The player taps Steady, taps a node, the wanderer walks, oil ticks 18 -> 16, the next row's icons fade in.
- 1:30 **First tale** (vignette). A 2-sentence scene and 2-3 choices with their costs printed on the buttons. No hidden costs anywhere in the game: risk choices print "65%: +6 / else -3".
- 2:30 **First foxfire.** Coach mark the first time the player is at 12 oil or less: "Try a Dim step: the forest's own light only shows in the dark." A green glow appears on a next-row node; stepping there at Dim gives +3.
- 3:30 **First shade** (Gloamling, Dread 5). The standoff sheet shows the shade's intent icon, three buttons (Flare 2, Shield 1, Slip 35%), and what each would do right now ("Flare: Dread 5 -> 2"). The Gloamling's cycle is Reach, Waver: shield or flare, then flare on the Waver for +2. Banish: +4 oil, a field-note discovery.
- 5:00 **First waystone.** Rest (+6 oil, at least up to 12), Trim the wick (+4 capacity, +3 oil) or Commune (a second pact). Sky has moved from orange dusk to deep blue. Region 2 begins.

---

## 2. Complete rules

### 2.1 Run structure

- A run is 5 regions. Each region is 5 path rows (2-3 nodes each, in 3 lanes) plus a 6th row holding a single node: a **Waystone** (regions 1-4) or the **Threshold** (region 5). Total: exactly **30 steps** per run. (T)
- Regions in order: 1 Emberpine Wood (pines, dusk), 2 The Sallow Marsh, 3 The Hollow Ruins, 4 The Bare Ridge, 5 The Paling (birchwood before dawn).
- You always move forward one row along an edge. No backtracking.
- Night clock: `t = stepsTaken / 30`. It drives the sky only; there is no time pressure other than oil.

### 2.2 Oil

| Constant | Value |
|---|---|
| Starting oil | 18 (T) |
| Starting capacity | 24 (T) |
| Walk alone bonus at the Gate | +6 oil (T) |
| Oil is always an integer, clamped to capacity on every gain | |

**Lose condition:** oil <= 0 after an effect resolves and no Mercy is left. **Mercy** (Firefly Mercy): you start with 1. When oil would end at 0 or less, a Mercy is consumed instead, oil is set to 4 (T), and if you were in a standoff it ends as an escape (no reward). At the Threshold that escape still counts as reaching dawn.

**Win condition:** resolve the Threshold alive (section 2.9).

Things that cannot kill: step burn (you cannot choose a brightness whose burn is >= your oil), pact-demand penalties (oil floors at 1), buying (a paid choice needs oil > cost).

### 2.3 Brightness and steps

Brightness is chosen together with each step and applies to that step and to whatever happens on the node you arrive at. It cannot be changed inside an encounter.

| | Dim | Steady | Bright |
|---|---|---|---|
| Burn per step (T) | 1 | 2 | 3 |
| Sight: rows ahead whose node types are revealed on arrival | 0 | 1 | 2 |
| Flare power L (T) | 2 | 3 | 4 |
| Base Slip chance (T) | 55% | 35% | 15% |
| Shade intents shown in a standoff | hidden | current | current + next |
| Gathers foxfire | yes | no | no |
| Tale choices | Dim-gated options | none gated | Bright-gated options |

**Guttering** (T): if oil <= 6 when you step, a Dim step burns 0. The HUD shows the flame flickering and the Dim button reads "free".

Step order (engine):
1. Validate: target is an out-edge of the current node; burn < oil (after modifiers).
2. Pay burn. Increment `stepsTaken`, pact counters (Dim steps, Spider thread).
3. Arrive. Record `ambush = node.type == shade && !node.revealed`.
4. Reveal by sight (section 2.4).
5. Foxfire: if the node has foxfire and brightness is Dim: +3 oil (T) (+2 with Fox), discoveries +1.
6. Open the node's encounter.

### 2.4 Sight

- Node positions and edges of the current region are always visible. What is hidden is each node's **type** and its **foxfire mark**.
- On arrival with sight R (Dim 0, Steady 1, Bright 2; Owl +1 at Steady/Bright), reveal the type of every node reachable from the current node within R rows. Sight never crosses a waystone. Revealed stays revealed.
- Bright also reveals **details** of reachable next-row nodes: a shade's name, Dread and Grasp; a tale's title; a shrine's three boons.
- Dim reveals **foxfire marks** on reachable next-row nodes (their types stay unknown: a green glow on a "?" node).
- The Waystone/Threshold is always known. Leaving the Gate or a Waystone reveals all of row 1 of the next region.
- **Ambush** (T): stepping onto a shade whose type you had not revealed gives it a free Loom (2 x Grasp oil) before turn 1. This is the price of walking blind and the reason sight is worth oil.

### 2.5 Node types

| Type | Icon | What happens |
|---|---|---|
| Tale | open book / "?" when unknown | A vignette (section 4.4): 2-3 choices. |
| Shade | horned shadow | A standoff (2.6). |
| Well | ringed pool | **Fill:** +8 oil, and if that leaves you below 14, set oil to 14 (T). **Scry:** +3 oil and reveal every node type and foxfire mark in this region. |
| Shrine | small roofed lamp | Offers 3 boons (4.3); buy at most one, or leave. |
| Spirit | glowing animal | That spirit offers its pact. Accept (releasing one if you hold 3), or decline for +2 oil. First meeting of each spirit is a discovery either way. |
| Waystone | standing stone with a lamp niche | Settle pact demands for the region, then choose ONE: **Rest** +6 oil, and if that leaves you below 12, set oil to 12 (T); **Trim the wick** capacity +4, oil +3 (T); **Commune** choose 1 of 2 random spirits you do not hold (or neither). A legacy ghost may also be waiting here (section 6). |
| Threshold | birch arch against a pale sky | The Long Dark (2.9). |

The "at least up to" floors on Rest and Fill are the main comeback mechanism: a wanderer who arrives with 3 oil leaves a well with 14; one who arrives with 20 leaves with 24.

### 2.6 The standoff

A shade has **Dread** (how much light it takes to banish), **Grasp** (how much it drains) and a fixed **intent cycle** of Reach / Loom / Waver that repeats. One trait at most.

| Intent | Icon | If it resolves |
|---|---|---|
| Reach | open claw | drains Grasp oil |
| Loom | tall shadow, two claws | drains 2 x Grasp oil |
| Waver | cracked shadow | drains 0; Flares against it this turn deal +2; Slip +20% |

Your actions (one per turn):

| Action | Cost | Effect |
|---|---|---|
| **Flare** | 2 oil (T) | Dread - L (2/3/4 by brightness), +2 if the shade is Wavering, plus pact/boon modifiers, minimum 1. |
| **Shield** | 1 oil (T) | The shade drains nothing this turn. |
| **Slip** | 0 | Chance = base (55/35/15) + modifiers, +20 if Wavering, +10 per failed Slip earlier in this standoff, clamped to 5-95%. Success: the standoff ends, no reward. Failure: the turn is wasted. |
| **Hold** | 0 | Nothing. Always available (the fallback when you can afford nothing). |
| Pact abilities | - | Feint (Fox), Screech (Owl), Unravel (Spider): section 4.1. |

Turn order:
1. (Before turn 1 only) Ambush: if flagged, the shade drains 2 x Grasp. Salt Ring cancels it. Check oil.
2. Show the current intent according to brightness.
3. Player acts. Screech does not use up the turn; everything else does.
4. If Dread <= 0: banished. Gain the reward (clamped to capacity). First banish of each shade type and every Great shade is a discovery. End.
5. If slipped: end.
6. Shade resolves its intent (unless Shielded). Check oil (Mercy / death).
7. Advance the cycle. After the end of **turn 9** the shade tires and withdraws: the standoff ends with no reward. (T)

The standoff sheet always previews outcomes: "Flare: Dread 9 -> 6, then it Reaches for 2". At Dim the intent preview reads "?" (you can still know the cycle from your Field Notes, which record each shade type's cycle after you first meet it; this knowledge persists across runs).

Worked example (Steady, L=3): Mire-Lurker, Dread 9, Grasp 1, cycle Reach-Loom-Waver. Turn 1 Flare (9->6), drained 1. Turn 2 Shield the Loom. Turn 3 Flare the Waver (3+2: 6->1), no drain. Turn 4 Flare (banished). Spent 2+1+1+2+2 = 8, reward 6. Bright would have spent 2+1+1+2 = 6 and finished on turn 3. A novice who simply flares every turn banishes it in three turns too, but eats the Loom: 6 + 1 + 2 = 9.

### 2.7 Pacts

- Hold at most **3 spirit pacts** plus **1 ghost pact** (section 6) in its own slot.
- Sources: the Dusk Gate (1 of 3), Spirit nodes, Commune at waystones, the tale "The Sleeping Spirit".
- Releasing a pact is free and only possible when accepting a new one at the cap. Capacity changes are undone on release; oil is clamped.
- Per-region ability charges (Feint, Screech) refill when you leave a Waystone.
- Demands are checked on arrival at the Waystone/Threshold, before anything else, and are shown as live counters on the pact chips all region ("Dim steps 1/2").

### 2.8 Discoveries and score

A discovery is any of: a named find from a tale; each foxfire gathered; first banish of each of the 10 shade types; each Great shade banished; first meeting of each spirit; first meeting of a ghost. The Journal lists them.

Score at dawn (T):

```
score = 2 x oil left
      + 15 x pacts held (ghost pact included)
      + 10 x discoveries
      + 50 for reaching dawn
      + 25 if the Long Dark was banished (not slipped, outlasted or Mercy-carried)
      + 10 x unused Mercies
```

A lost run scores `10 x discoveries + 15 x pacts held` and is listed with its fate. Best Runs keeps the top 10 by score (name, score, seed, mode, date, fate, pacts).

### 2.9 The Threshold: the Long Dark

A standoff with no ambush. Dread = 20 - 2 per pact held (ghost included) (T). Grasp 2. Cycle Reach, Loom, Waver, Reach, Loom, Loom, Waver. Slip chance -30. Reward: none (the +25 score).

You reach dawn if you banish it, slip past it, are carried by a Mercy, or are still standing after turn 9 (dawn breaks on its own: "the sun does not wait for either of you"). You lose only if the dark takes you first. Sneak builds can win without banishing; they give up the +25.

### 2.10 Seeds and modes

- **Tonight's Path:** seed string `foxfire-YYYY-MM-DD` from the local date. Same map, offers and rolls for everyone that day. One entry per day is flagged "daily" in Best Runs; replays are allowed and flagged "replay".
- **Wander:** random 6-character seed (from `crypto.getRandomValues` in the UI layer, never in rules), shown on screen and typeable on the title screen.
- An in-progress run autosaves after every action and can be resumed from the title screen.

---

## 3. Shades

(T) for every stat. Two types per region, chosen 50/50 per shade node.

| Region | Shade | Dread | Grasp | Cycle | Reward | Trait |
|---|---|---|---|---|---|---|
| 1 | Gloamling | 5 | 1 | R W | 4 | - |
| 1 | Thornshade | 7 | 1 | R R W | 5 | - |
| 2 | Mire-Lurker | 9 | 1 | R L W | 6 | Mired: Slip -20 |
| 2 | False Lantern | 7 | 2 | W R L | 5 | Light-fed: Grasp +1 if you arrived Bright |
| 3 | Hollow Sentinel | 12 | 1 | R R L W | 8 | Stone: every Flare deals 1 less (min 1) |
| 3 | Echo | 9 | 2 | R W L | 7 | - |
| 4 | Gale-Wraith | 11 | 2 | L R W | 8 | Gust: opens on a Loom |
| 4 | Ridge Stalker | 14 | 2 | R L R W | 10 | Patient: Slip -10 |
| 5 | Pale Hound | 13 | 2 | R L W | 9 | Keen: can only be slipped at Dim |
| 5 | The Unlit | 16 | 2 | R R L W | 12 | - |
| Threshold | The Long Dark | 20 - 2/pact | 2 | R L W R L L W | - | Slip -30 |

**Great shades:** regions 3, 4 and 5 each promote one shade node in rows 3-5 to a Great shade: Dread x1.5 (rounded), Grasp +1, reward x1.6 (rounded). Drawn larger with a pale crown; marked on the map when revealed.

How each is drawn (all are layered dark shapes with two pale eyes; see 8.4): Gloamling a small hunched blob with ears; Thornshade a bramble tangle; Mire-Lurker a low mound with reed spines, half below a waterline; False Lantern a thin figure holding a sickly green light; Hollow Sentinel a headless statue outline; Echo your own silhouette, mirrored and delayed; Gale-Wraith streaming horizontal ribbons; Ridge Stalker long-legged, far away, getting nearer each turn; Pale Hound a lean dog shape with white outline; The Unlit a hole in the picture with no eyes at all; The Long Dark the whole upper screen darkening, with an eye-line of faint stars going out.

---

## 4. Content

### 4.1 Spirits and pacts (13)

(T) for every number. "Favoured light" is the playstyle the pact was tuned for.

| # | Spirit | Boon | Demand / drawback | Favoured light |
|---|---|---|---|---|
| 1 | **Fox**, Ember-Tail | All foxfire marks in a region are visible on entering it. Foxfire gives +2 more (5). Fox-paths (hidden extra edges) are usable. **Feint** once per region: a Slip that cannot fail. | Walk 2 steps at Dim in every region. At the waystone lose 3 oil per missing step. | Dim |
| 2 | **Owl**, Grey Sister | Sight +1 row at Steady and Bright. You always see current and next intent. **Screech** once per region: the shade's intent this turn becomes Waver (does not use your turn). | Bright burns +1. | Steady |
| 3 | **Moth**, Pale Dancer | Flare +1 at Steady, +2 at Bright. | You cannot Slip. | Bright |
| 4 | **Toad**, Old Brine | Capacity +8. Wells +3. Rest +2. | Flare costs 3. Slip -15. | Steady |
| 5 | **Stag**, Antler-King | Shield costs 0. | Enter at least 1 shade node in every region, or lose 5 oil at the waystone. | any |
| 6 | **Heron**, Still-Water | A Flare on a Wavering shade gets +5 instead of +2. | Every other Flare deals 1 less. | Steady |
| 7 | **Bat**, Dusk-Wing | At Dim, shade nodes in the next row are revealed (so they cannot ambush you). | Flare -1. Capacity -4. | Dim |
| 8 | **Hare**, Moon-Runner | Slip +10. A successful Slip (or Feint) gives +2 oil. | Rest gives 3 less (the 12 floor still applies). | Dim |
| 9 | **Boar**, Root-Tusk | Banish rewards +4. Your first Flare in every standoff is free. | You cannot Shield. | Bright |
| 10 | **Spider**, Loom-Mother | Gain 1 Thread per node entered (max 6). **Unravel**: spend all Threads, Dread -1 per Thread (uses your turn). | Capacity -4. | any |
| 11 | **Otter**, River-Laugh | Tale choices that cost oil cost 1 less; tale oil gains +1. Shrine boons cost 2 less. | Wells give 3 less. | Steady |
| 12 | **Wolf**, Lean Winter | While oil <= 8: Flare +2 and Slip +20. | Capacity -8. | edge |
| 13 | **Crow**, Bright-Eye | +2 oil for every discovery. | Shrine boons cost 2 more. | any |

Intended builds (all measured, section 12): Fox+Bat+Hare (dark runner), Moth+Boar+Heron (hunter), Toad+Otter+Crow (pilgrim), Stag+Heron+Owl (duellist), Wolf+Spider+Fox (edge-walker), Owl+Fox+Crow (collector). Deliberate conflicts: Moth with any Dim plan (cannot Slip), Boar with Stag (free Shield you cannot use), Toad with Moth/Boar (3-oil Flares), Bat with Bright builds.

Card text is two lines, boon then demand, each under 90 characters. Each spirit gets one line of voice on its card, for example Fox: "Put that out and I'll show you something." Owl: "You look at everything and see so little." Moth: "Brighter. Brighter. Don't you dare run." Toad: "Sit. Fill up. Where is everyone always going?" Stag: "My wood has rot in it. Walk through it, not around." Heron: "Wait. ... Wait. ... Now." Bat: "I'll tell you where they are. Keep that thing low." Hare: "Don't fight it. Leave it wondering." Boar: "Hiding behind your hand? Charge." Spider: "Every step is a thread. I keep them all." Otter: "Everything's a trade if you're cheerful about it." Wolf: "A full belly makes a slow hunter." Crow: "Shiny. Mine. Well, ours."

### 4.2 Ghost pacts (legacy)

See section 6 for when they appear. A ghost offers one pact chosen by how that wanderer fell. (Not simulated; magnitudes are deliberately at or below one shrine boon.)

| Fate (first match wins) | Ghost pact | Boon | Drawback |
|---|---|---|---|
| Fell at the Threshold | Almost-Dawn | The Long Dark starts with 4 less Dread. | Rest gives 2 less (floor still applies). |
| Fell on a failed Slip | Quiet Feet | Slip +10. | A failed Slip costs 1 oil. |
| Fell to a tale's risk | Second Thoughts | Tale risks succeed 15 points more often (80%). | Capacity -3. |
| Fell in a standoff while Dim | Dark-Wise | Guttering starts at oil <= 9 instead of 6. | Bright burns +1. |
| Fell in a standoff while Bright | Last Blaze | Once per run, a free Flare that deals double. | Wells give 2 less (floor still applies). |
| Any other fall | Grudge | Flare +1 against the shade type that took them. | You cannot Slip from that shade type. |

### 4.3 Shrine boons (10)

A shrine shows 3 boons you do not own, drawn at map generation; buy at most one. Each boon can be owned once. Costs (T) for the first eight.

| Boon | Cost | Effect |
|---|---|---|
| Wide Wick | 6 | Flare +1. |
| Deep Reservoir | 5 | Capacity +8. |
| Soft Boots | 5 | Slip +15. |
| Ember Charm | 4 | Banish rewards +2. |
| Salt Ring | 6 | The first drain in every standoff is cancelled (an ambush counts as that drain). |
| Ember Seed | 8 | +1 Mercy. |
| Clear Glass | 8 | Bright burns 1 less. |
| Pilgrim's Flask | 5 | Wells and Rest +3. |
| Moon Lens | 5 | Foxfire marks in the next row are visible at Steady too (still gathered only at Dim). Information only; not simulated. |
| Spirit Bell | 4 | Commune offers 3 spirits instead of 2. Information only; not simulated. |

### 4.4 Tales (36 vignettes)

Rules for every tale:
- Six per region plus six that can appear anywhere. A tale node draws without replacement from its region's remaining pool plus the remaining "anywhere" pool, at map generation.
- Budget (T, matches the simulation's abstraction): the safe choice gives +2 to +4 oil; the giving choice costs 2-3 oil and pays in a discovery plus a lasting benefit; every gamble is exactly "65%: +6 oil / else -3 oil"; a gated choice is about 1 oil better than the safe one.
- Gates: [Dim] / [Bright] need that brightness on arrival; [Spirit] needs that pact. A gated choice the player does not meet is shown greyed with its requirement, so players learn what darkness and light unlock.
- Effect vocabulary the engine must support: `oil +/-n`, `cap +n`, `find "name"` (a discovery), `risk 65: A / B`, `reveal` (all node types and foxfire marks in this region), `weaken` (the next shade you meet this run starts with 3 less Dread; stacks), `mercy +1`, `offer` (a random spirit not held offers its pact), `standoff` (fight this region's first shade type, no ambush).
- The scene text below is final copy. The executor writes one result line (under 20 words, same voice: plain, concrete, second person, present tense, no exclamation marks) for every outcome.

**Emberpine Wood**

1. **The Charcoal Kiln.** A kiln stands open in the clearing, still warm. On its lip, a sealed jar. Under the ash, something glows that is not coal.
   A) Take the jar: oil +3. B) Bank the kiln for whoever comes next: oil -2, find "Burner's Thanks", cap +3. C) [Dim] Sift the ash for the cold glow: oil +4, find "Kiln-Ember".
2. **A Lantern in a Tree.** High in a pine hangs a lantern, lit, swaying though there is no wind. No ladder. No footprints.
   A) Climb for it: risk 65: oil +6 / oil -3. B) Leave it burning for the next traveller: oil +2, find "The High Lamp". C) [Bright] Your light finds the rope and its fraying knot. Cut and catch: oil +5.
3. **The Tally Stone.** A milestone, half sunk. Under the worn number, scratches: a tally of nights, in many hands.
   A) Rest your back against it: oil +2. B) Burn your own mark beside theirs: oil -2, find "Tally Stone", reveal.
4. **Moth Toll.** Grey moths settle on the glass by the hundred, drinking the warmth. Your light sinks to a coal.
   A) Let them drink: oil -2, find "Moth-Road", reveal. B) Shake them off; their dust burns well: oil +2. C) [Moth] They know you. They bring more than they take: oil +4.
5. **The Sleeping Pedlar.** A pedlar sleeps under his cart, hat over his face. Flasks, wicks and a brass shutter hang from the rail.
   A) Leave light on the step and take a flask: oil -3, cap +5. B) Lift a flask without the light: risk 65: oil +6 / oil -3. C) Wake him and trade road-news: oil +2, find "Pedlar's Road-Song".
6. **Windfall.** A storm-felled pine lies across the path. Resin beads along the break, thick and amber.
   A) Gather the resin: oil +3. B) [Bright] Burn a way straight through: oil -2, find "Heartwood Coal", weaken. C) [Dim] Crawl under, where the roots glow faintly: oil +4.

**The Sallow Marsh**

7. **The Ferryman's Bell.** A bell on a post at the edge of black water. The rope is wet. Something on the far bank is waiting for it to ring.
   A) Ring it and pay the fare: oil -2, find "Ferry of Reeds", reveal. B) Wade, lantern held high: risk 65: oil +6 / oil -3. C) [Heron] The heron shows you where the stones are: oil +4, find "Heron's Ford".
8. **Marsh-Lights.** Three small flames hang over the sedge, each a different colour, each beckoning.
   A) Follow the nearest: risk 65: oil +6 / oil -3. B) Cup your lantern and wait them out: oil +2. C) [Dim] In the dark only one of them casts no reflection. Take that one: oil +5, find "True Flame".
9. **The Drowned Shrine.** A roof-peak and a stone bowl stand clear of the water. The bowl still holds oil. No one has lit it in years.
   A) Take what is in the bowl: oil +4. B) Light it instead: oil -2, find "Drowned Shrine", cap +3. C) [Toad] The toad goes under and comes up with the rest: oil +5.
10. **The Leech-Gatherer.** An old woman stands knee-deep, patient as a post. "Light for luck?" she says, not looking up.
    A) Give her light: oil -2, find "Leech-Wife's Luck", weaken. B) Trade for a bottle of marsh-gas: oil +3. C) Ask her the way: oil +1, reveal.
11. **The Sunken Road.** Cobbles under a hand's depth of water: a road older than the marsh. Something bright is wedged between two stones.
    A) Reach down for it: risk 65: oil +6 / oil -3. B) Keep to the crown of the road: oil +2. C) [Bright] You can see exactly where to put your hand: oil +4, find "Sunk Coin".
12. **Frog Chorus.** Ten thousand frogs. Then, all at once, none.
    A) Stand still until they start again: oil +3. B) Call into the quiet: oil -2, find "The Hush", cap +3. C) [Bright] Raise the lantern. Something large decides against you: oil -1, weaken, find "What the Frogs Saw".

**The Hollow Ruins**

13. **The Lamp-Room.** A round room. Niches line the wall, a dead lamp in each. One niche is empty, and the size of your lantern.
    A) Drain the dregs from the dead lamps: oil +4. B) Set your lantern in the empty niche: oil -2, find "Hall of Lamps", reveal.
14. **The Stair That Goes Down.** Steps descend through the floor of a roofless hall. Warm air rises from them. It smells of oil.
    A) Go down: risk 65: oil +6 / oil -3. B) Drop a spark and count; then think better of it: oil +2. C) [Dim] Dark below, dark above: your eyes are ready. There is a cellar and it is full: oil +5, find "Undercroft".
15. **The Glass Saint.** One wall still stands, and in it a figure of coloured glass with the face gone.
    A) Pry out a strip of lead for your wick: oil +3. B) Leave a flame at its feet: oil -2, find "Saint's Candle", cap +3. C) [Bright] Flood the glass with light until the grass is all colours: find "Saint of Colours", mercy +1.
16. **The Scribe's Cell.** A desk under a fallen roof. A ledger swollen with damp. The last line stops halfway.
    A) Read it by lantern: oil +1, reveal. B) Burn it for the warmth: oil +4. C) Finish the line in soot: oil -2, find "The Last Entry", cap +3.
17. **The Chained Gate.** An iron gate, chained from the inside. Beyond it, a courtyard and a covered well-head.
    A) Climb it: risk 65: oil +6 / oil -3. B) Go around: oil +2. C) [Dim] Through the keyhole, a line of green light points at the loose bar: oil +4, find "Keyhole Light".
18. **The Dry Shaft.** A well with no water. You say a word into it. A voice answers a moment too soon.
    A) Lower the lantern on its cord: risk 65: oil +6 / oil -3. B) Ask it what is ahead: oil -2, find "The Early Echo", weaken. C) Walk on, not quickly: oil +2.

**The Bare Ridge**

19. **The Cairn.** A pile of stones at the path's high point. Every traveller adds one. Something is buried under it.
    A) Add a stone and catch your breath: oil +2. B) Unstack it: risk 65: oil +6 / oil -3. C) Leave a light on top: oil -2, find "Cairn-Light", cap +3.
20. **The Wind-Harp.** Someone strung wire between two dead trees. The gale plays it, badly.
    A) Sit in its lee and listen: oil +3. B) Tune it: oil -2, find "Wind-Harp", reveal. C) [Owl] The owl hears what the harp was strung to warn of: weaken, find "The Low Note".
21. **Goat-Track.** The path narrows to a ledge. Far below are the marsh lights you left hours ago.
    A) Edge across, lantern high: oil +2. B) Run it: risk 65: oil +6 / oil -3. C) [Dim] Feel along the wall. Your hand finds a niche, and a flask in it: oil +4, find "Ledge-Cache".
22. **The Signal Fire.** A beacon-basket on a pole, laid ready, never lit.
    A) Take the kindling oil: oil +4. B) Light it: oil -3, find "The Answered Beacon", reveal, weaken.
23. **The Sky Platform.** A wooden platform on four poles, open to the stars. A small lamp burns on it, tended by nobody.
    A) Leave an offering beside it: oil -2, find "Sky-Lamp", cap +3. B) Take the lamp: risk 65: oil +6 / oil -3. C) Sit beneath it a while: oil +2.
24. **The Struck Tree.** Split to the root by lightning, days ago. The heart of it is still smouldering.
    A) Feed your lantern from the heartwood: oil +4. B) Carve out a coal to carry: oil -2, find "Storm-Coal", weaken. C) [Bright] Your light wakes the last of the fire in it: oil +5.

**The Paling**

25. **The White Deer.** A deer the colour of the birches watches you from between them. It takes two steps and looks back.
    A) Follow it: risk 65: oil +6 / oil -3. B) Stand still until it goes: oil +3. C) [Stag] It bows. You are expected: oil +5, find "The White Hind".
26. **Birch Faces.** The eyes in the birch bark all look the same way: behind you.
    A) Don't turn. Walk: oil +3. B) Turn with the lantern raised: oil -2, find "What Follows", weaken. C) [Dim] Turn in the dark. It is only light, cold and green, and it is yours: oil +4, find "Follower's Glow".
27. **The Other Wanderer.** A figure with a lantern like yours, walking the other way. Back into the night.
    A) Share your oil: oil -3, find "The One Who Turned Back", cap +5. B) Ask what is ahead: oil +1, reveal. C) Pass in silence: oil +2.
28. **First Birdsong.** One bird, somewhere ahead, trying a note. It is still full dark.
    A) Stop and listen: oil +3. B) Whistle back: oil -2, find "Dawn Chorus", cap +3. C) Run toward it: risk 65: oil +6 / oil -3.
29. **The Last Wayside Lamp.** A lamp on a post, burning low. A board beneath it: TAKE WHAT YOU NEED. LEAVE WHAT YOU CAN.
    A) Take: oil +4. B) Leave: oil -3, find "Kept Faith", weaken, weaken.
30. **Frost-Meadow.** Grass stiff with rime. Every blade holds a star. Your steps are the only marks.
    A) Cross straight: oil +2. B) Search for the glint under the frost: risk 65: oil +6 / oil -3. C) [Dim] Without your lantern, the frost itself gives light: oil +4, find "Rime-Light".

**Anywhere**

31. **The Sleeping Spirit.** A small spirit is curled asleep in a hollow, its glow rising and falling with its breath.
    A) Tiptoe past: oil +2. B) Leave a drop of oil beside it: oil -2, find "Courtesy", offer. C) Take a pinch of its glow: risk 65: oil +6 / oil -3.
32. **The Signpost.** Four arms. Three are blank. The fourth says only: NOT THIS WAY.
    A) Obey it: oil +2. B) Disobey it: risk 65: oil +6 / oil -3. C) [Bright] Strong light shows what was scraped off the other three: oil +1, reveal, find "Three Blank Arms".
33. **Firefly Court.** Fireflies wheel in a slow ring, as if around a throne.
    A) Watch from the edge: oil +3. B) Step into the ring and bow: oil -2, find "Firefly Court", weaken. C) [Dim] They settle on you, and stay a while: oil +4.
34. **The Cold Camp.** A bedroll, a dead fire, a lantern on its side. Whoever it was left in a hurry, or did not leave.
    A) Salvage the lantern's oil: oil +4. B) Bury what is left and say a word: oil -2, find "A Wanderer's Rest", cap +3. If a legacy record exists, the result line names the most recently lost wanderer.
35. **The Toll-Shade.** A shade sits at a small table across the path, hand out, almost polite.
    A) Pay: oil -3, find "Paid Passage". B) Refuse: standoff. C) [Dim] Go by on the far side of your own shadow: risk 65: oil +6 / oil -3.
36. **Mirror Pool.** Still water. Your reflection carries a brighter lantern than you do.
    A) Reach in for it: risk 65: oil +6 / oil -3. B) Hold your lantern out to the reflection: oil -2, find "The Brighter One", cap +3. C) Look away first: oil +2.

Totals: 36 tales, 103 choices, 18 gambles, 22 gated choices (10 Dim, 7 Bright, 5 spirit). `tests/content.test.js` must assert these counts, that every tale has 2-3 choices using exactly the vocabulary above, and that every tale has at least one ungated choice that costs nothing.

---

## 5. Difficulty curve

- Region 1 teaches: no shade in row 1, Grasp 1, short cycles that include a Waver every 2-3 turns. A full misplay costs about 6 oil.
- Shade share of nodes rises by region: 22 / 28 / 32 / 38 / 42 percent (T). Tales fill the remainder (50 / 44 / 40 / 34 / 30). Wells 10, shrines 9, spirits 9 in every region.
- Regions 1-3 never have a row made only of shades. Regions 4-5 can, which forces at least a Slip attempt.
- Dread roughly doubles from region 1 to 5 (5-7 to 13-16); Grasp goes 1 to 2. Looms first appear in region 2; Great shades in region 3.
- Economy by design: a steady walker burns 12 per region; each region offers about one well (+8) and ends in a waystone (+6). The gap is closed by tales (about +2 each on safe choices), foxfire (+3) and banish rewards (4-12), and widened by flares.
- Measured oil on leaving waystones 1-4 (section 12): novice 20/19/16/13, casual 20/22/22/21, optimal 21/22/23/24. Nobody snowballs because capacity is 24.
- The final test is region 5 plus the Long Dark; most deaths happen there (as intended: a run that dies, dies late and close).

---

## 6. Legacy

- On every lost run, append a record to localStorage: `{name, seed, mode, date, region, row, fate, shadeId, brightness, pacts[], discoveries, score}`. Keep the latest 12.
- `fate` is one of `threshold`, `slip`, `tale`, `dimStandoff`, `brightStandoff`, `other`, decided in that priority order from the killing event.
- Wanderer names are generated from the run seed: one of 24 given names and one of 24 bynames ("Maren Half-Wick", "Oskar of the Low Road", "Ilse Cold-Hands"...). The executor writes both lists; no names from existing games.
- At run start, the engine receives the record list as input (`opts.legacy`). If it is not empty, one record is picked with the `legacy` RNG stream and its ghost waits at the waystone of the region where that wanderer fell (region 5 falls wait at waystone 4). Chance to appear: 70%.
- The ghost is drawn as a pale, translucent copy of the wanderer with an unlit lantern. Its panel: "{name} fell here on {date}: {fate line}." Choices: accept its ghost pact (4.2) into the ghost slot, or "Light their lantern" (oil -2, +1 discovery, the record is marked at rest and never returns). Either way the normal waystone choice follows.
- Daily runs include ghosts too (the daily board is local, so there is nothing to keep fair across machines); tests always pass an explicit `legacy` array so they are reproducible.

---

## 7. UI

Single page. A full-window Canvas2D scene with DOM overlays for all text and buttons (real buttons: focusable, readable, easy to hit). Minimum touch target 48 px. No hover-only information: on touch, long-press or tap the "i" chip to see a tooltip. Keyboard: 1/2/3 brightness, arrow keys or A/S/D to pick lane, Enter to confirm, F/S/L for Flare/Shield/sLip, M mute, H help.

### 7.1 Phone (portrait, design size 390 x 844)

```
+--------------------------------------+
| [oil gauge 16/24] Emberpine  (clock) |  HUD, 56 px. Clock = small arc, sun/moon dot at t.
| [pact][pact][pact][ghost]   [?][snd] |  pact chips with demand counters, 40 px
|                                      |
|   SCENE: sky, ridges, mist           |
|   node graph drawn over the hillside |  map area: 6 rows visible, current row at bottom,
|     o     o     o    <- row +2       |  waystone at top; rows 86 px apart, lanes at
|      \   / \   /                     |  22% / 50% / 78% of width
|       o       o      <- next row     |
|        \     /                       |
|         (you)                        |  wanderer stands on the current node
|                                      |
| [ Dim 1 ] [ Steady 2 ] [ Bright 3 ]  |  brightness selector, 64 px, shows burn
+--------------------------------------+
```

- Reachable nodes pulse softly. Tap a node to preview (edge highlights, HUD shows "16 -> 14"), tap again or press the confirm chip to walk. A setting "single-tap walk" defaults ON for mouse, OFF for touch.
- Encounters open as a bottom sheet covering the lower 58% of the screen; the scene above pans so the wanderer and the shade/spirit/landmark face each other in the top 42%.
- Sheet contents: title, 1-3 lines of text, then choice buttons stacked full-width. Each button has a label, and right-aligned its effect in numerals and icons ("-2 oil  +find  +3 cap"). Disabled choices show why.

### 7.2 Desktop (>= 900 px wide)

- The scene fills the window. The play column (max 480 px wide, full height) is centred and laid out exactly like the phone.
- Left of it, a 280 px Journal panel (pacts with full text, discoveries, field notes, last 8 log lines). Right of it, open scenery, so the wide forest is actually seen.
- Between 600 and 900 px the Journal collapses to a button.

### 7.3 Screens

1. **Title.** Animated scene, logo "FOXFIRE" in letter-spaced serif caps with a soft green glow, buttons: Tonight's Path, Wander, Resume (if a save exists), seed entry field, How to Play, Best Runs, mute toggle. Footer: version.
2. **Dusk Gate.** Three spirit cards plus "Walk alone (+6 oil)".
3. **Map** (7.1).
4. **Standoff sheet.** Shade portrait in the scene; Dread as a row of pips that empty; intent icon(s) with words ("Looms: 4"); your oil; action buttons each with a live preview; ability buttons only if owned; cycle strip from Field Notes if known.
5. **Tale sheet.** Title, scene text, 2-3 choices, then a result line with a Continue button.
6. **Well / Shrine / Spirit / Waystone / Ghost sheets.** Same sheet component, different contents.
7. **Pact swap dialog.** When accepting at the cap: your pacts as cards, tap one to release.
8. **Journal.** Tabs: Pacts, Discoveries, Field Notes (shade cycles and traits met so far, persisted), Log.
9. **How to Play.** Five short cards, each with a tiny diagram drawn by the same canvas code: (1) Oil is everything. (2) Pick a light, then a path. (3) Dark finds foxfire; blind steps get ambushed. (4) Standoffs: Flare, Shield, Slip; read the intent. (5) Pacts, wells, waystones and the fireflies' one mercy.
10. **Dawn (win).** The sky completes to sunrise, the lantern goes out by choice. Score breakdown line by line, name, seed, "Walk again" (new random seed), "Same path" (same seed), "Title".
11. **The Dark (lose).** The lantern gutters, the screen dims to the starfield, "{name} did not see morning. The forest keeps them." Fate line, score, a note that they may be met again, same three buttons.
12. **Best Runs.** Top 10 table, plus the list of lost wanderers still abroad.

---

## 8. Art direction

Canvas2D only (no WebGL: nothing here needs it, and it keeps headless testing fast). Everything is flat shapes, gradients and additive glows. Layers are cached to offscreen canvases per region and re-composited each frame; only glows, mist, fireflies and the wanderer animate. Cap devicePixelRatio at 2. Target 60 fps on a phone; skip frames gracefully. Respect `prefers-reduced-motion` (no mist drift or camera pan; fades only).

### 8.1 Palette

| Use | Colours |
|---|---|
| Sky keyframes (top, middle, horizon) | t=0.00 dusk `#2a2550` `#7a4a78` `#f2a65a`; t=0.18 nightfall `#141a3a` `#2b2f5e` `#5a4a78`; t=0.50 deep night `#070b1a` `#0d1530` `#16233f`; t=0.85 false dawn `#0f1d38` `#28466a` `#5e7f8e`; t=1.00 dawn `#5f8fb5` `#f3b79a` `#ffe2a8` |
| Ridges, far to near | `#1b2a4a`, `#142038`, `#0d1628`, `#070c18` (mixed 30% toward the current horizon colour) |
| Lantern light | core `#fff3c4`, glow `#ffb648`, edge `#e0702a` |
| Foxfire | `#7dffb0` core, `#2fbf8a` glow |
| Spirits | each has one hue: Fox `#ff9a4a`, Owl `#cfd6ff`, Moth `#f2efe2`, Toad `#9be08a`, Stag `#ffe08a`, Heron `#8ad6ff`, Bat `#b79aff`, Hare `#ffffff`, Boar `#ff7a5a`, Spider `#e6c6ff`, Otter `#7ae0d0`, Wolf `#9fb4c8`, Crow `#6f8cff` |
| Shades | body `#05060c`, eyes `#e8f0ff`, Great crown `#bfc8e6` |
| UI | sheet `#0e1424` at 92% alpha, text `#e9e4d4`, secondary `#9aa3b8`, good `#8fe0a8`, bad `#ff8a7a`, oil `#ffb648` |

Sky colours interpolate linearly in RGB between keyframes by `t`; animate `t` smoothly over 1.2 s per step.

### 8.2 Scene layers (back to front)

1. Sky: vertical 3-stop gradient.
2. Stars: 140 points from a fixed-seed generator, size 0.5-1.6 px, alpha = `clamp((0.9 - |t-0.5|*1.9), 0, 1)` with per-star twinkle (sine, random phase). A faint diagonal band of 60 extra dim stars.
3. Moon: disc radius 22 px with a soft halo, three darker craters; crosses the sky on an arc from upper left at t=0.1 to setting at right at t=0.9. At t>0.92 a sun glow rises at the horizon centre.
4. Far ridge: a polyline from summed sines (3 octaves), filled.
5. Three pine ridges: each a filled polyline with triangles stacked along it. A pine is 3 stacked isoceles triangles on a 2 px trunk, height 30-90 px by layer, jittered with the region seed. Parallax when the wanderer walks: 4 / 9 / 16 px.
6. Mist: 5 wide horizontal ellipses with radial-gradient alpha 0.06-0.12, drifting 4-10 px/s, wrapping.
7. Region dressing on the two nearest layers: Pines: dense pines, a few stumps. Marsh: reeds (thin lines with oval heads), flat water band with a reflected moon streak, leaning dead trees. Ruins: broken arches and columns (rects with arc cutouts), a stair. Ridge: bare rock steps, few wind-bent trees, sky takes 70% of the height. Paling: white birch trunks (pale vertical rects with dark notches), sparse leaves, ground frost dots.
8. Path and nodes (8.3), then the wanderer, then foreground fireflies: 18 dots, `#d8ff9a`, wandering by summed sines, each blinking on a 2-4 s cycle. More fireflies when oil is low (up to 40 while guttering: the forest is visibly helping).
9. Darkness vignette: a full-screen dark overlay (`#03050a`, alpha 0.55) with a radial hole centred on the lantern; hole radius by brightness: Dim 70 px, Steady 130 px, Bright 210 px, tweened over 400 ms, flickering +/-3%. This is the single most important visual: the glow visibly grows and shrinks with the setting, and shrinks a further 25% while guttering.

### 8.3 Map nodes

Drawn on the hillside as small clearings: a dark ellipse with a pale rim, 44 px wide, with the type icon inside (simple 2-colour glyphs drawn with paths). Unknown nodes show a soft "?" . Edges are dotted footpaths. A foxfire mark is a green pulsing halo behind the node. Visited nodes dim; the current node carries the wanderer. Great shades get a crown tick. Fox-paths are drawn as orange dotted edges only when usable.

### 8.4 Characters

- **Wanderer** (about 46 px tall): a rounded-triangle cloak (`#2b3350`, darker fold line), a wide-brimmed pointed hat (ellipse brim plus a slightly bent triangle crown, `#1c2238`), a pale face dot under the brim, a short staff in one hand and the lantern hanging from the other on a 6 px line. The lantern is a 7 x 9 px rounded rect with a bright core and an additive radial glow. Idle: the cloak hem sways 1 px and the lantern swings +/-6 degrees. Walk: a 2-frame bob while the position tweens along the edge (600 ms). Slip: the cloak drops low and alpha 0.6. Flare: glow radius x1.8 for 250 ms with a white ring. Mercy: fireflies converge on the lantern.
- **Spirits** (about 60 px): each is a single bold silhouette path in its hue with a white core line and an additive halo, bobbing slowly, with 6 orbiting motes. Shapes: Fox seated with a large curled tail; Owl a rounded body with two ring eyes; Moth open wings with eye-spots; Toad a wide low dome with two bumps; Stag head and branching antlers; Heron an S-neck and long legs; Bat spread scalloped wings; Hare long ears, upright; Boar a wedge body with tusks; Spider eight arcs around a small body on a single thread; Otter a long curve on its back; Wolf a seated lean triangle with pointed ears; Crow a perched body with a heavy beak.
- **Shades:** black shapes with soft edges (drawn twice: blurred larger copy at alpha 0.5, then a crisp copy), two pale eyes, see section 3. On Loom they scale to 1.25; on Waver they jitter and show cracks of sky colour through the body; on banish they tear into 12 fragments that fade upward.
- **Landmarks:** Well: stone ring with a moon reflection. Shrine: a post with a tiny roof and a lit niche. Waystone: a tall leaning stone with a carved spiral and a lamp niche that lights when you rest. Threshold: two birches bent into an arch with the dawn colour inside it.

---

## 9. Audio direction

WebAudio only, created on the first user gesture, master gain 0.5, mute toggle persisted in localStorage. Music timing may use `Math.random`; it is not game logic.

- **Pad:** two detuned triangle oscillators (+/-6 cents) plus one sine an octave below, through a low-pass at 600 Hz (Dim 420, Steady 600, Bright 900, glide 1 s) and a slow tremolo (0.12 Hz). Chord roots change every 14 s through D minor 9, B-flat major 7, F major 7, A minor 7 (regions transpose: Pines 0, Marsh -2, Ruins -5, Ridge +3, Paling +5 semitones; the Paling switches to the relative major set).
- **Chimes:** every 2.5-7 s one note from D minor pentatonic over two octaves, sine with a 1.8 s exponential decay, through a feedback delay (0.38 s, feedback 0.35). Foxfire nearby (a visible mark in the next row) adds a quiet high fifth.
- **Wind:** looped white-noise buffer through a band-pass (300-900 Hz, slow random walk), gain 0.03, louder on the Ridge, replaced by a frog-like filtered pulse texture in the Marsh.
- **Standoff:** the pad drops a fifth, chimes stop, and a soft heartbeat (55 Hz sine, two thumps) plays once per turn; faster when oil <= 6.
- **UI sounds** (each under 300 ms): step (a soft noise tick, pitch by brightness), flare (noise burst plus rising sine 300 -> 900 Hz), shield (low 120 Hz thud), slip success (falling filtered noise), slip fail (two low notes), oil gain (two rising notes), oil loss (one falling note), foxfire (three high glassy notes), pact (rising four-note arpeggio in the spirit's register), mercy (a cluster of 8 quick random high notes), dawn (a D major chord swelling over 4 s while the pad fades).

---

## 10. Architecture

No build step, no dependencies, nothing in `vendor/`. ES modules. Rules are pure and DOM-free.

```
foxfire/
  index.html            canvas + overlay root + <script type="module" src="src/main.js">
  style.css
  README.md
  DESIGN.md
  src/
    rules/              PURE. No DOM, no Date, no Math.random, no localStorage.
      rng.js            hashSeed(str) -> uint32 (xmur3); makeStream(seedUint32, label) ; next(streamState) -> [float, newState]
      constants.js      every number in section 2 as one frozen object C
      spirits.js        13 pact definitions (id, name, epithet, hue, voice, boonText, demandText, mods)
      ghosts.js         6 ghost pact definitions + fateOf(deathEvent)
      shades.js         10 shades + Long Dark + great()
      boons.js          10 boons
      tales.js          36 tales as data (id, region|'any', title, text, choices[{label, gate, cost, effects[], results{}}])
      names.js          name lists + nameFromSeed
      mapgen.js         generateMap(seed) -> Map
      sight.js          reveal(state, nodeId, brightness) -> list of reveals
      standoff.js       startStandoff, standoffOptions(state), applyStandoff(state, act)
      engine.js         newRun, legalActions, applyAction, snapshot
      score.js          scoreOf(state) -> {total, lines[]}
      legacy.js         recordOf(state), pickGhost(legacy, map, stream)
      bots.js           novice, casual, greedy policies: (state, legal) -> action  (used by tests and __game.autoplay)
    ui/
      main.js           boot, screen router, wires engine to views, defines window.__game
      store.js          localStorage: save, best runs, legacy, field notes, settings (all try/catch)
      scene.js          sky, stars, moon, ridges, mist, dressing, vignette (8.2)
      mapview.js        node graph drawing and hit-testing
      actors.js         wanderer, spirits, shades, landmarks
      sheets.js         DOM bottom-sheet builders for every encounter and screen
      hud.js            oil gauge, pact chips, clock, brightness selector
      audio.js          section 9
      anim.js           tween queue; `speed = 0` makes every tween resolve instantly
  tests/
    rules.test.js  mapgen.test.js  standoff.test.js  content.test.js  determinism.test.js
    sim.js              balance simulation (prints the table in section 12)
    browser.test.js     Playwright smoke and screenshot run
```

### 10.1 State shape (plain JSON, fully serialisable)

```js
state = {
  v: 1, seed: "foxfire-2026-11-28", mode: "daily"|"random", name: "Maren Half-Wick",
  rng: { tale: uint32, standoff: uint32, offer: uint32, legacy: uint32 },  // stream states; map stream is consumed at generation
  phase: "gate"|"map"|"standoff"|"tale"|"taleResult"|"well"|"shrine"|"spirit"|"waystone"|"ghost"|"swap"|"won"|"lost",
  oil: 18, cap: 24, mercy: 1, steps: 0,
  brightness: 1,                       // last used: 0 Dim, 1 Steady, 2 Bright
  pos: null | nodeId, region: 0, row: -1,
  pacts: ["owl"], ghostPact: null | {id, shadeId, fromName},
  boons: [], weaken: 0, threads: 0,
  charges: { feint: 1, screech: 1, lastBlaze: 1 },
  regionCounters: { dimSteps: 0, shadeNodes: 0 },
  discoveries: [ {id, label, step} ], met: { spirits: [], shades: [] },
  map: Map,                            // below
  encounter: null | { kind, ... },     // current sheet's data (offers, tale id, standoff sub-state)
  standoff: null | { shadeId, great, dread, grasp, cycle, i, turn, fails, salt, firstFlareFree, forcedIntent, ambushed, boss },
  log: [ {step, text} ],               // last 40
  death: null | { fate, shadeId, region, row, brightness },
  result: null | { won, score, lines[] }
}

Map = { regions: [ { id, rows: [ [nodeId...] x5 ], waystone: nodeId } x5 ],
        nodes: { [id]: { id, region, row, lane, type, out: [ids], foxOut: [ids], foxfire: bool,
                         revealed: bool, detail: bool, foxSeen: bool, visited: bool,
                         shadeId?, great?, taleId?, boons?: [3 ids], spiritId? } } }
```

### 10.2 Pure rules API

```js
newRun(seedString, opts = { mode, legacy: [], firstRun: false }) -> state           // phase "gate"
legalActions(state) -> Action[]                                                     // exhaustive, each with a preview
applyAction(state, action) -> { state, events }                                     // never mutates its input; throws on illegal
snapshot(state) -> compact object for tests (phase, oil, cap, pos, pacts, score so far)
scoreOf(state) -> { total, lines }
```

Actions:

```js
{ type: "pact", spirit: id | null }                      // gate: null = walk alone
{ type: "step", node: id, brightness: 0|1|2 }
{ type: "standoff", act: "flare"|"shield"|"slip"|"hold"|"feint"|"screech"|"unravel"|"lastBlaze" }
{ type: "tale", choice: 0|1|2 }      { type: "continue" }
{ type: "well", choice: "fill"|"scry" }
{ type: "shrine", boon: id | null }
{ type: "spirit", accept: bool, release?: id }
{ type: "waystone", choice: "rest"|"trim"|"commune", spirit?: id|null, release?: id }
{ type: "ghost", choice: "accept"|"rest" }
```

`events` is an ordered list the UI animates and the log prints: `{type:"burn", n}`, `{type:"reveal", nodes}`, `{type:"foxfire", n}`, `{type:"ambush", n}`, `{type:"flare", dmg, dread}`, `{type:"drain", n, intent}`, `{type:"slip", ok, chance}`, `{type:"banish", reward}`, `{type:"mercy"}`, `{type:"oil", delta, why}`, `{type:"find", label}`, `{type:"pact", id}`, `{type:"demand", id, penalty}`, `{type:"dawn"}`, `{type:"dark"}`. The UI never computes rules; previews come from `legalActions`.

### 10.3 window.__game

```js
window.__game = {
  version, 
  state(),                      // deep copy of the current state
  snapshot(),                   // compact snapshot
  legal(),                      // legalActions(current)
  act(action),                  // apply + render; returns events
  newRun(seed, opts),           // opts.legacy overrides localStorage; opts.skipIntro
  autoplay(policy = "casual", maxActions = 500),   // runs bots.js to the end synchronously, returns final snapshot
  setSpeed(x),                  // 0 = no animation (tests), 1 = normal
  setTime(t),                   // force sky t for screenshots without playing
  screen(),                     // "title"|"gate"|"map"|...|"won"|"lost"|"help"|"best"
  storage: { clear(), dump() }
}
```

---

## 11. Algorithms

### 11.1 RNG

`xmur3(seedString)` gives a uint32; each named stream is `mulberry32(xmur3(seedString + ":" + label))`. Streams: `map` (generation only), `tale` (risk rolls), `standoff` (Slip rolls), `offer` (gate, commune, replacement offers), `legacy`. Stream states live in `state.rng`, so a run is a pure function of (seed, legacy, action list), and choices in one system never shift rolls in another.

### 11.2 Map generator (T: this exact procedure was simulated)

```
for region in 0..4:
  for row in 0..4:
    lanes = [0,1,2]; if rand() > 0.6: remove one random lane          # 60% three nodes, 40% two
  # types
  weights = { shade: [22,28,32,38,42][region], tale: 72 - shade, well: 10, shrine: 9, spirit: 9 }
  each node: type = weighted pick; if region 0 and row 0 and type is shade: type = tale
  for need in [well, shrine, spirit]: if the region has none: convert a random tale/shade node in rows 1-4 to it
  for each row: keep only the first well, others become tale
                if region < 3 and every node is a shade: one random node becomes tale
  while shades < (region < 2 ? 2 : 3): convert a random tale (not region 0 row 0) to shade
  each non-well node: foxfire with probability 0.18
  each shade node: shadeId = one of the region's two, 50/50
  if region >= 2: one random shade in rows 2-4 becomes Great
  # edges
  each node connects to every next-row node with |lane difference| <= 1
  for each diagonal edge in random order: remove with probability 0.35 if its source keeps >= 1 out-edge and its target keeps >= 1 in-edge
  if two diagonal edges between the same rows cross, remove one (same keep rule; if neither can go, leave both)
  row 4 nodes all connect to the region's waystone
  fox-paths: pick up to 2 nodes in lane 0 or 2 (rows 0-3) whose next row has a node in the opposite outer lane; add that as foxOut
  shrine nodes: draw 3 distinct boons; tale nodes: draw a tale without replacement (region pool + 'any' pool)
  spirit nodes: draw a spirit without replacement across the run
```

Connectivity needs no repair: every row has at least 2 of 3 lanes, so every node has a neighbour within one lane in both directions before pruning, and pruning preserves in/out degree >= 1. `tests/mapgen.test.js` checks it anyway over 2,000 seeds.

### 11.3 Modifier resolution

All pact, ghost and boon effects are data: each definition has a `mods` object and the engine exposes one function per derived number, the only places these are computed:

```
burn(state, b)        = base[b] + (owl && b==2) + (darkWise && b==2) - (clearGlass && b==2); Dim -> 0 if oil <= gutter (6, or 9 with Dark-Wise)
sight(state, b)       = [0,1,2][b] + (owl && b>=1)
flareCost(state)      = toad ? 3 : 2;  0 if boar and it is the first Flare of the standoff
flareDmg(state)       = L[b] + wick + moth[b] (0/1/2) - bat + (wolf && oil<=8 ? 2 : 0) + grudge - stone
                        then heron ? (waver ? +5 : -1) : (waver ? +2 : 0); minimum 1
shieldCost(state)     = stag ? 0 : 1;  Shield unavailable with boar
slipChance(state)     = 0 if moth, or Pale Hound and not Dim, or grudge shade; else clamp(5, 95,
                        base[b] + boots 15 + hare 10 + quietFeet 10 - toad 15 + (wolf && oil<=8 ? 20 : 0)
                        + shade slip modifier + (waver ? 20 : 0) + 10 * fails)
banishReward(state)   = shade reward + charm 2 + boar 4
wellGain / restGain   = as in 2.5 with toad, otter, hare, flask, ghost modifiers; apply the floor last
```

### 11.4 Bots (for tests, autoplay and the balance sim)

- **novice:** always Steady (Dim only while guttering); picks a random out-edge, +2 preference for a revealed well when oil < 14, -1 for a revealed shade when oil < 10. Standoff: Flare whenever affordable; Slip when oil <= 8; never Shield. Tales: random choice among affordable ones. Rest at every waystone. Buys the first affordable boon if oil >= cost + 4.
- **casual:** Steady (Dim while guttering). Node value: well 12 if oil < 40% cap, 6 if oil < cap - 6, else 1; tale 3; spirit 4; shrine 4 if oil > 16 else 0; shade +1 if oil > 14 else -3; unknown 2; plus a random 0-3. Standoff: on turn 1 Slip if oil < 60% of (flares needed x flare cost + 2 x Grasp); Slip if oil <= 5; Shield on a visible Loom unless one Flare would finish; otherwise Flare. Tales: safe choice below 10 oil, otherwise giving choice if affordable with 6 to spare, gamble 20% of the time. Waystone: Commune if fewer than 3 pacts and oil >= 40% cap, else Rest if it fits, else Trim.
- **optimal (sim only):** casual's routing with brightness chosen per target (Bright onto a known shade it means to fight, Dim onto known foxfire or when guttering, else Steady) and an exact expectimax over the standoff (state: dread, cycle index, turn, fails, oil, flags; value = expected oil after, death = -40, losing the Mercy = -9). Memoise per standoff.

---

## 12. Verification plan

Run with plain `node tests/<file>`; each prints PASS/FAIL lines and exits non-zero on failure.

| Test | Measurable target |
|---|---|
| `mapgen.test.js` | 2,000 seeds: 5 regions x 5 rows of 2-3 nodes; every node has in-degree and out-degree >= 1 (row 0 in-degree from the gate/waystone); every region has >= 1 well, shrine, spirit; no shade in region 1 row 1; no all-shade row in regions 1-3; exactly one Great shade in each of regions 3-5; no tale used twice in a run; same seed gives a deep-equal map. |
| `standoff.test.js` | The worked example in 2.6 reproduces exactly (8 oil spent at Steady, 6 at Bright). Each trait, each pact modifier and each boon has one assertion on the derived number in 11.3. Turn-9 withdrawal. Mercy sets oil to 4 and ends the standoff. Ambush drains 2 x Grasp before turn 1 and Salt Ring cancels it. |
| `rules.test.js` | Step burn and guttering; cannot step with burn >= oil; sight reveals exactly R rows; foxfire only at Dim; well and rest floors (3 oil -> 14 at a well, 20 -> 24); demands (Fox 0/2 Dim steps costs 6; Stag costs 5) and that they cannot reduce oil below 1; pact cap and release restoring capacity; score formula on a hand-built state. |
| `content.test.js` | 13 spirits, 6 ghost pacts, 10 boons, 10 shades + Long Dark, 36 tales with 2-3 choices each; every effect uses only the vocabulary in 4.4; every gamble is 65 / +6 / -3; every tale has an ungated free choice; all text fields non-empty; no tale scene text over 240 characters. |
| `determinism.test.js` | 200 seeds: play with the casual bot twice, final states deep-equal. `grep` asserts no `Math.random`, `Date` or `localStorage` under `src/rules/`. JSON round-trip of a mid-run state continues identically. |
| `sim.js` | 1,000 runs per row, no legacy. Targets: novice 30-45% wins; casual 70-88%; casual with 3 random pacts 62-82%; every single pact with the casual bot >= 50%; each of the six named builds played by a bot using its favoured light >= 85%; mean oil at each waystone between 12 and 24 for casual; among casual runs that left any of waystones 1-3 with <= 8 oil, >= 50% still reach dawn (anti-spiral check); deaths in regions 1-2 under 5% of runs for casual. |
| `browser.test.js` (Playwright) | Served by `python3 -m http.server` from the repo root at `/foxfire/`. No console errors or failed requests; zero requests to other origins. Title renders; first click starts audio context (state `running`) and the mute toggle sets master gain 0. Play a seeded run through `__game.act` at speed 0 on 390x844 (touch emulation, taps on real buttons for the first 10 actions) and 1280x800; then `autoplay` to the end; assert the win or lose screen appears and "Walk again" starts a new run. Force a loss (seed + novice bot found by `sim.js`) and assert a legacy record exists and that a following run with that legacy can show the ghost sheet. Screenshots to `/tmp/shots/foxfire/`: title, gate, map at Dim / Steady / Bright (the glow radius must visibly differ), a standoff, a tale, a waystone, `setTime` at 0, 0.25, 0.5, 0.85, 1.0 (sky must visibly progress), each of the 5 regions, win, lose, help, best runs. Open and inspect every screenshot. No horizontal scroll at 360 px width; every button at least 44 px tall. |
| Timing | A casual-bot run averages about 30 steps, 4 standoffs and 20 standoff turns, 8-10 tales and 9 other sheets: about 75 decisions. At 15-25 s per decision that is 19-31 minutes. Confirm with one real hand-played run and report the time. |

### Measured in the design simulation (for comparison with `tests/sim.js`)

No pacts unless stated; 1,500 runs for the first block, 500 for pacts and builds.

| Bot | Dawn reached | Oil at dawn | Mean score | Oil leaving waystones 1-4 | Mercy used |
|---|---|---|---|---|---|
| novice | 37% | 3.7 | 140 | 20 / 19 / 16 / 13 | 89% |
| casual | 81% | 7.5 | 186 | 20 / 22 / 22 / 21 | 46% |
| casual, 3 random pacts | 72% | 8.6 | 228 | 15 / 17 / 18 / 18 | 57% |
| optimal, all Steady | 99.5% | 12.7 | 208 | 21 / 22 / 24 / 26 | 2% |
| optimal, all Dim | 99.2% | 18.2 | 228 | 23 / 25 / 26 / 26 | 5% |
| optimal, Bright hunter | 95% | 6.0 | 203 | 19 / 19 / 18 / 18 | 18% |
| optimal, adaptive | 99.7% | 12.0 | 213 | 21 / 22 / 23 / 24 | 3% |
| optimal adaptive, 3 random pacts | 98.5% | 13.2 | 275 | 15 / 18 / 21 / 23 | 5% |

- Strategy parity: all-Dim keeps the most oil but never banishes the Long Dark (0%); Steady and adaptive banish it about 60%; the hunter banishes 8 shades a run. Mean scores for the four optimal styles sit within 203-228.
- Builds (optimal play, favoured light): Fox+Bat+Hare 100% / score 293 (Bat at capacity -6); Moth+Boar+Heron 88% / 301; Toad+Otter+Crow 99.8% / 268; Stag+Heron+Owl 100% / 281; Wolf+Spider+Fox 99% / 270; Owl+Fox+Crow 100% / 299; Stag+Boar+Moth 93% / 310.
- Single pacts with the casual bot (which ignores demands and never walks Dim on purpose): Fox 56%, Bat 57% (measured at capacity -6; shipped value is -4), Boar 83%, Moth 86%, Toad 79%, Heron 81%, Owl 78%, Otter 79%, Crow 85%, Wolf 77%, Hare 72%, Stag 70%, Spider 69%. Fox and Bat are the two pacts that punish being ignored; their cards must make the demand unmissable.
- Anti-spiral: casual runs (3 random pacts) that left one of the first three waystones with 8 oil or less still reached dawn 64% of the time, against 72% overall.
- Deaths cluster late: for casual, 59% of deaths are at the Threshold, 29% in region 5, 11% in region 4, under 2% earlier.
- Tuning history worth knowing: with capacity 36 and flat +10 wells every competent bot ended above 25 oil and Dim ended at 46 (dominant); ambush-as-Loom, the 55% Dim Slip, capacity 24 and floored refills fixed it. An earlier Stag (free Shield that also dealt 2) won 100% with any style and was cut to "Shield costs 0". An earlier Heron (double damage on Waver) scored 300 at Dim and was cut to +5.

---

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| **Death spiral from one resource.** | Floored refills (well to 14, rest to 12), free Dim steps at <= 6 oil, one Mercy, capacity 24 so leaders cannot bank a lead, penalties that cannot kill, more fireflies and a spoken hint when guttering. Measured: low runs recover 64% vs 72% baseline. `sim.js` keeps this as a hard target. |
| **One brightness dominates.** | Dim: cheap and gathers foxfire but is blind, ambushed, weakest in a fight and cannot earn the +25. Bright: sees and wins fights but costs 3. Measured scores 203-228 across styles. Re-run after any number change. |
| **The standoff skill gap** (novice 37% vs optimal 99%). | Every action button previews its exact outcome including the shade's reply; Field Notes show cycles; region 1 shades are forgiving; How to Play card 4. If hand-play shows new players under about 30%, raise Mercy oil 4 -> 6 and Rest floor 12 -> 13 first (cheap for novices, nearly invisible to experts). |
| **Optimal play is safe** (99%). | Accepted: the game's ceiling is score, not survival. Best Runs, the +25 for banishing the Long Dark, discovery count and pact count keep experts reaching. Do not add a hard mode in this version. |
| **Unsimulated content.** The sim abstracted tales to their budget (safe +2..4, give -2 for a find, gamble 65% +6/-3), and did not model: Well Scry, fox-paths, ghost pacts, Moon Lens, Spirit Bell, `weaken`, `mercy +1` from the Glass Saint, the Toll-Shade standoff, Owl's intent sight, Light-fed beyond Grasp +1, the Bat at capacity -4. | All are small, optional or information-only. `tests/sim.js` runs the real engine and real tales with the bots in 11.4; if any target in section 12 fails, tune in this order: tale safe gains, well amount, shade rewards. Report the final table in the README. |
| **Too much reading on a phone.** | Scene text capped at 240 characters, result lines at 20 words, effects shown as icons and numerals on buttons, one sheet at a time. |
| **Run length.** | 30 steps fixed; measured about 75 decisions. Animations are skippable by tapping; `anim.speed` setting (1x / 2x) in the help panel. |
| **Canvas performance on phones.** | Static layers cached per region; DPR capped at 2; glow sprites pre-rendered; under 60 animated primitives per frame; reduced-motion path. |
| **Audio annoyance or autoplay blocks.** | Audio context created on first gesture only; mute persisted; master gain 0.5; no sound is required to play. |
| **localStorage unavailable or corrupt.** | `store.js` wraps every access in try/catch with schema version checks; the game runs without persistence (no resume, no legacy, session-only best runs). |
| **Rules leaking into UI.** | UI only calls `legalActions` / `applyAction` and animates `events`. `determinism.test.js` greps `src/rules/` for DOM and randomness globals. |

## 14. Deliverables checklist for the executor

`index.html`, `style.css`, `src/rules/*`, `src/ui/*`, `tests/*` as in section 10; `README.md` with rules summary, controls, how to serve and run tests, the final `sim.js` table, and known limits; title screen, How to Play panel, win and lose screens with restart, mute toggle, `window.__game`; no network requests, no asset files, no build step. Work only inside `foxfire/`. In the final report list what was verified and how, and anything broken, untested or stubbed.

---

## 15. Implementation notes and changes (executor)

Everything above was implemented as written except the points below. Each change is small and was made either because the document was silent, internally inconsistent, or measured badly on the real engine.

### Rule changes and clarifications

| Topic | Change | Why |
|---|---|---|
| Foxfire discoveries | Only the **first foxfire gathered in each region** is a discovery (max 5); every foxfire still gives its oil. | With every foxfire a discovery, the all-Dim expert scored 274 against 214-227 for the other styles (28% gap, Dim dominant). Per-region discoveries bring it to about 250 vs 218-233 (within 20%). |
| Paying can never kill | Flare and Shield need oil > cost, like every other paid choice. Hold is always available. | Section 2.2 says buying cannot kill; the standoff table did not say whether Flare/Shield count as buying. |
| Spirit node for a pact you already hold | It offers a different random spirit you do not hold (offer stream). | Spirit nodes are drawn at map generation, before the Gate pick. |
| Commune offers | Drawn on arrival at the waystone so the sheet can show them before you choose; Spirit Bell draws 3. | The action shape needs the offers to be visible. |
| Ghost sheet | A third choice, "Nod, and walk on", besides accept and light their lantern (which needs oil > 2). | Otherwise a player at 2 oil who does not want the pact has no legal choice. |
| Fox demand | Every Dim step in the region counts, including the step onto the waystone. Stag's demand is also checked at the Threshold. | The document said "every region" without saying how the last step counts. |
| Long Dark | Dread never goes below 4 (Almost-Dawn plus many pacts). `weaken` applies to it if it is the next shade you meet. | Guard against Dread 0 or negative. |
| Capacity floor | Capacity is never below 8 (e.g. Wolf + Bat + Spider + Second Thoughts). | Guard. |
| Otter | Its "-1 cost" applies to the fixed costs of tale choices, not to a gamble's loss; its "+1" applies to gamble wins. | The text was ambiguous; this matches "choices that cost oil". |
| Swap | Releasing a pact at the cap is a UI dialog that sends `release` with the accept action, not an engine phase. | Simpler, same rules. |
| Grudge without a shade | If the lost wanderer died outside a standoff with fate `other`, Grudge targets that region's first shade type. | Every ghost needs a target. |
| Tale pools | If a region's tale pool and the 'any' pool are both empty, the node becomes a shrine. Over 2,000 seeds the maximum was 33 tales in a run, so this is a guard only. | Section 11.2 did not cover exhaustion. |
| Stats display | Field Notes record a shade's cycle the first time you meet it (persisted). At Dim the cycle strip is still shown, without the "now" marker. | As in 2.6. |

### UI changes

- The map shows the **whole region at once** (start point at the bottom, waystone on the skyline) instead of scrolling with the current row at the bottom. Rows are at most 86 px apart and shrink to fit. On a 390 x 844 phone all 7 levels fit without scrolling.
- Reachable nodes are real, focusable, transparent `<button>`s laid over the canvas, so touch, mouse, keyboard and Playwright all use the same path.
- The region name lives inside the oil gauge (short form). The journal is a chip on phones and a fixed panel at 900 px and wider. Coach marks and toasts share one notice stack (beside the column on wide screens).
- A region title fades in over the scene when you enter a region.
- On the win and lose screens the wanderer stands centred above the panel; on dawn the lantern goes out.

### Balance as measured on the real engine

`tests/sim.js` runs the real engine, the real 36 tales and the bots in `src/rules/bots.js` (the design sim used abstract tales). The final table is in the README. Summary of 1,000-run rows: novice about 52%, casual about 74%, casual with 3 random pacts about 68%, expert styles 98-99%, every single pact with casual at least 56% (Bat lowest, then Fox 59%, the two pacts that punish being ignored, as the design predicted), every named build at least 89% in its favoured light, casual oil leaving waystones about 20, early deaths 0%, low-oil recovery 69%, expert style scores 219-251.

The one target that is not met is **novice 30-45%** (measured about 52%). Section 11.4 specifies a novice who "buys the first affordable boon if oil >= cost + 4", but the design sim's novice only ever bought Deep Reservoir, Wide Wick and Ember Charm. With the specified behaviour it buys Ember Seed (+1 Mercy) and Salt Ring often, which carries it to dawn more often; restricted to the three boons it measures 40%. The tuning order in section 13 (tale safe gains, wells, rewards) would also push casual below its 70% floor, so I left the (T) numbers unchanged. A gentler floor for weak play is in the spirit of the anti-spiral goal; revisit after real hand-play.

Ember Seed was briefly tried at 10 oil: it made no measurable difference to the novice, so it stays at 8.

## 16. Balance retune (verification pass)

A headless harness (`tests/harness.js`, `tests/balance.js`) now plays tens of thousands of runs through the real rules with six policy bots (`src/rules/policies.js`). With the section 2-5 numbers a sensible, pact-aware bot reached dawn about 98% of the time; the new target is 25-45% for that bot, with no light or bot policy dominating, no pact strictly best or useless, every map completable and falling behind still recoverable. The measured results, the reasoning for every change and what is still off-target are in `tests/BALANCE.md`; this section only lists the rules as they now stand. Where it disagrees with sections 2-5 and 11, this section wins. All values are in `src/rules/constants.js`.

**Economy.** Start oil 12 (walk alone +6). Burn per step Dim 1, Steady 1, Bright 2 (Dim is still free while guttering). Flare power Dim 2, Steady 3, Bright 5. Wells +6 and never below 10; Rest +4 and never below 9. Foxfire +4.

**Standoffs.** A Shield costs the shade's Grasp (at least 1), so it pays only against a Loom. An ambush drains 3 x Grasp before turn 1. Shades of regions 3-5 have Grasp +1 (Hollow Sentinel 2, the rest 3). Banish rewards are 70% of the old values (3-8; Great shades x1.6 as before).

**Map.** Shade share of nodes per region 22 / 30 / 36 / 44 / 50%. New fairness rule in the generator: some path through each region meets at most 1 shade (regions 1-3) or 2 (regions 4-5); shades on the least-shade path are turned into tales until this holds, the Great crown moves if needed, and the minimum shade count is restored off that path.

**The Long Dark.** Dread 40, minus 2 per pact held (ghost included). Grasp 3. It cannot be slipped (the Hare alone may try, at its Slip -30 and a further -55) and the Fox cannot Feint it. Dawn breaks after turn 13. No Mercy reaches the Threshold: at 0 oil there, the run is lost.

**Pacts.**

| Spirit | Boon | Demand |
|---|---|---|
| Fox | unchanged | unchanged |
| Owl | unchanged | unchanged |
| Moth | Flare +1 in every light | cannot Slip |
| Toad | capacity +6, wells +2, Rest +1 | Flare costs 3, Slip -15 |
| Stag | Shield costs 1 less | enter a shade node each region or lose 7 oil |
| Heron | Flare on a Waver +6 instead of +2 | Slip -10 |
| Bat | at Dim: next-row shades revealed, ambushes drain 1 x Grasp, Flare +2 | its gifts work only at Dim |
| Hare | Slip +10, +2 oil per Slip, may Slip the Long Dark | Rest -1 |
| Boar | first Flare in each standoff free, rewards +1 | Slip -15 |
| Spider | unchanged | capacity -2 |
| Otter | unchanged | wells -1 |
| Wolf | while oil <= 14: Flare +3, Slip +20 | capacity -2 |
| Crow | +1 oil per discovery | shrine boons cost 1 more |

**Bots.** The old `greedy` policy (expert in Bright) is renamed `hunter`; `greedy` is now the myopic bot of the harness. `tests/sim.js` and its section 12 targets were retired in favour of `tests/balance.js` and the targets in `tests/BALANCE.md`.


## Review pass

After an independent review the rules were retuned a second time (the Threshold forecast, the Threshold choice, a Mercy at the Threshold, foxfire seen ahead from any light, mid-region pact grace, and new pact and shade numbers). Where this document's numbers differ from `src/rules/constants.js`, the code is right; `tests/BALANCE.md` lists every change and the reasons.

## Final pass

The second-round acceptance and critic findings changed these rules (the code and `tests/BALANCE.md` are authoritative):

- **Dim burns half an oil a step**: 1 oil per 2 Dim steps (a paid Dim step makes the next one free; guttering Dim stays free). Steady 1, Bright 2, so brighter light always costs more per step. The map previews what each light would show from a tapped path, and after each step a line says what the light showed.
- **The first night** (no runs recorded in this browser) shapes region 1: foxfire on every node of its second row and a shown Gloamling (Dread 5, Grasp 1) on every node of its third row, no other shade there. The gate offers Owl, Toad and Hare with a plain-language line each and no Walk alone. Because the shaped region uses the map RNG differently, a first night's forest differs from the same seed on a later night.
- **Walk alone** is "the hard road": a dawn without ever holding a pact scores +45.
- **Tiers.** Each dawn unlocks the next of four nights (`C.tiers`): more Long Dark Dread and Grasp, more shade Dread (and Grasp at the top tier), no Mercy, less starting oil and lower refill floors, and a score bonus. **Medals** at 250 / 330 / 400 points are shown on the title and end screens.
- **Tales.** The 18 gambles now have odds from 40% to 75% and stakes that vary per tale; six safe choices carry a capacity price; every one of the 13 spirits opens at least one tale choice; two choices open only while guttering and one only with a ghost pact. 108 choices, 30 gated, every tale still 2-3 choices.
- The Threshold forecast is solved from the fight itself once the Long Dark fight has begun; standoff buttons say when an action puts the light out or spends the Mercy.
