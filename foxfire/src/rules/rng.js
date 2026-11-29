// Seeded randomness. Pure: no Math.random anywhere in rules.
// xmur3 string hash -> uint32 seed; mulberry32 stream step.

export function xmur3(str) {
  str = String(str);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export const hashSeed = xmur3;

// Initial state of a named stream.
export function makeStream(seedString, label) {
  return xmur3(String(seedString) + ':' + label);
}

// One mulberry32 step: returns [float in [0,1), new state].
export function next(st) {
  const a = (st + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a >>> 0];
}

// Closure generator (used by mapgen and bots, never stored in state).
export function generator(seedUint) {
  let s = seedUint >>> 0;
  const f = () => { const [v, n] = next(s); s = n; return v; };
  f.int = (n) => Math.floor(f() * n);
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return f;
}

// Draw from a stream stored in state.rng[label]; mutates the given (already cloned) state.
export function roll(state, label) {
  const [v, n] = next(state.rng[label]);
  state.rng[label] = n;
  return v;
}
