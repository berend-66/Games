// Melody and harmony data (DESIGN.md 3.4, 3.5). D minor pentatonic, so any order of notes is consonant.

import { hash32 } from './rng.js';

export const ROOT_HZ = 293.66;                 // D4
export const SCALE = [0, 3, 5, 7, 10];         // minor pentatonic semitones

export function degreeFreq(k) {
  const oct = Math.floor(k / 5), idx = ((k % 5) + 5) % 5;
  return ROOT_HZ * Math.pow(2, SCALE[idx] / 12) * Math.pow(2, oct);
}

// Notes for every route block, walked with the "melody" sub-stream. The walk reflects off the top
// and bottom of its section's range instead of sticking there, and never repeats a note, so it
// always moves; section 1 is a rising phrase, so the first minute climbs with the player (review
// fix: the old clamp often replayed the root, six of the first seven notes on one daily tower).
export const STEPS = [-2, -1, -1, 1, 1, 1, 2];
export const MELODY_SPAN = 7;
export function walkMelody(R, sections, bases) {
  const out = [];
  let k = 0;
  for (let s = 0; s < sections.length; s++) {
    const lo = bases[s], hi = bases[s] + MELODY_SPAN;
    for (let j = 0; j < sections[s]; j++) {
      const prev = k;
      if (out.length > 0) {
        let step = STEPS[Math.floor(R() * STEPS.length) % STEPS.length];
        if (s === 0) {                                    // section 1 rises, leaving room to keep rising
          k = Math.max(prev + 1, Math.min(prev + Math.abs(step), hi - Math.max(0, sections[0] - 1 - j)));
        } else k += step;
      }
      if (k < lo) k = Math.min(hi, 2 * lo - k);            // reflect off the floor ...
      if (k > hi) k = Math.max(lo, 2 * hi - k);            // ... and off the ceiling
      if (out.length > 0 && k === prev) k = prev + 1 <= hi ? prev + 1 : prev - 1;
      out.push(k);
    }
  }
  return out;
}

export function placedDegree(author, n) { return 5 + (hash32(String(author) + ':' + n) % 8); }

export const REST_CHORD = [0, 3, 5, 6];        // D A D' F'

export const CHORDS = [
  { name: 'Dm9', pad: [146.83, 220.0, 261.63, 329.63], bass: 73.42 },
  { name: 'Bbmaj7', pad: [116.54, 174.61, 220.0, 293.66], bass: 58.27 },
  { name: 'F6/9', pad: [174.61, 220.0, 293.66, 392.0], bass: 87.31 },
  { name: 'Csus2', pad: [130.81, 196.0, 293.66, 392.0], bass: 65.41 },
];
