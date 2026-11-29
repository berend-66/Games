// Daily tower ids and seeds. The shell supplies the UTC date string; rules never read the clock.

import { hash32 } from './rng.js';

export function utcDateString(date) {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function dailySeed(dateString) { return hash32('one-more-block:' + dateString); }
export function dailyId(dateString) { return 'daily-' + dateString; }
export function seedId(seed) { return 'seed-' + (seed >>> 0).toString(36); }
// Any text typed into ENTER SEED: a plain non-negative integer is used as is, anything else is hashed.
export function seedFromText(text) {
  const t = String(text).trim();
  if (/^\d{1,10}$/.test(t) && Number(t) <= 0xffffffff) return Number(t) >>> 0;
  return hash32(t);
}
// The first climb: one fixed short tower (sections 1 and 2 only, 12 jumps) that a new player can
// summit in a few minutes and so reach the ONE MORE BLOCK build panel in the first session.
export const FIRST_CLIMB = Object.freeze({ mode: 'first', seed: hash32('one-more-block:first-climb'), id: 'first-climb', sections: [6, 6] });
