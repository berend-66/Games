import { xmur3 } from './rng.js';
export const GIVEN = ['Maren', 'Oskar', 'Ilse', 'Tobin', 'Wren', 'Hedda', 'Calum', 'Brin', 'Ottilie', 'Jory', 'Sabine', 'Anselm',
  'Nell', 'Piet', 'Rosk', 'Ada', 'Emeric', 'Liesl', 'Corran', 'Tamsin', 'Vigo', 'Hale', 'Mira', 'Fenn'];
export const BYNAMES = ['Half-Wick', 'of the Low Road', 'Cold-Hands', 'Long-Shadow', 'the Unhurried', 'Ash-Boots', 'of Three Wells',
  'Soot-Thumb', 'the Late', 'Quiet-Step', 'of the Ferry', 'Lamp-Wright', 'the Patient', 'Burnt-Hem', 'Far-Walker',
  'of the Bent Pine', 'Moth-Friend', 'Thin-Flame', 'Salt-Pocket', 'Frost-Hat', 'Bramble-Coat', 'of Hollow Lane',
  'the Second Daughter', 'Wet-Boots'];
export function nameFromSeed(seed) {
  const h = xmur3(String(seed) + ':name');
  return GIVEN[h % GIVEN.length] + ' ' + BYNAMES[Math.floor(h / GIVEN.length) % BYNAMES.length];
}
