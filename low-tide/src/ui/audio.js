// WebAudio only (DESIGN 7). Created lazily after the first user gesture.
import { storage } from './storage.js';

let ctx = null, master = null, sea = null, whiteBuf = null;
let muted = storage.muted;
const listeners = new Set();

function ensure() {
  if (ctx) return ctx;
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  try { ctx = new AC(); } catch { return null; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
  startSea();
  return ctx;
}

function noiseBuffer(seconds, brown) {
  const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let last = 0, seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let i = 0; i < len; i++) {
    const w = rnd();
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  // crossfade loop ends
  const f = Math.min(2000, len >> 3);
  for (let i = 0; i < f; i++) { const t = i / f; d[len - f + i] = d[len - f + i] * (1 - t) + d[i] * t; }
  return buf;
}

function startSea() {
  const t = ctx.currentTime;
  const out = ctx.createGain(); out.gain.value = 0.063; out.connect(master); // about -24 dB
  // voice 1: brown noise -> lowpass, swell LFO 0.14 Hz
  const src = ctx.createBufferSource(); src.buffer = noiseBuffer(4, true); src.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800; lp.Q.value = 0.4;
  const swell = ctx.createGain(); swell.gain.value = 0.7;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.14;
  const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.3;
  lfo.connect(lfoAmt); lfoAmt.connect(swell.gain);
  src.connect(lp); lp.connect(swell); swell.connect(out);
  // voice 2: white noise -> bandpass 2.2 kHz gated by 0.09 Hz LFO (foam hiss)
  const src2 = ctx.createBufferSource(); src2.buffer = noiseBuffer(3, false); src2.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.8;
  const gate = ctx.createGain(); gate.gain.value = 0.05;
  const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.09;
  const lfo2Amt = ctx.createGain(); lfo2Amt.gain.value = 0.05;
  lfo2.connect(lfo2Amt); lfo2Amt.connect(gate.gain);
  src2.connect(bp); bp.connect(gate); gate.connect(out);
  src.start(t); src2.start(t); lfo.start(t); lfo2.start(t);
  sea = { lp, out };
}

function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, to = null, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); env(g, t, attack, vol, dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, { vol = 0.2, at = 0, freq = 1200, q = 1, type = 'bandpass', sweepTo = null } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  if (!whiteBuf) whiteBuf = noiseBuffer(2, false);
  const s = ctx.createBufferSource(); s.buffer = whiteBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); env(g, t, Math.min(0.02, dur / 4), vol, dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
}

const SFX = {
  select: () => tone(660, 0.06, { vol: 0.12 }),
  step: (i = 0) => noise(0.05, { vol: 0.08, at: i * 0.11, freq: 1800, q: 2 }),
  attack: () => { noise(0.18, { vol: 0.25, freq: 900, q: 0.7 }); tone(90, 0.22, { vol: 0.35 }); },
  lost: () => tone(300, 0.38, { to: 120, vol: 0.18 }),
  drown: () => { tone(500, 0.35, { to: 200, vol: 0.15 }); for (let k = 0; k < 3; k++) tone(700 + k * 140, 0.05, { vol: 0.08, at: 0.2 + k * 0.06 }); },
  build: () => { tone(392, 0.12, { type: 'triangle', vol: 0.18 }); tone(523, 0.18, { type: 'triangle', vol: 0.18, at: 0.11 }); },
  harvest: () => [880, 1047, 1319].forEach((f, k) => tone(f, 0.09, { vol: 0.12, at: k * 0.08 })),
  seize: () => { tone(523, 1.2, { vol: 0.14, attack: 0.003 }); tone(784, 1.2, { vol: 0.1, attack: 0.003 }); },
  tideUp: (spring) => { noise(0.9, { vol: 0.12, freq: 300, sweepTo: 2400, type: 'lowpass' }); tone(196, 1.4, { vol: 0.12 }); if (spring) tone(147, 1.6, { vol: 0.12, at: 0.15 }); },
  tideDown: () => { noise(0.9, { vol: 0.12, freq: 2400, sweepTo: 300, type: 'lowpass' }); tone(262, 1.4, { vol: 0.1 }); },
  invalid: () => tone(140, 0.08, { type: 'square', vol: 0.06 }),
  win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.3, { type: 'triangle', vol: 0.16, at: k * 0.13 })),
  loss: () => { tone(392, 0.4, { type: 'triangle', vol: 0.16 }); tone(330, 0.6, { type: 'triangle', vol: 0.16, at: 0.3 }); },
  click: () => tone(520, 0.04, { vol: 0.08 }),
};

export const audio = {
  unlock() { const c = ensure(); if (c && c.state === 'suspended') c.resume().catch(() => {}); },
  play(name, ...args) { if (muted || !ctx) return; try { SFX[name] && SFX[name](...args); } catch (e) { if (typeof window !== 'undefined' && window.__game) window.__game.errors.push('audio ' + name + ': ' + e); } },
  names: () => Object.keys(SFX),
  // hidden tab: stop the sea ambience and every sound; resumed when the tab is visible again
  suspend() { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); },
  resume() { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); },
  get state() { return ctx ? ctx.state : 'none'; },
  setTide(level) {
    if (!ctx || !sea) return;
    const f = 500 + (1100 - 500) * (level / 4);
    sea.lp.frequency.cancelScheduledValues(ctx.currentTime);
    sea.lp.frequency.setTargetAtTime(f, ctx.currentTime, 0.7);
  },
  get muted() { return muted; },
  setMuted(v) {
    muted = !!v; storage.muted = muted;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.05);
    for (const fn of listeners) fn(muted);
  },
  toggle() { this.setMuted(!muted); },
  onChange(fn) { listeners.add(fn); },
};
