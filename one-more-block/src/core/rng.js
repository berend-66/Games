// Seeded randomness. Never use Math.random in rules.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a 32-bit over UTF-16 code units.
export function hash32(str) {
  str = String(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function subStream(seed, label) {
  return mulberry32(hash32(String(seed) + ':' + label));
}

export function pick(R, arr) { return arr[Math.floor(R() * arr.length) % arr.length]; }
export function range(R, a, b) { return a + (b - a) * R(); }
