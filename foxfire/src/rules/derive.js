// Modifier resolution (DESIGN 11.3). The ONLY place derived numbers are computed.
import { C } from './constants.js';
import { SPIRIT } from './spirits.js';
import { GHOST } from './ghosts.js';
import { SHADES, shadeStats } from './shades.js';
import { BOON } from './boons.js';

export const has = (S, id) => S.pacts.includes(id);
export const ghostIs = (S, id) => !!S.ghostPact && S.ghostPact.id === id;
export const owns = (S, id) => S.boons.includes(id);

// The night's difficulty tier (0 = the first night; higher tiers unlock after reaching dawn).
export function tierOf(S) { return C.tiers[Math.max(0, Math.min(C.tiers.length - 1, (S && S.tier) | 0))]; }
export function gutterAt(S) { return ghostIs(S, 'darkWise') ? C.gutterDarkWise : C.gutter; }
export function guttering(S, oil = S.oil) { return oil <= gutterAt(S); }

// Dim burns C.burn[0] oil per C.dimEvery Dim steps: after a paid Dim step the next one is free.
export function burn(S, b) {
  if (b === 0) return guttering(S) || S.dimPaid ? 0 : C.burn[0];
  let n = C.burn[b];
  if (b === 2) n += (has(S, 'owl') ? 1 : 0) + (has(S, 'bat') ? C.batBright : 0) + (ghostIs(S, 'darkWise') ? 1 : 0) - (owns(S, 'glass') ? 1 : 0);
  return Math.max(0, n);
}
export function canStepAt(S, b) { const n = burn(S, b); return n === 0 || n < S.oil; }

export function sight(S, b) { return C.sight[b] + (has(S, 'owl') && b >= 1 ? 1 : 0); }

export function computeCap(S) {
  let cap = S.capBase;
  for (const p of S.pacts) cap += SPIRIT[p].capMod;
  if (S.ghostPact) cap += GHOST[S.ghostPact.id].capMod;
  return Math.max(C.minCap, cap);
}

// --- standoff numbers; read S.standoff (brightness on arrival, shade, flags) ---
// Wolf hunts while oil is at most C.wolfAt of capacity.
export const wolfLine = (S) => Math.floor(C.wolfAt * S.cap);
export const wolfLow = (S, oil = S.oil) => has(S, 'wolf') && oil <= wolfLine(S);
const grudgeOn = (S) => ghostIs(S, 'grudge') && S.standoff && S.ghostPact.shadeId === S.standoff.shadeId;

export function flareCost(S) {
  if (S.standoff && S.standoff.firstFlareFree) return 0;
  return has(S, 'toad') ? C.flareCostToad : C.flareCost;
}
export function flareDmg(S, intent, oil = S.oil) {
  const st = S.standoff; const b = st.brightness;
  let d = C.light[b] + (owns(S, 'wick') ? 1 : 0) + (has(S, 'moth') ? C.mothDmg[b] : 0) - (has(S, 'bat') ? C.batFlare : 0)
    + (has(S, 'boar') && st.firstFlareFree ? C.boarFirstDmg : 0) + (has(S, 'bat') && b === 0 ? C.batDimFlare : 0)
    + (wolfLow(S, oil) ? C.wolfFlare : 0) + (grudgeOn(S) ? 1 : 0) - (SHADES[st.shadeId].trait === 'stone' ? 1 : 0);
  if (has(S, 'heron')) d += intent === 'W' ? C.waverFlareHeron : -C.heronOther;
  else if (intent === 'W') d += C.waverFlare;
  return Math.max(1, d);
}
export function canShield(S) { return true; }
export function shieldCost(S) {
  const base = C.shieldGrasp && S.standoff ? Math.max(C.shieldCost, Math.min(C.shieldMax, S.standoff.grasp)) : C.shieldCost;
  return Math.max(0, base - (has(S, 'stag') ? C.stagShield : 0) + (has(S, 'boar') ? C.boarShield : 0) + (has(S, 'spider') ? C.spiderShield : 0));
}
export function slipChance(S, intent, fails = S.standoff.fails, oil = S.oil) {
  const st = S.standoff; const b = st.brightness; const sh = SHADES[st.shadeId];
  if (has(S, 'moth')) return 0;
  if (grudgeOn(S)) return 0;
  if (sh.trait === 'threshold' && C.longDark.unslippable && !has(S, 'hare')) return 0;
  const c = C.slipBase[b] + (sh.trait === 'threshold' && C.longDark.unslippable ? C.hareDarkSlip : 0) + (owns(S, 'boots') ? 15 : 0) + (has(S, 'hare') ? 10 : 0) + (ghostIs(S, 'quietFeet') ? 10 : 0)
    - (has(S, 'toad') ? 15 : 0) - (has(S, 'heron') ? C.heronSlip : 0) - (has(S, 'boar') ? C.boarSlip : 0) + (wolfLow(S, oil) ? 20 : 0) + (sh.slipMod || 0) + (sh.trait === 'keen' && b !== 0 ? C.keenSlip : 0) + (intent === 'W' ? C.waverSlip : 0) + C.slipRetry * fails;
  return Math.max(C.slipMin, Math.min(C.slipMax, c));
}
export function drainOf(st, intent) { return intent === 'R' ? st.grasp : intent === 'L' ? 2 * st.grasp : 0; }
export function banishReward(S) {
  const st = S.standoff;
  if (st.boss) return 0;
  return Math.max(0, shadeStats(st.shadeId, st.great, S.tier).reward + (owns(S, 'charm') ? 2 : 0) + (has(S, 'boar') ? C.boarReward : 0) - (has(S, 'otter') ? C.otterReward : 0));
}
export function currentIntent(st) { return st.forcedIntent || st.cycle[st.i % st.cycle.length]; }
export function nextIntent(st) { return st.cycle[(st.i + 1) % st.cycle.length]; }
// How many intents the player can see: 0 hidden, 1 current, 2 current+next.
export function intentSight(S) {
  if (has(S, 'owl')) return 2;
  return [0, 1, 2][S.standoff.brightness];
}

// --- refills ---
export function wellGain(S) {
  return C.well + (has(S, 'toad') ? C.toadWell : 0) - (has(S, 'otter') ? C.otterWell : 0) - (has(S, 'wolf') ? C.wolfWell : 0) + (owns(S, 'flask') ? 3 : 0) - (ghostIs(S, 'lastBlaze') ? 2 : 0);
}
export function wellFloor(S) { return tierOf(S).wellFloor; }
export function wellResult(S) { return Math.min(S.cap, Math.max(S.oil + wellGain(S), wellFloor(S))); }
export function restGain(S) {
  return C.rest + (has(S, 'toad') ? C.toadRest : 0) - (has(S, 'hare') ? C.hareRest : 0) + (owns(S, 'flask') ? 3 : 0) - (ghostIs(S, 'almostDawn') ? 2 : 0);
}
// The last lamp: Rest at the 4th waystone never leaves you below the tier's lampFloor (16 on a first night).
export function lastLamp(S) { return S.region === C.lastLampRegion; }
export function restFloor(S) { return lastLamp(S) ? tierOf(S).lampFloor : tierOf(S).restFloor; }
export function restResult(S) { return Math.min(S.cap, Math.max(S.oil + restGain(S), restFloor(S))); }
export function foxfireGain(S) { return C.foxfireOil + (has(S, 'fox') ? C.foxfireFox : 0); }
export function boonCost(S, id) {
  return Math.max(1, BOON[id].cost - (has(S, 'otter') ? 2 : 0) + (has(S, 'crow') ? C.crowShrine : 0));
}
export function taleRiskChance(S, p) { return p + (ghostIs(S, 'secondThoughts') ? 15 : 0); }
// The Long Dark's Dread: less for every pact held and for every few discoveries made.
export function longDarkParts(S) {
  const L = C.longDark;
  const pacts = S.pacts.length + (S.ghostPact ? 1 : 0);
  const disc = Math.floor((S.discoveries ? S.discoveries.length : 0) / L.discoveryStep) * L.discoveryDread;
  const ghost = ghostIs(S, 'almostDawn') ? 4 : 0;
  const base = L.dread + tierOf(S).dread;
  return { base, pacts, pactCut: L.perPact * pacts, discCut: disc, ghostCut: ghost, dread: Math.max(L.minDread, base - L.perPact * pacts - disc - ghost) };
}
export function longDarkDread(S) { return longDarkParts(S).dread; }
export function longDarkGrasp(S) { return C.longDark.grasp + (tierOf(S).grasp || 0); }
export function longDarkStats(S) { return { dread: longDarkDread(S), grasp: longDarkGrasp(S), turns: C.longDark.turns, perPact: C.longDark.perPact }; }
