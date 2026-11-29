// Ghost recording: x, y, z as Int16 centimetres and yaw as Int16 (yaw * 10000 / pi), every 6 ticks.

import { CFG } from '../config.js';

const EVERY = CFG.ghost.sampleEveryTicks;

export class GhostRecorder {
  constructor() { this.samples = []; }
  record(tick, x, y, z, yaw) {
    if (tick % EVERY !== 0) return;
    this.samples.push(x, y, z, yaw);
  }
  get count() { return this.samples.length / 4; }
}

const clamp16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));
function wrapYaw(y) { let a = y % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return a; }

function toB64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(str) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'base64'));
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function encodeGhost(rec) {
  const n = rec.samples.length;
  const arr = new Int16Array(n);
  for (let i = 0; i < n; i += 4) {
    arr[i] = clamp16(rec.samples[i] * 100);
    arr[i + 1] = clamp16(rec.samples[i + 1] * 100);
    arr[i + 2] = clamp16(rec.samples[i + 2] * 100);
    arr[i + 3] = clamp16(wrapYaw(rec.samples[i + 3]) * 10000 / Math.PI);
  }
  return { every: EVERY, data: toB64(new Uint8Array(arr.buffer)) };
}

export function decodeGhost(g) {
  if (!g || typeof g.data !== 'string') return null;
  try {
    const bytes = new Uint8Array(fromB64(g.data));            // fresh, aligned copy
    const arr = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
    const f = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i += 4) {
      f[i] = arr[i] / 100; f[i + 1] = arr[i + 1] / 100; f[i + 2] = arr[i + 2] / 100; f[i + 3] = arr[i + 3] * Math.PI / 10000;
    }
    return { every: g.every || EVERY, samples: f, count: Math.floor(f.length / 4) };
  } catch (e) { return null; }
}

// Interpolated ghost position at a (fractional) tick, or null past the end.
export function sampleGhost(ghost, tick, out = {}) {
  if (!ghost || ghost.count < 2) return null;
  const f = tick / ghost.every;
  const i = Math.floor(f);
  if (i < 0 || i >= ghost.count - 1) return null;
  const a = f - i, s = ghost.samples, j = i * 4, k = j + 4;
  out.x = s[j] + (s[k] - s[j]) * a;
  out.y = s[j + 1] + (s[k + 1] - s[j + 1]) * a;
  out.z = s[j + 2] + (s[k + 2] - s[j + 2]) * a;
  out.yaw = s[j + 3];
  return out;
}
