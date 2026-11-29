// Ghost pacts offered by lost wanderers (legacy). Chosen by how they fell. Text built from constants.
import { C } from './constants.js';
export const GHOSTS = [
  { id: 'almostDawn', fate: 'threshold', name: 'Almost-Dawn', capMod: 0,
    boon: 'The Long Dark starts with 4 less Dread.', demand: 'Rest gives 2 less (the floor still applies).',
    fateLine: 'the dark took them at the very edge of morning' },
  { id: 'quietFeet', fate: 'slip', name: 'Quiet Feet', capMod: 0,
    boon: 'Slip +10%.', demand: 'A failed Slip costs 1 oil.',
    fateLine: 'they tried to slip past, and were caught' },
  { id: 'secondThoughts', fate: 'tale', name: 'Second Thoughts', capMod: -3,
    boon: 'Tale risks are 15% more likely to succeed.', demand: 'Capacity -3.',
    fateLine: 'they took one chance too many' },
  { id: 'darkWise', fate: 'dimStandoff', name: 'Dark-Wise', capMod: 0,
    boon: `Dim steps are free from ${C.gutterDarkWise} oil down instead of ${C.gutter}.`, demand: 'Bright burns 1 more oil.',
    fateLine: 'they met a shade with their light turned low' },
  { id: 'lastBlaze', fate: 'brightStandoff', name: 'Last Blaze', capMod: 0,
    boon: 'Once per run, a free Flare that deals double.', demand: 'Wells give 2 less (the floor still applies).',
    fateLine: 'they burned bright to the last' },
  { id: 'grudge', fate: 'other', name: 'Grudge', capMod: 0,
    boon: 'Flare +1 against the shade that took them.', demand: 'You cannot Slip from that shade.',
    fateLine: 'a shade wore them down' },
];
export const GHOST = Object.fromEntries(GHOSTS.map((g) => [g.id, g]));
export function ghostForFate(fate) {
  return GHOSTS.find((g) => g.fate === fate) || GHOST.grudge;
}
// Fate priority from the killing event (DESIGN 6).
export function fateOf(ev) {
  if (ev.boss) return 'threshold';
  if (ev.failedSlip) return 'slip';
  if (ev.cause === 'tale') return 'tale';
  if (ev.cause === 'standoff' && ev.brightness === 0) return 'dimStandoff';
  if (ev.cause === 'standoff' && ev.brightness === 2) return 'brightStandoff';
  return 'other';
}
