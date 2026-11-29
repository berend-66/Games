// The 13 spirits and their pacts. Numbers live in constants.js and derive.js (the only place modifiers
// are computed); the card text below is built from the same constants so it cannot go stale.
// capMod is listed here because capacity is recomputed from it when pacts change.
import { C } from './constants.js';

const pct = (x) => Math.round(x * 100) + '%';
export const SPIRITS = [
  { id: 'fox', plain: 'Finds hidden paths and extra foxfire. Wants you to walk in the dark sometimes.', name: 'Fox', epithet: 'Ember-Tail', hue: '#ff9a4a', light: 'Dim', capMod: 0,
    voice: "Put that out and I'll show you something.",
    boon: `See every foxfire on entering a region; foxfire gives +${C.foxfireFox} more. Feint once per region.`,
    demand: 'Walk 2 Dim steps each region, or lose 3 oil per missing step at the waystone.' },
  { id: 'owl', plain: 'See further ahead and read every shade. Bright light costs more.', name: 'Owl', epithet: 'Grey Sister', hue: '#cfd6ff', light: 'Steady', capMod: 0,
    voice: 'You look at everything and see so little.',
    boon: 'Sight +1 at Steady and Bright. Always see two intents. Screech once per region.',
    demand: 'Bright burns 1 more oil.' },
  { id: 'moth', plain: 'Your light hits harder. You can never run away.', name: 'Moth', epithet: 'Pale Dancer', hue: '#f2efe2', light: 'Bright', capMod: 0,
    voice: "Brighter. Brighter. Don't you dare run.",
    boon: `Flare +${C.mothDmg[1]} at Steady and Bright${C.mothDmg[0] ? `, +${C.mothDmg[0]} at Dim` : ''}.`,
    demand: 'You cannot Slip.' },
  { id: 'toad', plain: 'A bigger lantern that refills more. Fighting costs more.', name: 'Toad', epithet: 'Old Brine', hue: '#9be08a', light: 'Steady', capMod: 6,
    voice: 'Sit. Fill up. Where is everyone always going?',
    boon: `Capacity +6. Wells give ${C.toadWell} more, Rest gives ${C.toadRest} more.`,
    demand: `Flare costs ${C.flareCostToad} oil. Slip -15%.` },
  { id: 'stag', plain: 'Blocking is cheap. You must face a shade in every region.', name: 'Stag', epithet: 'Antler-King', hue: '#ffe08a', light: 'any', capMod: 0,
    voice: 'My wood has rot in it. Walk through it, not around.',
    boon: `Shield costs ${C.stagShield} less.`,
    demand: `Enter a shade node every region, or lose ${C.stagPenalty} oil at the waystone.` },
  { id: 'heron', plain: 'Patience pays: strike when a shade falters. Running is harder.', name: 'Heron', epithet: 'Still-Water', hue: '#8ad6ff', light: 'Steady', capMod: 0,
    voice: 'Wait. ... Wait. ... Now.',
    boon: `A Flare on a Wavering shade deals +${C.waverFlareHeron} instead of +${C.waverFlare}.`,
    demand: `Slip -${C.heronSlip}%.` },
  { id: 'bat', plain: 'Strong in the dark: see shades coming at Dim. Nothing in bright light.', name: 'Bat', epithet: 'Dusk-Wing', hue: '#b79aff', light: 'Dim', capMod: 0,
    voice: "I'll tell you where they are. Keep that thing low.",
    boon: `At Dim, next-row shades are revealed, ambushes drain only ${C.batAmbush} x Grasp, Flares deal +${C.batDimFlare}.`,
    demand: 'Its gifts work only in the dark: nothing at Steady or Bright.' },
  { id: 'hare', plain: 'Better at running away, and running pays. Resting gives a little less.', name: 'Hare', epithet: 'Moon-Runner', hue: '#ffffff', light: 'Dim', capMod: 0,
    voice: "Don't fight it. Leave it wondering.",
    boon: `Slip +10%; a Slip gives +2 oil. Only you can Slip the Long Dark (${C.hareDarkSlip}% more).`,
    demand: `Rest gives ${C.hareRest} less (the floor still applies).` },
  { id: 'boar', plain: 'Fights pay more and start with a free strike. Running is harder.', name: 'Boar', epithet: 'Root-Tusk', hue: '#ff7a5a', light: 'Bright', capMod: 0,
    voice: 'Hiding behind your hand? Charge.',
    boon: `Banish rewards +${C.boarReward}. Your first Flare in every standoff is free.`,
    demand: `Slip -${C.boarSlip}%.` },
  { id: 'spider', plain: 'Every step stores a thread to throw at a shade. A smaller lantern.', name: 'Spider', epithet: 'Loom-Mother', hue: '#e6c6ff', light: 'any', capMod: -2,
    voice: 'Every step is a thread. I keep them all.',
    boon: `Gain a Thread per node entered (max ${C.threadMax}). Unravel: Dread -1 per Thread.`,
    demand: 'Capacity -2.' },
  { id: 'otter', plain: 'Tales and shrines are cheaper. Fights pay less.', name: 'Otter', epithet: 'River-Laugh', hue: '#7ae0d0', light: 'Steady', capMod: 0,
    voice: "Everything's a trade if you're cheerful about it.",
    boon: 'Tale costs 1 less, tale gains +1. Shrine boons cost 2 less.',
    demand: `Banish rewards ${C.otterReward} less.` },
  { id: 'wolf', plain: 'Strongest when your oil runs low. Wells give less.', name: 'Wolf', epithet: 'Lean Winter', hue: '#9fb4c8', light: 'edge', capMod: 0,
    voice: 'A full belly makes a slow hunter.',
    boon: `While oil is at most ${pct(C.wolfAt)} of capacity: Flare +${C.wolfFlare} and Slip +20%.`,
    demand: `Wells give ${C.wolfWell} less.` },
  { id: 'crow', plain: 'Every discovery gives oil. Shrines cost more.', name: 'Crow', epithet: 'Bright-Eye', hue: '#6f8cff', light: 'any', capMod: 0,
    voice: 'Shiny. Mine. Well, ours.',
    boon: `Every discovery gives +${C.crowOil} oil.`,
    demand: `Shrine boons cost ${C.crowShrine} more.` },
];
export const SPIRIT = Object.fromEntries(SPIRITS.map((s) => [s.id, s]));
export const SPIRIT_IDS = SPIRITS.map((s) => s.id);
export const FIRST_RUN_TRIO = ['owl', 'toad', 'hare'];
// Shown on the first night as 'good for a first night'.
export const FIRST_NIGHT_PICKS = FIRST_RUN_TRIO;
