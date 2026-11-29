# LOW TIDE — Design and Technical Approach

Turn-based hex strategy, you (Coral) versus the computer (Violet), 24 rounds, 10–15 minutes.
The sea level follows a published table. Everything you do is a bet on that table.

> **Which document is authoritative (updated 2026-11-29).** This file is the original design plus the change
> notes of sections 13–15. Where it disagrees with the code, `src/rules/config.js` (every rules number) and
> `README.md` (rules summary, controls, known limits) are authoritative. Section 2 has been updated inline for
> the numbers that changed: Warden 6, Skiff 3 shells / 4 HP, Shipyard 2, Violet's extra 5 starting shells,
> militia 2, the Skiff high-ground rule, and the Spring rounds (now picked from rounds 15, 16, 23, 24 by
> `seed % 6`). Sections 10–11 and the old balance numbers in 13 are historical; current measurements are in
> `tests/BALANCE.md` section 8.

Status of the numbers: every value in section 2 was run through a throwaway rules prototype with a greedy
one-turn AI playing itself (400-game batches) and a 1000-seed generator sweep. Results are in section 11.
What the prototype did NOT exercise is listed there too. Treat section 2 as the contract; do not re-tune
without re-running the simulations in section 10.

---------------------------------------------------------------------------------------------------

## 1. Player experience

### 1.1 Goal
The player should feel like a harbour pilot, not a general: the winning move is rarely "attack", it is
"be on the right rock one round before the water arrives". Three feelings to deliver, in order:
1. Reading: "the bar opens in two rounds and closes two rounds later" is visible at a glance, never computed.
2. Nerve: walking a Runner out onto the flats for shells, knowing exactly when it must turn back.
3. The last crossing: the match always ends at high water (rounds 22–24 are Mid, High, High-or-Spring), so
   the final beacon count is settled by who pre-positioned garrisons at the last ebb (rounds 19–20) and who
   kept a Skiff for the end.

Design pillars: no dice, no hidden information, whole-turn undo, every consequence previewed before commit.

### 1.2 The first five minutes
- 0:00 Title screen: animated sea, three buttons (Daily map, Random map, Tutorial), difficulty chips,
  "How to play". First-time players get the Tutorial button highlighted.
- 0:10 Tutorial "First Crossing" (section 3.6), about 3 minutes, 8 scripted beats, each one tap or two.
- 3:15 Match start. Round 1, tide Mid and falling. Player has a Warden on the capital, a Runner beside it and
  10 shells (8 + 2 income). The gauge shows Ebb arriving in round 3. Natural first turn: recruit a Runner (3),
  build a Village (4), send the first Runner toward the home beacon (3 hexes away).
- 3:45 Round 2 (Low): Shore hexes are dry; Runner lights the home beacon; second Runner heads for the flats.
- 4:15 Round 3 (Ebb): the sandbar to the centre island appears. Shell beds glitter. Harvest (+3 each), or
  run for the centre beacon. Amber outlines already mark where the water returns in round 5.
- 5:00 Round 4 (Ebb, last dry round on the flats): the first real decision. Stay out for one more harvest and
  walk back on shore hexes next round, raise a Stilt Tower on the bar as a permanent stepping stone (5), or
  commit a Warden across to hold the centre through the coming high tide.

---------------------------------------------------------------------------------------------------

## 2. Complete rules

### 2.1 Board
- Hexagonal map of radius 6 (127 hexes), pointy-top hexes, axial coordinates (q, r), centre (0, 0).
  The map is point-symmetric: hex (q, r) and hex (−q, −r) always have the same elevation and features.
- Elevation per hex, 0–5:

| Elev | Name   | Underwater when tide is | Notes |
|------|--------|-------------------------|-------|
| 0    | Deep   | always                  | Skiffs only. |
| 1    | Flats  | Low, Mid, High, Spring  | Dry only at Ebb. Shell beds live here. Sandbars are chains of Flats. |
| 2    | Shore  | Mid, High, Spring       | Dry at Ebb and Low. |
| 3    | Meadow | High, Spring            | |
| 4    | Hill   | Spring                  | |
| 5    | Crag   | never                   | Capitals and beacon sites only. Nothing can be built here. |

- Tide level, 0–4: 0 Ebb, 1 Low, 2 Mid, 3 High, 4 Spring.
  **A hex is underwater when elevation <= tide level.** Otherwise it is dry.
- Fixed features: 2 capitals (Crag), 5 beacon sites (Crag: one home beacon per player 3 hexes from their
  capital, two flank beacons roughly equidistant from both capitals, one at the centre), 6 shell beds (Flats).

### 2.2 The tide table
- A match is 24 rounds. Base cycle of 8 rounds, repeated three times:
  `Mid, Low, Ebb, Ebb, Low, Mid, High, High` = levels `2,1,0,0,1,2,3,3`.
- Spring tides: `seed % 6` picks which High rounds of the last two cycles become Spring (level 4):
  0 -> 16; 1 -> 24; 2 -> 16 and 24; 3 -> 15; 4 -> 23; 5 -> 15 and 23. Rounds 7 and 8 are never Spring.
  (Until review pass 3 it was `seed % 3` over rounds 16 and 24 only; see 15.3.)
- The whole table is fixed at match start and public. The gauge shows the current round plus the next 9.
- Dry-round counts per 8-round cycle: Flats 2, Shore 4, Meadow 6, Hill 8 (7 in a Spring cycle).

### 2.3 Round and turn order
Round r = 1..24:
1. **Tide step.** Level becomes T[r]. (Skipped effects in round 1.) Then, simultaneously:
   - every land unit that is not aboard a Skiff and stands on an underwater hex without a Stilt Tower is
     lost (drowned);
   - every shell bed that is underwater becomes full again;
   - Skiffs on dry hexes are beached (cannot move until the hex is underwater again; nothing else changes).
2. **Coral turn**, then 3. **Violet turn.** Coral (the human) always moves first. Each turn:
   a. If one of your land units stands on the enemy capital, you win immediately.
   b. Militia: an enemy unit standing on your capital takes 2 damage (it may die). [Changed from 1, see 13.1]
   c. Income: +2 shells for the capital, +1 for each Village you own that is not underwater.
   d. All your units become ready.
   e. You take any number of actions in any order, then End Turn.
4. After Violet's turn in round 24 the match is scored (2.9).

Consequence to teach: **end your turn only on ground that is dry at the next round's level** (or on a
Stilt Tower, a Crag, or aboard a Skiff). Both players get exactly one turn at every tide level.

### 2.4 Units
One unit per hex (a Skiff with its passenger counts as one). Unit cap: 7 units per player, Skiffs and
passengers included.

| Unit   | Cost | HP | Attack | Move | Terrain | Special |
|--------|------|----|--------|------|---------|---------|
| Runner | 3    | 2  | 1      | 3    | dry land, any Stilt Tower | Slips past Wardens (ignores zone of control). No counter-attack. |
| Warden | 6 (was 5, see 13.7) | 4  | 2      | 2    | dry land, any Stilt Tower | Zone of control. Counter-attacks for 1. |
| Skiff  | 3 (was 4, see 13.7) | 4 (was 3, see 14.4) | 1      | 4    | underwater hexes without a building | Carries one land unit. No counter-attack. |

Per turn each unit may **move once, then take one action** (attack, seize, harvest, raise tower), or act
without moving. After acting it is done. Moving without acting is fine. Newly recruited units are done.

Movement:
- Every step costs 1. Land units step onto hexes that are dry at the current level, or onto any Stilt Tower
  hex (yours, the enemy's, flooded or not). Skiffs step onto underwater hexes that contain no building
  (so at High tide Skiffs sail over Meadows, and a Stilt Tower in a channel blocks boats).
- You may pass through your own units, never through enemy units, and may not stop on an occupied hex
  (exception: boarding).
- Zone of control: a Warden that enters a hex adjacent to an enemy Warden must stop there. Runners and
  Skiffs neither suffer nor exert zone of control.
- Boarding: a land unit may end its move on a friendly Skiff with no passenger, entering it like any
  other hex (cost 1 step). It is then done for the turn. The Skiff may still move this turn if it has not.
- A passenger moves with its Skiff, cannot be targeted, cannot act, and is lost if the Skiff is destroyed.
- Disembarking: a ready passenger may step to any dry, empty hex (or empty Stilt Tower) adjacent to its
  Skiff. That is its whole move; it may then take an action.
- A beached Skiff cannot move. It can still attack, be boarded and be left.

### 2.5 Combat (deterministic)
Attack an adjacent enemy unit. Passengers cannot attack.

    damage = attacker.attack
             + 1 if the attacker's hex elevation is higher than the defender's   ("high ground")
             - 1 if the defender is a land unit standing on a Stilt Tower it owns ("cover")
             minimum 1

    A Skiff counts as elevation -1 for this comparison, whatever hex it floats on, but a land unit gets
    the +1 against a Skiff only from a Meadow (3) or higher (14.4).

If the defender survives it counter-attacks for `attack - 1` with no modifiers (Warden 1, Runner 0, Skiff 0).
Units at 0 HP are removed. The attacker does not advance. There is no healing.
Reference outcomes (level ground): Warden kills a Runner in one hit; Warden vs Warden deals 2 and takes 1;
a Runner needs high ground to kill a Runner in one hit.

### 2.6 Buildings
One building per hex. Buildings are never destroyed, only seized.

| Building    | Cost | Limit owned | Placed by | Where | Effect |
|-------------|------|-------------|-----------|-------|--------|
| Village     | 4    | cannot build while you own 3+ | build menu | dry Shore/Meadow/Hill hex in your territory, no building, no enemy unit | +1 shell per turn unless underwater that turn |
| Stilt Tower | 5    | cannot raise while you own 5+ | a Runner or Warden, as its action, on the hex it stands on | any Flats/Shore/Meadow/Hill hex without a building and not a shell bed (13.2) | Never underwater: any land unit on it survives every tide. Cover for its owner's unit. Claims territory radius 1. Blocks Skiffs. |
| Shipyard    | 2 (was 5, then 4; see 13.7, 14.4) | cannot build while you own 1+ | build menu | dry Flats–Hill hex in your territory that is adjacent to at least one Deep hex | Skiffs are recruited onto an underwater, empty, building-free hex adjacent to it |
| Beacon      | free | — | pre-placed on the 5 beacon sites, starts unlit | — | Lit for a player by Seize. Victory points. |
| Capital     | —    | — | pre-placed | — | Recruit point, +2 income, militia 2 (13.1), lose it and you lose. No cover. |

- **Territory** = hexes within 2 of your capital, plus hexes within 1 of each Stilt Tower you own.
- **Recruit** (build menu): Runner/Warden appear on your capital hex or an adjacent hex, which must be dry
  and empty. Skiffs appear next to your Shipyard as above.
- **Seize** (unit action, free): a land unit standing on an enemy Village, Stilt Tower or Shipyard, or on a
  beacon that is not yours, makes it yours immediately. Seized buildings may exceed the limits.
- **Harvest** (unit action): a land unit standing on a full, dry shell bed gains you 3 shells; the bed is
  empty until it has been underwater again.

### 2.7 Economy summary
Start: 8 shells each (Violet, who moves second, gets 5 more: 13; see 13.7), a Warden on the capital, and a Runner on the capital-adjacent hex closest to the map
centre (ties: lowest hex index for Coral; Violet always gets the mirror hex). Income is paid at the start of
every turn including the first, so Coral has 10 shells to spend in round 1 and Violet 15.
Income per turn 2–5 (capital 2 + up to 3 Villages) plus harvests (6 beds x 3 shells x 3 ebbs = 54 shells in
play per match). Prototype average: 97 shells earned per player per match, about 4.0 per turn.

### 2.8 Undo
Every action of the current turn can be undone, back to the start of the turn, until End Turn is pressed.
(There is no hidden information and no randomness, so this leaks nothing.)

### 2.9 Winning
1. **Capital:** you start your turn with a land unit on the enemy capital (it entered on your previous turn
   and survived the militia point and the defender's whole turn). Immediate win.
2. **Beacons:** after round 24, the player with more lit beacons wins.
3. Tie on beacons: higher holdings wins, holdings = shells + cost of every living unit + cost of every owned
   Village/Stilt Tower/Shipyard. Still tied: draw.
There is no elimination rule; a player with no units still recruits.

---------------------------------------------------------------------------------------------------

## 3. Content list

### 3.1 Units — Runner, Warden, Skiff (table 2.4). Nothing else.
### 3.2 Buildings — Village, Stilt Tower, Shipyard, Beacon, Capital (table 2.6). Nothing else.
### 3.3 Terrain — Deep, Flats, Shore, Meadow, Hill, Crag (table 2.1) and the shell-bed feature.
### 3.4 Tide tables — three variants (2.2) plus the tutorial table (3.6).
### 3.5 Match modes
- **Daily map:** seed = FNV-1a 32-bit hash of the string `lowtide-YYYY-MM-DD` (UTC date). Same map and tide
  table for everyone that day. Title shows "Daily — 28 Nov" and the best result stored in localStorage.
- **Random map:** seed from `crypto.getRandomValues` (UI layer only). Seed shown in the menu; `?seed=N`
  and `?diff=easy|medium|hard` URL parameters reproduce a match.
- **Tutorial:** fixed scenario below.

### 3.6 Tutorial scenario "First Crossing" (part 1; part 2 "High Water" is described in 15.2)
Radius 4 map (61 hexes), hand-authored, 8 rounds, tide table `1,0,0,1,2,3,3,2`. The enemy is scripted (no
search). Rows r = −4..4, q ascending from max(−4, −4−r) to min(4, 4−r), digits are elevations:

    r=-4:  0 0 0 0 0
    r=-3:  0 0 0 2 3 0
    r=-2:  0 0 0 1 3 5 3          (3,-2) Violet capital
    r=-1:  0 2 0 0 1 2 3 0
    r= 0:  0 3 2 1 5 1 1 0 0      (0,0) beacon
    r= 1:  3 4 3 1 1 0 0 0        shell bed at (0,1)
    r= 2:  4 5 3 2 0 0 0          (-3,2) Coral capital
    r= 3:  3 4 2 0 0 0
    r= 4:  0 0 0 0 0

Start: Coral Warden on (−3,2), Runner on (−2,1), 6 shells. Violet Warden on (3,−2), Runner on (2,−1).
Second shell bed at (1,−1). Beats (each beat locks input to the highlighted target and shows one sentence):
1. R1 Low. "Tap your Runner." Range appears. "The gauge says Ebb next round."
2. Move Runner to (−2,0) Shore. End turn. Water visibly drops; the bar appears.
3. R2 Ebb. Move Runner to (0,1), Harvest (+3). "Amber outline = floods when the gauge says so."
4. Recruit a Warden onto (-2,1). End turn. (Scripted Violet Runner walks to (1,0).)
5. R3 Ebb. Runner to (0,0), Seize: beacon lit. The original Warden walks from the capital to (−1,1)
   (passing through the new Warden); "Raise Stilt Tower" (5 shells).
6. Warning demo, same turn: "Move your new Warden from (-2,1) onto the sand at (-1,0)." Its destination is
   tinted amber. "Press End Turn." The sheet says "1 unit will drown". The player is told to choose Go back,
   press Undo (the Warden returns to the Meadow), then End Turn. (The Violet Runner stays on the Flats.)
7. R4 Low: the Violet Runner drowns on screen. "The tide beats everyone the same."
8. Still R4: "Tap and hold round 6 on the gauge." The board is shown at High tide (only the Crags, the
   Hills and the tower stand clear). Release. Panel "You are ready" with buttons Play daily map / Back to title.
The scripted Violet Warden never leaves its capital; the scripted Violet Runner makes exactly one move
(beat 4) and then stays on (1,0) until it drowns.
The executor must verify the script with a headless test (every scripted action legal, the Violet Runner
drowns at the round-4 tide step, the Coral Warden on the tower survives it, the end panel is reached) and
may move a scripted step by one hex if a legality check fails; the beats
themselves are fixed.

---------------------------------------------------------------------------------------------------

## 4. Difficulty curve

Within a match (same for every map, by construction of the tide table):
- Rounds 1–2 (Mid, Low): build order, home beacon. No contact is possible; capitals are 10 hexes apart.
- Rounds 3–4 (Ebb): first bars. Harvest versus centre grab. Low stakes, few units (4–5 each).
- Rounds 5–8 (Low, Mid, High, High): first isolation. Whoever left a unit on the centre Crag keeps it.
  First drownings for careless players. Unit count reaches 6–7.
- Rounds 9–16: second cycle with full armies; first real fights at the round 11–12 ebb; Spring at 16 on
  two of three tables (only Crags, towers and Skiffs are safe).
- Rounds 17–24: final cycle. Last ebb at 19–20 is the last land crossing; rounds 22–24 are boat-only.

Across opponents:

| Level | Name          | Search | Behaviour |
|-------|---------------|--------|-----------|
| Easy   | Deckhand      | depth 1 turn, beam 3, 3 plans, picks among plans within 1.5 eval points of best with the seeded RNG, 300 ms | Never drowns a unit at the very next tide step; can be stranded two steps out; ignores Skiffs; never defends the capital proactively. |
| Medium | Mate          | depth 2 turns, beam 6, 5 plans, 800 ms | Sees your reply. Uses the two-step strand check. Builds a Shipyard late. |
| Hard   | Harbourmaster | iterative deepening to depth 4 turns, beam 8/5/4/4, plans 6/4/3/3, 2500 ms | Full tide-time ETA evaluation, plans the last crossing, ferries, punishes an empty capital. |

Default selection is Easy until a win is recorded in localStorage, then Medium.

---------------------------------------------------------------------------------------------------

## 5. UI

### 5.1 Screens
1. **Title:** full-bleed animated sea with a slowly tide-cycling sample island behind the word LOW TIDE.
   Buttons: Daily map, Random map, Tutorial. Difficulty chips (Deckhand / Mate / Harbourmaster). Small
   buttons: How to play, mute. Footer: today's daily result if any.
2. **Match:** board, top bar, tide gauge, context bar (below).
3. **How to play** (overlay, reachable from title and match menu): six cards with drawn mini-diagrams:
   The tide table / Moving and drowning / Fighting / Building and shells / Skiffs / Winning. Rules text is
   section 2 condensed to under 220 words total.
4. **Menu** (overlay in match): Resume, How to play, Restart same map, New random map, Quit to title,
   sound toggle, seed display.
5. **End screen:** WIN / LOSS / DRAW in large type, reason line ("Beacons 3–2", "Capital taken in round 14",
   "Holdings 31–27"), a small strip chart of beacons held per round for both sides, stats (shells earned,
   units lost in combat, units drowned), buttons Rematch (same seed), New map, Title.
6. **Tutorial** uses the match screen with a caption card and a dimmed board except the target.

### 5.2 Match layout — phone portrait (reference 390 x 844)
- Top bar 44 px: round "7 / 24", tide name with up/down arrow, shells (shell glyph + number, "+4" income in
  small type), beacon score as five pips coloured by owner, menu button.
- Tide gauge 64 px, full width: 10 columns (current round first, highlighted). Each column is a vertical
  bar whose water height = level (0–4), coloured water, Spring columns capped with a red-orange crest, round
  number under it. Tapping/holding a column previews the board at that level (ghost water, 40% opacity, plus
  a caption "Round 11 — Ebb"); release returns. A thin marker row under the gauge shows which rounds are
  yours-then-theirs (always both).
- Board: remaining height. Default fit: hex radius about 16.6 px (13 hex widths in 374 px). Pinch to zoom
  (1x–2.5x), drag to pan, double-tap to zoom on a hex. Taps resolve to the nearest hex centre.
- Context bar 96 px, bottom, thumb reach:
  - Nothing selected: [Recruit/Build] [Undo] [End Turn].
  - Unit selected: unit card (icon, HP pips, move left) and action buttons that are currently legal:
    Seize, Harvest, Raise Tower (5), Disembark is implicit via tapping a highlighted hex.
  - Build menu open: a row of six chips with costs (Runner 3, Warden 6, Skiff 3, Village 4, Shipyard 2,
    close); unaffordable or capped chips are greyed with the reason on tap. After choosing, legal hexes
    glow; tap one to place.
- Interaction: tap own ready unit -> reachable hexes tinted (blue = safe next round, amber = floods next
  round), attackable enemies ringed red. Tap a reachable hex -> ghost of the unit there plus attack rings from
  that hex; tap the ghost hex again (or an action/enemy) to commit. Tap an enemy ring -> combat preview card
  ("Warden 4 → hits Runner 2 for 2 — destroyed. No counter.") with Confirm. Two taps for every commit; one
  tap anywhere else cancels.
- End Turn: if any of your units would drown at the next tide step, a confirm sheet lists them ("Runner at
  the east bar will drown") with Go back / End turn anyway.

### 5.3 Match layout — desktop (>= 900 px wide)
Board fills the left; a 320 px right panel holds, top to bottom: round and tide name, vertical-bar gauge
(10 columns, hover to preview), shells and income breakdown, beacon pips, selected unit/building card,
build menu (always visible), action log (last 6 events), Undo, End Turn. Hover shows path and previews
without clicking; click commits in one step when the preview is already shown by hover. Keys: Space/Enter
End Turn, Z or Ctrl+Z Undo, Esc cancel, 1–5 build chips, Tab next ready unit, M mute, H how to play.

### 5.4 Always-on previews
- Hexes that flood at the next tide step: pulsing amber dashed outline and a small wave tick.
- Units standing on such hexes: red "!" badge. Units that cannot reach any next-round-safe hex this turn:
  badge blinks.
- Hexes that surface at the next step: faint pale outline.
- Tide banner at each tide step: "Tide rises to High — 9 hexes flood" then drownings play out one by one.
- AI turn: each AI action animates (220 ms move per hex, 300 ms attack) with a "Violet is thinking" pill
  while the worker runs. Tap to fast-forward.

---------------------------------------------------------------------------------------------------

## 6. Art direction (all Canvas2D, no assets)

Look: flat, paper-cut, generous outlines, one accent per side. Top-down pointy hexes with a 1 px gap.

Palette:
- Deep `#1F5F7A`; water overlay `#3FA7B5`; foam `#E8F6F3`; ink/outline `#17313B`; panel `#F7F3E8`.
- Flats `#D9C79A`; Shore `#EBDDB0`; Meadow `#9CC47A`; Hill `#6FA35C`; Crag `#8C8F96` with top facet `#B4B7BD`.
- Coral (player) `#E8563F`; Violet (AI) `#6C4FB3`; neutral `#F5F1E6`.
- Flood warning `#FFB020`; danger `#D7263D`; safe-move tint `#2E86DE` at 28% alpha.

Board rendering, back to front each frame:
1. Deep-sea background with two layers of slow sine "swell" stripes (alpha 6%).
2. Terrain hexes from a cached offscreen canvas (redrawn only on resize): fill by elevation, per-hex value
   jitter of ±3% lightness from a hash of the index, Meadow/Hill get 3 short grass ticks, Crag gets a
   lighter inner triangle facet, Flats get two ripple arcs, shell beds get three scallop arcs (outline only
   when empty).
3. **Water.** A continuous display level `Ld` eases from the old to the new tide level over 1400 ms at
   each tide step (ease-in-out), plus an idle lap of ±0.06 with a 5 s period. For each hex, depth =
   `Ld − elevation + 1`; if depth > 0 draw the water overlay with alpha `min(0.92, 0.35 + 0.3*depth)`;
   hexes with 0 < depth < 1 are the wet edge: draw them with alpha = depth and a foam stroke along edges
   shared with a dry neighbour, wobbling by a sine of time and hex index. This makes the shoreline visibly
   creep across Flats, Shore and Meadow tiles in sequence as the tide turns.
4. Territory: 2 px dotted border in the owner colour along the territory outline (only while the build menu
   is open or a tower is selected).
5. Buildings (drawn above water; a flooded Village is drawn half-submerged with a slashed-coin badge):
   - Capital: square keep with two crenels and a pennant in owner colour.
   - Village: two gabled houses (rect + triangle), owner-coloured roofs.
   - Stilt Tower: small hut on three legs with an owner flag; legs always visible above water.
   - Shipyard: three pier planks and an L-shaped crane.
   - Beacon: tripod brazier; unlit = grey bowl; lit = owner-coloured flame (two bezier teardrops, flicker
     by scale 0.9–1.1) and a soft radial glow.
6. Units: a disc token (radius 0.62 of hex radius) in owner colour with ink outline and a white glyph:
   Runner = forward chevron with a dot; Warden = shield (rounded pentagon); Skiff = crescent hull with a
   triangular sail, drawn bobbing ±1 px, passenger shown as a small glyph on the sail. HP pips under the
   token. Done units are 55% saturation. A beached Skiff is tilted 12 degrees.
7. Overlays: movement tints, path dots, attack rings, flood-warning outlines, selection ring, damage
   numbers that float up, drowning = token sinks with three bubble circles.
All sizes derive from hex radius; lines are at least 1.5 px at device pixel ratio.

## 7. Audio direction (WebAudio only, created after the first pointer/key event)

- Master gain -> destination; mute toggle (M key, button on title, menu and top bar), stored in
  localStorage `lowtide.mute`.
- Sea ambience: looping 4 s brown-noise buffer -> lowpass (cutoff 500 Hz at Ebb to 1100 Hz at Spring, glides
  over 2 s at tide steps) -> gain modulated by a 0.14 Hz LFO (swell) plus a second noise voice through a
  bandpass at 2.2 kHz gated by a 0.09 Hz LFO (hiss of foam). Level −24 dB. No music and no
  bird calls: calm sea only.
- UI sounds (all under 400 ms, sine/triangle + noise, envelopes via gain ramps):
  select 660 Hz sine blip 60 ms; move step = filtered noise tick per hex; attack = noise burst + 90 Hz thump;
  unit lost = 300→120 Hz downward sine; drown = 500→200 Hz gliss with three bubble pips; build/recruit =
  triangle 392→523 Hz two-note; harvest = three pips 880/1047/1319 Hz; seize beacon = 523+784 Hz bell with
  1.2 s decay; tide rising = noise swoosh with cutoff sweeping up + low bell 196 Hz, tide falling = the
  reverse + bell 262 Hz; Spring tide adds a second, lower bell; invalid action = 140 Hz 80 ms buzz; win =
  ascending triad arpeggio; loss = descending minor third.

---------------------------------------------------------------------------------------------------

## 8. Architecture

    low-tide/
      index.html              canvas, HUD containers, <script type="module" src="src/main.js">
      README.md  DESIGN.md
      src/
        rules/                PURE, no DOM, no Date, no Math.random; importable from Node
          config.js           every number in section 2 as one frozen CONFIG object
          rng.js              mulberry32(seed) -> () => float in [0,1); fnv1a(str) -> uint32
          hex.js              makeGrid(radius): index maps, neighbours, dist, mirror, line, ring
          tide.js             tideTable(seed), levelAt(state, round), isUnderwater(elev, level)
          mapgen.js           generateMap(seed) -> map; tutorialMap()
          state.js            createGame(opts), cloneState, hashState, serialize/deserialize
          query.js            reachable, attackTargets, previewAttack, territory, income,
                              legalActions, floodForecast, doomedUnits, beaconCount, holdings
          apply.js            applyAction(state, action) -> events[], endTurn(state) -> events[]
        ai/                   PURE as well (worker and Node both import it)
          eta.js              tide-time reachability tables
          eval.js             evaluate(state, player, profile)
          plans.js            generatePlans(state, K, beamWidth, profile)
          search.js           chooseTurn(state, profile, budget) -> {actions, depth, nodes, score}
          profiles.js         easy / medium / hard parameter sets
          worker.js           message wrapper around chooseTurn (module worker)
        ui/
          main.js             boot, screen router, game loop, window.__game
          controller.js       selection state machine, undo stack, turn flow, AI turn playback
          render.js           board drawing (section 6), animation queue
          hud.js              top bar, gauge, context bar, panels (DOM)
          screens.js          title, how-to, menu, end screen (DOM)
          tutorial.js         scripted beats and scripted enemy
          audio.js            section 7
          storage.js          localStorage wrapper (mute, difficulty, daily result)
      tests/                  plain `node tests/<file>.mjs`
        rules.test.mjs  mapgen.test.mjs  ai.test.mjs  selfplay.mjs  tutorial.test.mjs  browser.playtest.cjs
      vendor/                 empty unless needed (nothing is needed)

### 8.1 Hex conventions
Axial (q, r), pointy-top. Pixel centre: `x = s*sqrt(3)*(q + r/2)`, `y = s*1.5*r`. Hex index
`i = (r+R)*(2R+1) + (q+R)`; cells outside the hexagon are invalid. Neighbour order
`[+1,0] [+1,-1] [0,-1] [-1,0] [-1,+1] [0,+1]`. `mirror(i)` = index of (−q, −r). Distance = cube distance.

### 8.2 State shape (plain JSON, deterministic key order)

    state = {
      v: 1, seed, mode: 'daily'|'random'|'tutorial',
      map: { radius, elev: number[], caps: [i0, i1], beacons: number[5], beds: number[6] },
      tide: number[rounds],            // level per round, index 0 = round 1
      round: 1..24, turn: 0|1,         // 0 Coral, 1 Violet
      shells: [n, n],
      units: [{ id, type:'runner'|'warden'|'skiff', owner, pos, hp, moved, done, cargo: id|0, aboard: id|0 }],
      buildings: { [hexIndex]: { type:'capital'|'village'|'tower'|'shipyard'|'beacon', owner: 0|1|-1 } },
      bedsEmpty: number[],             // hex indices of harvested beds
      nextId, winner: -1|0|1|2,        // 2 = draw
      winReason: ''|'capital'|'beacons'|'holdings'|'draw',
      stats: { earned:[n,n], lostCombat:[n,n], drowned:[n,n], beaconHistory: [[a,b] per round] }
    }

### 8.3 Actions (atomic; the only way state changes)

    { t:'move',    unit, to }                 // includes boarding (to = own empty Skiff) and disembarking
    { t:'attack',  unit, target }
    { t:'seize',   unit }
    { t:'harvest', unit }
    { t:'tower',   unit }
    { t:'recruit', kind:'runner'|'warden'|'skiff', at }
    { t:'build',   kind:'village'|'shipyard', at }
    { t:'endTurn' }

### 8.4 Pure rules API

    createGame({ seed, mode, config? }) -> state
    legalActions(state) -> action[]                       // for the side to move; always includes endTurn
    isLegal(state, action) -> boolean
    applyAction(state, action) -> { state, events }       // returns a NEW state; throws on illegal action
    reachable(state, unitId) -> Map<hex, {cost, prev}>    // movement range with paths
    previewAttack(state, unitId, targetId, fromHex?) -> { damage, kills, counter, attackerDies, notes[] }
    floodForecast(state, roundsAhead=1) -> { flooding: hex[], surfacing: hex[], level }
    doomedUnits(state, player) -> [{ unitId, canEscapeThisTurn }]
    territory(state, player) -> Set<hex>
    income(state, player) -> { capital, villages, flooded, total }
    beaconCount(state) -> [n, n];  holdings(state, player) -> n
    hashState(state) -> string                            // for transposition and replay checks

Events (for animation and sound, never for logic): `moved, boarded, attacked{damage,counter}, died, seized,
harvested, built, recruited, tide{from,to}, drowned, beached, bedRefilled, militia, income, turnStart, gameOver`.

### 8.5 Controller
Undo stack = array of states at each player action since turn start; Undo pops and re-renders; cleared by
End Turn. The AI turn: post `{state, profile, budget}` to the worker; on reply, replay the returned action
list through `applyAction` with animation. If `Worker` construction fails (e.g. opened from file://), run
`chooseTurn` on the main thread with one third of the time budget and say so once in the console.

### 8.6 window.__game (test hooks)

    __game.state()                    -> deep copy of state plus { screen, selected, aiThinking }
    __game.screen()                   -> 'title'|'match'|'howto'|'menu'|'end'|'tutorial'
    __game.newGame({ seed, difficulty, mode })   // jumps straight into a match
    __game.legal()                    -> legalActions(state)
    __game.act(action)                -> events (throws if illegal or not the human's turn)
    __game.preview(action)            -> previewAttack / reach info without committing
    __game.forecast(n)                -> floodForecast
    __game.undo()                     -> boolean
    __game.endTurn({ force:true })    -> Promise resolved after the AI has replied and the next human turn starts
    __game.aiMove({ nodeBudget })     -> runs the AI for the side to move synchronously, deterministic
    __game.autoplay({ policy:'easy'|'medium'|'hard', maxRounds, nodeBudget }) -> Promise<final state>
    __game.setSpeed(0|1)              // 0 = no animations, no AI playback delay
    __game.tutorial.step()            -> performs the currently requested tutorial input
    __game.hexToPixel(hexIndex)       -> {x, y} in page coordinates (for real click tests)
    __game.errors                     -> array of caught errors (must stay empty)

---------------------------------------------------------------------------------------------------

## 9. Algorithms

### 9.1 Map generator (prototype-tested; implement exactly, then rely on the invariant tests)
Input seed. For attempt a = 0..199 use `rnd = mulberry32((seed + 7919*a) >>> 0)`:
1. `c1` = random hex of ring 5 (30 hexes); `c2 = mirror(c1)`; `O` = centre.
2. Flank site `s1` = random hex with `|dist(c1) − dist(c2)| <= 1`, `4 <= dist(O) <= 5`, `dist(c1) >= 5`;
   `s2 = mirror(s1)`. No candidate: next attempt.
3. Home beacon `h1` = random hex with `dist(c1) = 3`, `dist(O) >= 5`, `dist(s1) >= 4`, `dist(s2) >= 4`;
   `h2 = mirror(h1)`. No candidate: next attempt.
4. Elevation starts at 0. `raise(i, v)` sets elev[i] and elev[mirror(i)] to at least v. For every valid hex
   in index order draw four numbers x, y, z, w and apply all four rules:
   - home, d = dist(i, c1): 0 -> 5; 1 -> 4; 2 -> 3 if x < 0.70 else 2; 3 -> 2 if x < 0.25, 1 if x < 0.45, else 0.
   - home beacon, d = dist(i, h1): 0 -> 5; 1 -> 3 if y < 0.40, 2 if y < 0.80, else 1.
   - flank, d = dist(i, s1): 0 -> 5; 1 -> 3 if z < 0.50 else 2; 2 -> 1 if z < 0.30.
   - centre, d = dist(i, O): 0 -> 5; 1 -> 4 if w < 0.40 else 3; 2 -> 2 if w < 0.30, 1 if w < 0.55.
5. Sandbars: for each hex on the hex line c1→O, raise to 2 with probability 0.15 else to 1. Draw one number:
   below 0.5 the map is a "star", otherwise a "ring". Bar s1→O the same way on every map; on ring maps also
   bar c1→s1. (Mirroring supplies c2→O, s2→O, c2→s2.)
6. Force the seven feature hexes to 5.
7. Shell beds: candidates are Flats hexes closer to c1 than to c2 with `dist(c1) >= 3`. Up to 40 draws: pick
   a random candidate, accept if at least 2 hexes from every accepted bed, add it and its mirror. Need 6.
8. Accept only if all hold, else next attempt:
   - at Ebb there is a dry path c1–c2, c1–s1, c1–s2 and c1–h1;
   - at Mid there is no dry path c1–c2 and none c1–O (the islands really separate);
   - at least 8 hexes within 2 of c1 have elevation >= 3;
   - some hex within 2 of c1 has elevation >= 2 and a Deep neighbour (Shipyard site);
   - dry hexes at Ebb between 50 and 84;
   - (added in 13.7) a Warden starting on c1 can stand on O by round 3 (tide-time ETA, empty board).
Measured over 1000 seeds: 0 failures, mean 1.39 retries (max 18), mean dry hexes at Ebb/Low/Mid/High/Spring
= 80.3 / 67.3 / 45.4 / 22.8 / 7.0 of 127, capital-to-capital distance always 10, capital-to-flank 6–8.

### 9.2 AI — "turn-plan alpha-beta"
A turn is a sequence of many unit actions (measured: 64 legal single actions on average at turn start, max
about 330), so the search works on whole turns built by a beam.

**Orders.** Inside the AI a unit's turn is one composite order: `(destination or stay) + (none | attack X |
seize | harvest | tower | board)`, plus the global orders recruit/build. `plans.js` expands orders into the
atomic actions of 8.3.

**generatePlans(state, K, beamWidth, profile):**
1. Beam level 0 = [state]. At each level, for every beam entry enumerate every order for every not-yet-done
   unit and every global order; apply it; score the child with `evaluate` (static, cheap).
2. Deduplicate children by `hashState`; keep the best `beamWidth`; also keep each entry itself as a finished
   plan candidate ("stop here").
3. Stop when no child improves on its parent by more than 0.01 or after `units + 4` levels.
4. Apply `endTurn` to every finished candidate, deduplicate, return the best K by eval, best first.
   Always include, if legal and not already present: (a) the plan that moves a unit onto an empty enemy
   capital, (b) the plan that maximises damage to an enemy unit standing on our capital.

**chooseTurn(state, profile, budget):** iterative deepening on depth D = 1..profile.maxDepth, depth counted
in turns. Negamax with alpha-beta over the K plans at each node (K and beam per depth from the profile;
plan lists cached in a Map keyed by `hashState`, so every deepening iteration reuses them and tries the
previous best plan first). The tide step happens inside `endTurn`, so drownings and round-24 scoring are
searched exactly. Terminal states score ±100000 ∓ ply. Stop when `budget.ms` has elapsed (checked every 256
evals) or `budget.nodes` is used (deterministic mode for tests); return the best plan of the last completed
depth. Measured cost basis: about 140k clone+apply+eval per second in the unoptimised prototype on this
machine; one plan generation at beam 8 is about 5k evals. Budget arithmetic for Hard: depth 2 about 20k
evals, depth 3 about 65k, depth 4 about 200k, so 2.5 s reaches depth 3 reliably and 4 in quiet positions.

**evaluate(state, me, profile)** = mine − theirs of:
- Beacons: `9 + 3*max(0, 6 − roundsLeft)` each (the weight climbs over the last six rounds).
- Villages: `(2 + 0.6*min(roundsLeft, 8)) * uptime`, uptime 1.0 Hill, 0.8 Meadow, 0.55 Shore.
- Stilt Tower 2.5; Shipyard 2; shells 0.45 each.
- Units: `cost * (0.5 + 0.5*hp/maxHp) + 1`, then tide and position terms:
  - Drowns at the next tide step (hex underwater at T[round+1], no tower, not aboard): multiply by −0.2
    when the owner has no turn left before that step, by 0.6 when the owner still moves this round.
  - Two-step strand (Medium, Hard): from `eta.js`, if no hex safe at T[round+2] is reachable in the unit's
    next move through hexes dry at T[round+1], multiply by 0.3.
  - Objective pull: `max over objectives of weight * 0.22 * (8 − min(8, ETA))`, objectives = beacons not
    ours (weight 3), enemy Villages (1.5), enemy capital (1.2). Easy uses plain hex distance for ETA.
  - Standing on the enemy capital +12; own unit on own capital +0.3; enemy unit on our capital −12.
- Skiff extra (Medium, Hard): +1.5 if any of the next 4 rounds is Mid or higher; a passenger's ETA is taken
  as the Skiff's ETA + 1.
- Easy adds seeded noise uniform in [0, 0.05] per evaluation.

**eta.js — tide-time reachability (this is how the AI "understands" the tide).**
`eta(type, fromHex, round)` returns, for every hex, the earliest number of turns in which a unit of that
type could stand there, by breadth-first search over (hex, round) nodes: within a round the unit moves up to
its move through hexes passable at T[round]; it may end a round only on a hex that is safe at T[round+1]
(dry, tower, Crag; for Skiffs any hex — a beached Skiff simply waits until the hex floods again). Other units
are ignored. Horizon 6 rounds; unreachable = 9. Results are cached by (type, hex, round, towerSetVersion);
the tower set version increments whenever any Stilt Tower is built. A sandbar crossing therefore shows up
as "ETA 2 if I leave now, ETA 9 if I leave next round", which is exactly the signal that makes the AI use
ebb windows and stay off bars it cannot finish crossing.

**Hard-only rule for the last crossing:** when `roundsLeft <= 5`, beacon objectives whose ETA exceeds
`roundsLeft` get weight 0, and a unit standing on a beacon we own gains +2 (garrison for the end count).

### 9.3 Preview computations (UI)
All previews call the pure API on the live state: `reachable` for tints (each reachable hex also tagged
safe/unsafe using T[round+1]), `previewAttack` for the combat card, `floodForecast` for outlines, and gauge
scrubbing renders with a temporary display level and no state change.

---------------------------------------------------------------------------------------------------

## 10. Verification plan (measurable)

| # | Check | How | Target |
|---|-------|-----|--------|
| 1 | Rules unit tests | `node tests/rules.test.mjs` | Every rule sentence of section 2 has at least one assertion: flood rule per elevation/level, drowning, tower safety, beaching, zone of control (Warden stops, Runner slips), boarding/disembarking, cargo lost with Skiff, damage table (all attacker/defender/high-ground/cover combinations), counter, seize of each building, harvest/refill, village flood income, limits (7 units, 3 villages, 5 towers, 1 shipyard), territory, capital capture timing and militia, scoring and both tie-breaks, round 24 end, applyAction rejects illegal actions, state unchanged after failed action. |
| 2 | Generator | `node tests/mapgen.test.mjs` over seeds 1..1000 | 0 failures; exact point symmetry; all acceptance conditions of 9.1; mean retries < 3; same seed -> identical map (hash). |
| 3 | Determinism | replay test | Same seed + same action list -> identical `hashState`; AI with `nodeBudget` returns identical actions on repeat. |
| 4 | Self-play | `node tests/selfplay.mjs` | 100 games per pairing with node budgets: no exception, every game ends by round 24; Easy vs Easy first-player win share within 40–60%; Medium beats Easy >= 70%; Hard beats Medium >= 60%; Hard drowns <= 0.3 of its own units per game outside Spring rounds; capital wins between 2% and 25% of mirror games; draws <= 3%. |
| 5 | AI time | browser | Hard reply <= 2.8 s wall-clock, Medium <= 1.0 s, Easy <= 0.4 s; UI thread never blocked > 50 ms while the worker runs. |
| 6 | Tutorial | `node tests/tutorial.test.mjs` + browser | Script completes via `__game.tutorial.step()`; the scripted drowning happens and the tower saves the Warden; ends on the "ready" panel. |
| 7 | Browser playtest | `node tests/browser.playtest.cjs` (Playwright, served from repo root) | Title -> match via real clicks; one unit moved by real canvas clicks using `hexToPixel`; a full match via `autoplay` reaches the end screen; Restart works; zero console errors; zero failed or cross-origin requests; `__game.errors` empty. |
| 8 | Screenshots | saved to /tmp/shots/low-tide/, opened and inspected | 390x844 and 1280x800: title, match at Ebb, match at High, match at Spring, flood warnings visible, movement range, combat preview, build menu, gauge preview, how-to, end screen (win and loss), tutorial beat 3. Check: text not clipped, tap targets >= 40 px on phone, water level visibly different between Ebb and High shots. |
| 9 | Match length | autoplay log | Median human-equivalent actions per turn <= 8; estimated 10–15 minutes at 25 s per human turn. |

## 11. What the prototype measured (and what it did not)

Greedy one-turn AI versus itself, final numbers of section 2, 400 seeds:
- First player 51.0%, second player 47.8%, draws 1.2% -> no first-move compensation is used.
- Win reasons: beacons 76%, capital 10%, holdings tie-break 13%, draw 1%.
- Per player per match: 97 shells earned, 11.9 units recruited, 6.8 lost in combat, 1.2 drowned (of which
  about half at Spring), 3.8 beacon flips per match, 4.0–4.5 of 5 beacons lit at the end.
- Units per player by round: 4.0, 4.0, 4.7, 5.2, 5.6, 5.7, 6.3, 6.6, 6.8, then 5.5–6.4 to the end.
- Final beacon margin: 0 in 17%, 1 in 44%, 2 in 14%, 3 in 24%, more in 2%. The leader at round 16 won 68%;
  1.35 lead changes per match.
- Rejected variants: capital 3 / Village +2 cost 6 without a village limit gave 16 villages per player and
  13 shells per turn; with a limit of 3 it still left 88 unspent shells per player. Capital 2 with 6 starting
  shells and bed yield 2 gave the first player 63% through early capital rushes.

Not validated by simulation (the greedy bot never did these, so the numbers are reasoned, not measured):
Skiff and Shipyard costs and the value of ferrying; the militia value against a competent attacker; the
three difficulty profiles and their win-rate targets; the tutorial script; human match length.

## 12. Top risks and mitigations

1. **AI too slow or too weak with whole-turn search.** Mitigation: plan cache by state hash, node-budget
   mode to profile in Node first, depth 2 is the guaranteed floor for Hard; if depth 3 is not reached in
   2.5 s on the test machine, reduce Hard beam to 6/4/3 before touching the evaluation.
2. **AI ignores Skiffs.** The greedy prototype never built one. Mitigation: the ETA table for passengers and
   the Skiff eval bonus; self-play check "Hard builds a Shipyard in >= 30% of games"; if it fails, add a
   forced plan candidate "build Shipyard" when roundsLeft is between 6 and 14 and shells >= 9.
3. **Capital rushes dominate at low income.** Seen in a rejected variant. Mitigation: militia 1, the forced
   defensive plan candidate, check 4's 2–25% window; if exceeded raise militia to 2.
4. **Phone readability at hex radius 16 px.** Mitigation: nearest-centre tap resolution, two-tap commit,
   pinch zoom, large context bar; screenshot check 8.
5. **Players drown units by accident and feel cheated.** Mitigation: amber tints on unsafe destinations,
   "!" badges, End Turn confirm sheet, full undo.
6. **Undo, animation and worker replies getting out of sync.** Mitigation: state is immutable per action;
   renderer draws from the latest state plus an event queue; input is locked during the AI turn; `setSpeed(0)`.
7. **Module workers when the page is opened without a server.** Mitigation: main-thread fallback (8.5);
   README says to use a static server.
8. **Generator and prototype drift.** The prototype is throwaway; the invariant tests in check 2, not
   bit-equality with the prototype, are the acceptance criterion.

---------------------------------------------------------------------------------------------------

## 13. Implementation notes and changes (added by the build)

Everything in sections 1–12 was implemented as written except the points below. Numbers quoted here were
measured with the shipped code (`tests/selfplay.mjs`, time budgets as in the profiles, seeds 1000+).

### 13.1 Militia raised from 1 to 2 (risk 3 mitigation applied)
With militia 1 the Medium-vs-Medium mirror ended by capital capture in 30–35% of 40-game batches, above the
2–25% window of check 4. Section 12 prescribes "raise militia to 2"; with 2 the same batches gave 12.5% and the
final 30-game mirror gave 13%. Side effect: a Runner (2 HP) standing on an enemy capital always dies to the
militia before it can win, so only a Warden can take a capital. The how-to text says so.

### 13.2 Stilt Towers cannot be raised on shell beds
The design was silent on a tower on a bed (a tower hex never floods, so the bed would never refill, and the
tower-is-dry rule clashes with "harvest when dry"). Beds stay open water-and-sand features.

### 13.3 Small rule clarifications
- Recruiting next to the capital accepts a dry hex or a Stilt Tower hex (towers are land for land units).
- Passengers aboard a Skiff exert no zone of control and cannot be attacked (the Skiff can).
- `seed % 3` uses the unsigned 32-bit seed.
- A beached Skiff is derived from the tide (hex dry at the current level), not stored.

### 13.4 AI changes
- Evaluation additions (Medium and Hard): a capital-threat term, −7 for a side whose capital is empty while
  an enemy land unit can step onto it on its next move; +0.5 for a unit garrisoning its own beacon (Hard keeps
  the +2 late-game garrison of 9.2); the objective ETA gets a tie-break of 0.08 × hex distance so that partial
  moves toward an objective register as improvements in the beam.
- Shipyard value 2.8 (2 in the last 4 rounds); Hard values it 3.6 while 6–18 rounds remain. The Skiff bonus of
  +1.5 applies to a side's first Skiff only. Result: Hard builds a Shipyard in 30–58% of games (risk 2 check
  "at least 30%" met; the forced "build Shipyard" candidate was not needed).
- ETA tables are computed for all rounds at once by a backward DP (no explicit 6-round horizon; cap 9) and use
  the building set of the search root for the whole search; towers raised inside the search do not change the
  tables (their flood safety is still evaluated exactly). This keeps table rebuilds out of the search.
- Plan generation limits global orders: the 2 best recruit spots per unit type (dry next round first, then
  nearest the map centre; the capital hex only when it is the sole spot), the 3 highest Village spots and the
  2 highest Shipyard spots.
- Hard uses beams 10/6/5/4 and plans 7/5/4/3 (design: 8/5/4/4 and 6/4/3/3). Depth 4 was reached in about
  0.4 s on average with the original widths, so the spare budget went into width. In the browser worker Hard
  replies in 0.1–1.9 s at depth 4.

### 13.5 Measured results (check 4)
| Pairing | Games | Result | Target |
|---|---|---|---|
| Easy vs Easy | 100 | Coral (first player) wins 76% | 40–60% — **not met** |
| Medium vs Easy | 40 | Medium 87.5% | ≥ 70% — met |
| Hard vs Medium | 30 | Hard 76.7% | ≥ 60% — met |
| Hard vs Easy | 20 | Hard 100% | — |
| Medium vs Medium | 30 | Coral 50%, capital wins 13%, draws 0% | capital 2–25%, draws ≤ 3% — met |
| Hard drownings outside Spring | 30 | 0.23 per game (vs Medium) | ≤ 0.3 — met |

The Easy mirror bias comes from the first-mover reaching the centre beacon at the first ebb (round 3) and
Easy's noisy plan choice (it picks among plans within 1.5 points of the best) rarely dislodging a garrison
on a Crag. Easy with a deterministic choice measured 52% over 60 games, and the Medium mirror is even, so
the bias is a property of weak play, not of the map or turn order alone. Coral is always the human, so the
bias favours the player on the easiest level; it was left in place rather than adding a rules compensation
that would tilt the Medium and Hard games.

Other measurements: median AI actions per turn 4 (check 9: ≤ 8); mean match length 22–23.5 rounds;
0 exceptions in all self-play games.

### 13.6 UI deviations
- `src/main.js` lives at `src/ui/main.js`; the tutorial script data is in `src/rules/tutorial.js` (pure, used
  by the Node test) and the driver in `src/ui/tutorial.js`.
- Desktop: hover previews moves (one click commits); an attack preview opens on click and is confirmed with
  the Attack button or Space/Enter.
- The tutorial's 8 beats are presented as 18 single-input steps; no scripted move had to be shifted.
- `window.__game` also has `load(state)`, `view()`, `tap(hex)`, `select(id)`, `previewGauge(round)`,
  `doomed(p)`, `lastAI()` and `setAIBudget(budget)` for tests.

### 13.7 Verification and tuning pass (tests/BALANCE.md)
A self-play harness (`tests/ladder.mjs`, `tests/fairness.mjs`, `tests/balance.mjs`, `tests/property.test.mjs`)
re-measured everything with node budgets over 200–2400 games per question. Findings and changes:
- The first-player bias was not confined to Easy. Over 300 maps the Medium mirror also gave Coral 62.3% (the
  30-game figure in 13.5 was noise), and Easy gave 63.5%. On maps where a Warden needs 4+ rounds to reach the
  centre, Coral won 82%. The generator now rejects those maps (9.1 gains the condition "a Warden on c1 can stand
  on O by round 3", using tide-time ETA on an empty board), and **Violet starts with 5 extra shells**. After the
  change: Easy mirror 52.7%, Medium mirror 57.0% (300 maps) / 58.2% (500), mixed strategy bots 43.2%.
- An all-Warden rush beat the Medium AI in 90% of games and scored 78.7% in a six-bot round robin. **Warden cost
  5 → 6** removed the dominance: the rush now scores 48% and loses to Medium 65–35 and to Hard 82–18.
- **Skiff 4 → 3, Shipyard 5 → 4.** Boats were the weakest plan; Skiff and Shipyard use roughly doubled.
- A Runner HP of 3 was tried and rejected: it gave fewer decisive games and blurred the Runner/Warden roles.
- Bug fix: no Village or Shipyard may be built under a (beached) Skiff.
- The AI ladder needed no change: Hard beats Medium 79.5%, Medium beats Easy 82.5%, Hard beats Easy 93%, and
  all three beat a random player in 200 of 200 games.


## 14. Review pass 2 (four-lens review: playtest, visual, design, code)

### 14.1 Turn flow
- Every asynchronous flow (own move animation, End Turn, the AI turn) captures a **match epoch** and stops after
  every await if it changed. `newMatch()` and Quit bump the epoch and reset the AI worker (pending replies are
  dropped; a running search is stopped by replacing the worker). Restarting or quitting while Violet thinks or
  moves no longer leaks the old turn into the new match.
- Input during an own move animation is no longer dropped: the animation finishes at once and the input (tap,
  unit button, Undo, End Turn) is applied right after. Space/Enter or a tap skips Violet's playback; skip taps
  never count towards a double-tap zoom. Menu: "Animations: fast" halves every animation (remembered).
- An illegal AI action is recorded in `__game.errors` and, with `__game.strict`, throws (test builds).

### 14.2 Saving
The match in progress is saved to `localStorage` after every action and every turn (and on `pagehide`). A reload
with the same seed resumes it; the title offers Continue. A save made during Violet's turn resumes with Violet's
turn. The URL difficulty no longer overwrites the remembered default. `daily=1` counts only for today's daily
seed, and the daily result is filed under the date the match started.

### 14.3 UI
- Phone context bar: the bottom row is always [Cancel or Recruit/Build] [Undo n] [End Turn]; the unit card and
  its actions sit above it. Raise Tower is a secondary (outlined) button; a placed ghost offers **Move here**. A
  unit with nothing left to do is deselected after its move. End Turn pulses when nothing else is legal.
- The End Turn warning lists doomed units by place ("Runner on the Flats, north-east"), separates "can still
  move" (tap the row to select it) from "stranded", rings them on the board, and warns when the capital is empty
  and an enemy Warden (HP above the militia) can walk into it next turn (`capitalThreats` in `apply.js`).
- Flooding hexes: amber wash, diagonal hatch and a 3 px pulsing outline; surfacing hexes: a faint dotted line.
- Movement range: the terrain keeps its colour, everything out of reach is darkened, destinations get a white
  ring and dot, and every destination shows how many tide steps it stays dry (`floodsIn`). During a gauge preview
  every land unit that would be under water then gets the red badge.
- A unit on a capital, beacon, Village or Shipyard is drawn small in the lower right so the building stays
  visible; lit beacons and capitals have an owner-coloured hex border. Finished units keep an owner-coloured rim.
- Touch: tapping terrain or an enemy shows the hex-info chip (height, when it floods, building, unit). A phone
  ticker summarises Violet's last turn. Heights legend in the desktop panel and the How-to panel.
- Top bar shows the **next** payment (at the next round's tide) with a small flooded-Village badge; the tide line
  ends in "· final". Gauge: vertical names on desktop and landscape, white "Spr" on the Spring crest, no clipped
  round numbers, a flag on the last round, 84 px tall on tall phones.
- Landscape phones (height ≤ 520 px) use the side-panel layout; overlays scroll instead of clipping.
- Tutorial: closing the warning sheet any way counts as Go back (and End Turn reopens it); taps out of reach do
  not deselect the beat's unit; the expected control pulses amber; the board is fitted below the caption.
- Inline SVG replaces the emoji speaker and sailboat. AI search stats only with `?debug`.
- End screen: stepped beacon chart with round ticks and tide shading, View board, Resign in the menu.
- Renderer: terrain cached in an offscreen canvas; about 20 fps when nothing moves; the loop and the sea
  ambience stop while the tab is hidden.

### 14.4 Rules
- Land units may walk past their own Skiffs on dry ground (2.4 "pass through your own units" now holds).
- A passenger may not land straight on the enemy capital; it lands beside it first.
- **Skiff HP 3 → 4, Shipyard 4 → 2**, and a land unit gets the +1 high ground against a Skiff only from a Meadow
  or higher (`CONFIG.skiffHighGround = 3`). Measured effect in tests/BALANCE.md section 7.
- New CONFIG knobs used only by experiments (all off): `heal`, `catchUpIncome`, `readyOnCapital`,
  `recruitAtTower`.

### 14.5 AI
- **Objective pull is shared out** (eval.js): each objective gives its full pull to one unit only; other units
  get 35% of their best pull. Before, every unit near an unlit beacon "owned" its pull, so lighting the beacon
  lost more evaluation than the beacon was worth: Hard parked a Warden on its own unlit home beacon for 18 rounds
  on seed 5092 and lost to random play. This single change moved the Medium mirror from 65% to about 45% for the
  first player and made boats matter (section 7 of BALANCE.md).
- Shells count 0.45 each up to 10 and 0.1 beyond; with ≤ 10 rounds left a side short of a beacon majority pulls
  harder to beacons (3 → 5); Hard gets a forced "nearest unowned beacon" plan in that situation.
- Medium and Hard look ahead to the next Spring tide (within 6 rounds): a land unit that cannot reach a Crag or
  tower in time is valued like a stranded unit.

---------------------------------------------------------------------------------------------------

## 15. Review pass 3 (acceptance test and completeness critique)

### 15.1 Saving and storage
- Everything read back from `localStorage` is validated (`src/rules/validate.js`, `src/ui/storage.js`): a save
  must be `v: 1`, name a difficulty that is an own key of the profiles, and carry a state whose map and tide
  table equal the ones generated from its seed, with sane units, buildings, round, shells and stats. Anything
  else is deleted and reads as "no save". The remembered difficulty and the daily records are checked the same
  way; `?diff=__proto__` and similar names are ignored.
- On boot, a save of the URL's seed is resumed whatever the `daily` flag says (the save carries its mode and the
  date its daily started), so a daily survives the UTC date changing. An unfinished save is never replaced
  silently: the title's Daily/Random buttons, a URL for another seed and the tutorial's "Play daily map" ask
  "Continue that match / Start the new match".
- The end screen is shown only if the finished match is still the one on screen (epoch check); Resume from the
  menu after "View board" restores the result bar.

### 15.2 Onboarding and tutorial part 2 "High Water"
- First run: the title's first button is the tutorial; Daily or Random asks once whether to play it first.
  The first real match shows three dismissible tips in the caption card (goal; reading the rings; End Turn and
  the gauge) until the first End Turn.
- Inside your capital's territory Raise Tower is a small secondary button and the move hint stays visible.
- Part 2, radius-4 map `TUT2_ROWS` in `mapgen.js`, tide `2,3,3,2,1,0,0,1`, Coral 5 shells, Violet does nothing:
  1. R1 Mid: the Coral Runner on a Crag attacks a Violet Runner on a Hill: the combat card shows 2 damage with
     the high-ground +1, no counter. 2. Build a Shipyard (2) on the Meadow beside deep water. 3. Recruit a Skiff
  (3). 4. Board it with the Warden ("Board Skiff"). 5. End Turn into High tide. 6. R2: sail beside Violet's
  island. 7. Land the Warden on the only hill next to the capital. 8. End Turn. 9. R3: walk onto the capital.
  10. End Turn: the militia hits the Warden for 2, it survives, and Coral wins by capital at the start of
  round 4. A closing caption names the other win condition. `tests/tutorial.test.mjs` runs both parts.

### 15.3 Rules and AI
- Spring rounds vary by seed over rounds 15, 16, 23 and 24 (2.2).
- Easy now avoids stranding (`strand: true`), may build Shipyards and Skiffs, and uses a shared-pull factor of
  0.15 (Medium/Hard 0.35); it keeps depth 1, distance-only ETAs, seeded noise and no last-crossing logic.
- Every level applies a hard post-filter (`noStranding` in `search.js`): if the chosen plan leaves a land unit on
  a hex the next tide floods, and that unit was safe or could still escape, every root plan is repaired (the
  stranded unit's actions are dropped and it walks or boards to its best safe stop) and the best plan that
  strands fewest units is played, unless every alternative loses outright. `tests/property.test.mjs` asserts
  zero such strandings.

### 15.4 Phone UI
- Auto-zoom: on phones with hexes under 22 px, selecting a unit zooms (up to 1.6x, 200 ms) so its whole reach
  and adjacent enemies fit; letting it go zooms back out. A manual pinch, wheel or double-tap turns it off until
  the view is back at 1x; the menu has a toggle.
- Double-tap zoom needs both taps after 600 ms of idle board, so taps that skipped Violet's turn never zoom.
- Landscape phones show Violet's turn summary in the side panel; the portrait ticker passes taps through.
- Narrow phones use "Spr" in the top bar; below 360 px the beacon pips shrink and lose the score text.
- Boarding destinations get a dashed ring and arrow and the button reads "Board Skiff"; a passenger's button
  reads "Land here"; a Skiff's card names its passenger; a finished unit still shows its card when tapped.
- The combat card reads "Your Runner (2 HP) hits Violet Runner (2 HP) for 2 — destroyed. No counter."

