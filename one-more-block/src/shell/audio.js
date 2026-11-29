// Everything audible is synthesised here with WebAudio. The simulation tick is the master clock.
import { CFG } from '../config.js';
import { degreeFreq, CHORDS, REST_CHORD } from '../core/melody.js';
import { mulberry32 } from '../core/rng.js';
import { phase, isMoving } from '../core/blocks.js';

const HZ = CFG.tick.hz, TPB = CFG.tick.perBeat;
const LOOK = 0.15, RESYNC = 0.04;
const STARTS_SLIDER = [0, 0.5], STARTS_ONE = [0];

export class AudioEngine {
  constructor() {
    this.ctx = null; this.muted = false; this.level = 1; this.lastLight = false; this.nightMode = false;
    this.anchor = null; this.nextBeat = 0; this.nextEighth = 0; this.cueNext = new Map();
    this.near = [null, null, null]; this.nearD = [0, 0, 0];      // reused every frame (no garbage)
  }

  // Must be called from a user gesture.
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    this.comp.connect(this.master); this.master.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = 1; this.music.connect(this.comp);
    this.fx = ctx.createGain(); this.fx.gain.value = 1; this.fx.connect(this.comp);
    this.padFilter = ctx.createBiquadFilter(); this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 900; this.padFilter.Q.value = 0.7;
    this.padFilter.connect(this.music);
    this.delay = ctx.createDelay(1.0); this.delay.delayTime.value = 0.469;
    this.fb = ctx.createGain(); this.fb.gain.value = 0.3;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.25;
    this.delay.connect(this.fb); this.fb.connect(this.delay); this.delay.connect(this.wet); this.wet.connect(this.fx);
    const R = mulberry32(0xabad1dea);
    const len = Math.floor(ctx.sampleRate * 0.2);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = R() * 2 - 1;
    this.longNoise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d2 = this.longNoise.getChannelData(0);
    for (let i = 0; i < d2.length; i++) d2[i] = R() * 2 - 1;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  // After a pause the world clock stopped while the audio clock ran on: forget the anchor so the
  // next update starts the beat grid afresh (a beat queued just before the pause played during it
  // and must be scheduled again, not skipped as "already queued").
  resync() { this.anchor = null; }

  resetMusic() {
    this.lastLight = false; this.nightMode = false; this.level = 1; this.cueNext.clear();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.cancelScheduledValues(t); this.music.gain.setTargetAtTime(1, t, 0.1);
    this.padFilter.frequency.cancelScheduledValues(t); this.padFilter.frequency.setTargetAtTime(900, t, 0.2);
    this.anchor = null;
  }

  // ---------- low-level voices ----------
  env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  osc(type, f, t, dur, dest) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    o.connect(dest); o.start(t); o.stop(t + dur + 0.05); return o;
  }
  tone(type, f, t, a, peak, dec, dest) {
    const g = this.ctx.createGain(); g.connect(dest); this.env(g, t, a, peak, dec);
    return this.osc(type, f, t, a + dec, g);
  }
  noiseHit(t, dur, peak, type, freq, dest, buf) {
    const s = this.ctx.createBufferSource(); s.buffer = buf || this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain(); s.connect(f); f.connect(g); g.connect(dest);
    this.env(g, t, Math.min(0.005, dur / 4), peak, dur);
    s.start(t); s.stop(t + dur + 0.05);
    return { s, f, g };
  }
  panner(pan, gain) {
    const g = this.ctx.createGain(); g.gain.value = gain;
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.fx); }
    else g.connect(this.fx);
    return g;
  }

  // ---------- instruments ----------
  beatTick(t, accent) { this.tone('sine', accent ? 1320 : 880, t, 0.002, 0.05, 0.025, this.music); }
  pad(t, chord, dur) {
    for (const f of chord.pad) {
      const g = this.ctx.createGain(); g.connect(this.padFilter);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.4);
      g.gain.setValueAtTime(0.05, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
      for (const c of [-7, 7]) { const o = this.osc('sawtooth', f, t, dur + 0.8, g); o.detune.value = c; }
    }
  }
  kick(t) {
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = this.ctx.createGain(); this.env(g, t, 0.003, 0.5, 0.18);
    o.connect(g); g.connect(this.music); o.start(t); o.stop(t + 0.3);
  }
  bass(t, f) {
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.connect(this.music);
    this.tone('triangle', f, t, 0.005, 0.18, 0.3, lp); this.tone('sine', f / 2, t, 0.005, 0.12, 0.3, lp);
  }
  hat(t) { this.noiseHit(t, 0.03, 0.08, 'highpass', 7000, this.music); }
  arp(t, f) { this.tone('triangle', f, t, 0.004, 0.05, 0.15, this.music); }
  shimmer(t, f, dur) {
    const g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.music);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.025, t + 0.6); g.gain.setValueAtTime(0.025, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
    const trem = this.ctx.createGain(); trem.gain.value = 0.5; trem.connect(g);
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 3; const lg = this.ctx.createGain(); lg.gain.value = 0.5;
    lfo.connect(lg); lg.connect(trem.gain); lfo.start(t); lfo.stop(t + dur + 0.7);
    this.osc('sine', f, t, dur + 0.7, trem);
  }
  note(f, t, peak) {
    const g = this.ctx.createGain(); g.connect(this.fx); g.connect(this.delay);
    this.env(g, t, 0.005, peak, 0.6);
    this.osc('triangle', f, t, 0.62, g);
    const g2 = this.ctx.createGain(); g2.gain.value = 0.3; g2.connect(g); this.osc('sine', f * 2, t, 0.62, g2);
  }

  // ---------- events from the simulation ----------
  // On the beat the note gains a harmony; a beat streak fills it out further (third, then octave).
  landing(degree, onBeat, streak = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.005;
    this.note(degreeFreq(degree), t, 0.22);
    if (onBeat) this.note(degreeFreq(degree + 5), t, 0.22 * 0.4);
    if (onBeat && streak >= 2) this.note(degreeFreq(degree + 3), t + 0.01, 0.22 * 0.25);
    if (onBeat && streak >= 4) this.note(degreeFreq(degree + 10), t + 0.02, 0.22 * 0.18);
  }
  restChord(spacing = 0.06, octaves = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.01;
    let i = 0;
    for (let o = 0; o < octaves; o++) for (const d of REST_CHORD) this.note(degreeFreq(d + 5 * o), t + spacing * i++, 0.16);
  }
  bank() {
    if (!this.ready) return;
    this.restChord(0.06, 1);
    const t = this.ctx.currentTime;
    const n = this.noiseHit(t + 0.05, 0.4, 0.05, 'highpass', 5000, this.fx, this.longNoise);
    void n;
  }
  fall() {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.01;
    for (let i = 0; i < 5; i++) this.note(degreeFreq(6 - i), t + i * 0.08, 0.13);
  }
  win() { this.restChord(0.09, 2); }
  night() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.nightMode = true;
    this.padFilter.frequency.setTargetAtTime(200, t, 0.3);
    this.music.gain.setTargetAtTime(0.0001, t + 0.2, 0.6);
    for (let i = 0; i < 4; i++) this.note(degreeFreq(3 - i) / 2, t + i * 0.22, 0.12);
  }
  ui() { if (this.ready) this.tone('sine', 1180, this.ctx.currentTime, 0.002, 0.04, 0.05, this.fx); }
  cue(kind, t, gain, pan) {
    const out = this.panner(pan, gain);
    if (kind === 'slider') { const n = this.noiseHit(t, 0.35, 0.5, 'bandpass', 900, out, this.longNoise); n.f.Q.value = 1.2; n.f.frequency.setValueAtTime(500, t); n.f.frequency.exponentialRampToValueAtTime(2400, t + 0.3); }
    else if (kind === 'sinker') {
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.25);
      const g = this.ctx.createGain(); this.env(g, t, 0.004, 0.9, 0.3); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
    } else if (kind === 'breather') {
      const s = this.ctx.createBufferSource(); s.buffer = this.longNoise;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + 0.3); g.gain.linearRampToValueAtTime(0.0001, t + 0.6);
      s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + 0.7);
    } else if (kind === 'rotor') {
      this.tone('square', 2000, t, 0.001, 0.25, 0.02, out); this.tone('square', 3000, t + 0.06, 0.001, 0.25, 0.02, out);
    }
  }

  // ---------- the scheduler, called every frame ----------
  // tf: simulation tick (fractional), info: {level, lastLight, listener:{x,y,z,yaw}, tower, playing}
  update(tf, info) {
    if (!this.ready || this.nightMode) return;
    const now = this.ctx.currentTime;
    const predicted = this.anchor ? this.anchor.time + (tf - this.anchor.tick) / HZ : -1;
    if (!this.anchor || Math.abs(predicted - now) > RESYNC) {
      const hadAnchor = !!this.anchor;
      this.anchor = { tick: tf, time: now + 0.01 };
      const nb = Math.ceil(tf / TPB), ne = Math.ceil(tf / (TPB / 2));
      // After a frame hitch the world clock falls behind the audio clock and this resyncs. The beat
      // and eighth already queued in the last 0.15 s lookahead must not be queued again (that played
      // a doubled beat after about one hitch in twenty). Any other jump (a new run) starts afresh.
      const db = this.nextBeat - nb, de = this.nextEighth - ne;
      if (hadAnchor && db >= 0 && db <= 1 && de >= 0 && de <= 1) { /* keep nextBeat, nextEighth and the cue times */ }
      else { this.nextBeat = nb; this.nextEighth = ne; this.cueNext.clear(); }
    }
    const A = this.anchor;
    const at = (tick) => A.time + (tick - A.tick) / HZ;
    if (info.level > this.level) this.level = info.level;
    const L = info.level;
    if (info.lastLight && !this.lastLight) { this.lastLight = true; this.padFilter.frequency.setTargetAtTime(350, now, 1.0); }
    const horizon = now + LOOK;
    while (at(this.nextBeat * TPB) <= horizon) {
      const n = this.nextBeat, t = Math.max(now, at(n * TPB));
      const inBar = ((n % 4) + 4) % 4, inCycle = ((n % 8) + 8) % 8;
      const chord = CHORDS[(Math.floor(n / 4) % 4 + 4) % 4];
      this.beatTick(t, inCycle === 0 || inCycle === 4);
      if (inBar === 0) { this.pad(t, chord, (4 * TPB) / HZ); if (L >= 6) this.shimmer(t, chord.pad[3] * 4, (4 * TPB) / HZ); }
      if (L >= 2 && (inBar === 0 || inBar === 2)) this.kick(t);
      this.nextBeat++;
    }
    while (at(this.nextEighth * TPB / 2) <= horizon) {
      const e = this.nextEighth, t = Math.max(now, at(e * TPB / 2));
      const inBar = ((e % 8) + 8) % 8;
      const chord = CHORDS[(Math.floor(e / 8) % 4 + 4) % 4];
      if (L >= 3 && (inBar === 0 || inBar === 3)) this.bass(t, chord.bass);
      if (L >= 4 && e % 2 !== 0) this.hat(t);
      if (L >= 5) this.arp(t, chord.pad[((e % 4) + 4) % 4] * 2);
      this.nextEighth++;
    }
    // Block cues for the three nearest moving blocks within 14 m.
    if (info.tower && info.listener) {
      const { x, y, z, yaw } = info.listener;
      // The three nearest (nearest first, ties in tower order), kept in two fixed arrays.
      const near = this.near, nearD = this.nearD;
      let count = 0;
      for (const b of info.tower.blocks) {
        if (!isMoving(b)) continue;
        const d = Math.hypot(b.x - x, b.y - y, b.z - z);
        if (d >= 14) continue;
        let i = Math.min(count, 3);
        while (i > 0 && nearD[i - 1] > d) { if (i < 3) { nearD[i] = nearD[i - 1]; near[i] = near[i - 1]; } i--; }
        if (i < 3) { nearD[i] = d; near[i] = b; if (count < 3) count++; }
      }
      for (let ni = 0; ni < count; ni++) {
        const d = nearD[ni], b = near[ni];
        const periodTicks = TPB * b.P;
        const offTicks = TPB * b.o;
        const starts = b.kind === 'slider' ? STARTS_SLIDER : STARTS_ONE;
        let next = this.cueNext.get(b.id);
        if (next === undefined) next = Math.floor(tf);
        // find the next action start at or after `next`
        let best = Infinity;
        for (const s of starts) {
          const k = Math.ceil((next - offTicks - s * periodTicks) / periodTicks);
          best = Math.min(best, offTicks + s * periodTicks + k * periodTicks);
        }
        if (at(best) <= horizon) {
          const ang = Math.atan2(b.z - z, b.x - x) - yaw;
          const pan = Math.max(-1, Math.min(1, Math.sin(ang)));
          this.cue(b.kind, Math.max(now, at(best)), 0.25 * (1 - d / 14), pan);
          this.cueNext.set(b.id, best + 1);
        } else this.cueNext.set(b.id, next);
      }
    }
    void phase;
  }
}
