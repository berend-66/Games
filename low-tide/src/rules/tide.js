import { CONFIG } from './config.js';

// Fixed public tide table. The Spring tide replaces one or two High rounds of the last two cycles; seed % 6
// picks which: 0 -> 16, 1 -> 24, 2 -> 16 and 24, 3 -> 15, 4 -> 23, 5 -> 15 and 23. The gauge shows it 10 rounds ahead.
const SPRING_SETS = [[16], [24], [16, 24], [15], [23], [15, 23]];
export function springRounds(seed) {
  return SPRING_SETS[(seed >>> 0) % SPRING_SETS.length].slice();
}

export function tideTable(seed, rounds = CONFIG.rounds) {
  const t = [];
  for (let i = 0; i < rounds; i++) t.push(CONFIG.baseCycle[i % CONFIG.baseCycle.length]);
  for (const s of springRounds(seed)) if (s <= rounds) t[s - 1] = CONFIG.springLevel;
  return t;
}

export const isUnderwater = (elev, level) => elev <= level;

// Level at a 1-based round; null past the end of the table.
export function levelAt(state, round) {
  if (round < 1 || round > state.tide.length) return null;
  return state.tide[round - 1];
}

export const tideName = (level) => CONFIG.tideNames[level];
