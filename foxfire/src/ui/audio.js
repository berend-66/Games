// Generated ambient music and UI sounds (DESIGN 9). WebAudio only, started on the first user gesture.
// Math.random is fine here: music timing is not game logic.
let ac = null, master = null, comp = null, meter = null, musicBus = null, sfxBus = null, padFilter = null, delay = null;
let muted = false, started = false;
let padVoices = [], chordTimer = null, chimeTimer = null, beatTimer = null;
let windSrc = null, windFilter = null, windGain = null, frogGain = null, frogOsc = null;
let regionShift = 0, mode = 'map', brightness = 1, foxNear = false, lowOil = false, region = 0;

const MASTER = 0.7;
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
// D minor 9, B-flat major 7, F major 7, A minor 7 (roots D3, Bb2, F3, A2)
const CHORDS = [[50, 53, 57, 60, 64], [46, 50, 53, 57], [53, 57, 60, 64], [45, 48, 52, 55]];
const CHORDS_MAJOR = [[53, 57, 60, 64], [50, 53, 57, 60], [58, 62, 65, 69], [48, 52, 55, 59]];
const PENTA = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84];
const SHIFT = [0, -2, -5, 3, 5];
let chordIx = 0;

export const audio = {
  get state() { return ac ? ac.state : 'none'; },
  get started() { return started; },
  get masterGain() { return master ? master.gain.value : null; },
  // RMS of what reaches the speakers over the last ~46 ms (for the browser test)
  level() { if (!meter) return 0; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let q = 0; for (const x of d) q += x * x; return Math.sqrt(q / d.length); },
  init() {
    if (started) { if (ac && ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch (e) { return; }
    started = true;
    // master -> gentle compressor -> speakers; the compressor lets the soft pad sit louder without peaks
    comp = ac.createDynamicsCompressor(); comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
    master = ac.createGain(); master.gain.value = muted ? 0 : MASTER; master.connect(comp); comp.connect(ac.destination);
    meter = ac.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);
    musicBus = ac.createGain(); musicBus.gain.value = 0.8; musicBus.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    padFilter = ac.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 600; padFilter.Q.value = 0.7;
    const trem = ac.createGain(); trem.gain.value = 0.85;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.12; const lfoG = ac.createGain(); lfoG.gain.value = 0.15;
    lfo.connect(lfoG); lfoG.connect(trem.gain); lfo.start();
    padFilter.connect(trem); trem.connect(musicBus);
    delay = ac.createDelay(1); delay.delayTime.value = 0.38;
    const fb = ac.createGain(); fb.gain.value = 0.35; delay.connect(fb); fb.connect(delay);
    const dOut = ac.createGain(); dOut.gain.value = 0.5; delay.connect(dOut); dOut.connect(musicBus);
    startWind();
    playChord();
    chordTimer = setInterval(() => { if (mode !== 'title-silent') playChord(); }, 14000);
    scheduleChime();
    if (ac.state === 'suspended') ac.resume();
  },
  setMuted(m) {
    muted = m;
    if (master) { master.gain.cancelScheduledValues(ac.currentTime); master.gain.value = m ? 0 : MASTER; }
  },
  isMuted: () => muted,
  setBrightness(b) {
    brightness = b;
    if (padFilter) padFilter.frequency.setTargetAtTime([420, 600, 900][b] || 600, ac.currentTime, 0.4);
  },
  setRegion(g) {
    region = g; regionShift = SHIFT[g] || 0;
    if (!ac) return;
    windGain.gain.setTargetAtTime(g === 3 ? 0.06 : g === 1 ? 0.015 : 0.03, ac.currentTime, 1);
    frogGain.gain.setTargetAtTime(g === 1 ? 0.025 : 0, ac.currentTime, 1);
  },
  setMode(m) {
    if (m === mode) return;
    mode = m;
    if (!ac) return;
    clearInterval(beatTimer); beatTimer = null;
    if (m === 'standoff') {
      playChord(-7);
      const beat = () => { heartbeat(); clearTimeout(beatTimer); beatTimer = setTimeout(beat, lowOil ? 900 : 1500); };
      beat();
    } else playChord();
  },
  setFoxNear(v) { foxNear = v; },
  setLowOil(v) { lowOil = v; },
  sfx(name, arg) { if (!ac || muted) return; try { SFX[name] && SFX[name](arg); } catch (e) { /* ignore */ } },
};

function startWind() {
  const len = ac.sampleRate * 2;
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  windSrc = ac.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  windFilter = ac.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.8;
  windGain = ac.createGain(); windGain.gain.value = 0.03;
  windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(musicBus); windSrc.start();
  setInterval(() => { if (ac) windFilter.frequency.setTargetAtTime(300 + Math.random() * 600, ac.currentTime, 2); }, 3000);
  // marsh: a frog-like pulse texture
  frogOsc = ac.createOscillator(); frogOsc.type = 'square'; frogOsc.frequency.value = 180;
  const am = ac.createGain(); am.gain.value = 0;
  const lfo = ac.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 7; const lg = ac.createGain(); lg.gain.value = 0.5;
  lfo.connect(lg); lg.connect(am.gain); lfo.start();
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 6;
  frogGain = ac.createGain(); frogGain.gain.value = 0;
  frogOsc.connect(am); am.connect(bp); bp.connect(frogGain); frogGain.connect(musicBus); frogOsc.start();
}

function playChord(drop = 0) {
  if (!ac) return;
  const now = ac.currentTime;
  for (const v of padVoices) { v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, 1.2); v.oscs.forEach((o) => o.stop(now + 5)); }
  padVoices = [];
  const set = region === 4 ? CHORDS_MAJOR : CHORDS;
  const ch = set[chordIx++ % set.length];
  const notes = ch.map((m) => m + regionShift + drop);
  for (const m of notes) {
    const g = ac.createGain(); g.gain.value = 0; g.connect(padFilter);
    const oscs = [];
    for (const det of [-6, 6]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = midi(m); o.detune.value = det; o.connect(g); o.start(); oscs.push(o); }
    const sub = ac.createOscillator(); sub.type = 'sine'; sub.frequency.value = midi(m - 12); const sg = ac.createGain(); sg.gain.value = 0.5; sub.connect(sg); sg.connect(g); sub.start(); oscs.push(sub);
    g.gain.setTargetAtTime(0.09, now, 1.5);
    padVoices.push({ g, oscs });
  }
}

function scheduleChime() {
  clearTimeout(chimeTimer);
  chimeTimer = setTimeout(() => {
    if (ac && mode !== 'standoff') {
      const m = PENTA[Math.floor(Math.random() * PENTA.length)] + regionShift;
      bell(midi(m), 0.08, 1.8, true);
      if (foxNear) bell(midi(m + 19), 0.018, 1.4, true);
    }
    scheduleChime();
  }, 2500 + Math.random() * 4500);
}

function bell(freq, vol, decay, wet = false, when = 0, type = 'sine') {
  const t = ac.currentTime + when;
  const o = ac.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g); g.connect(wet ? musicBus : sfxBus); if (wet) g.connect(delay);
  o.start(t); o.stop(t + decay + 0.05);
}
function noise(dur, f0, f1, vol, type = 'bandpass', when = 0) {
  const t = ac.currentTime + when;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(); s.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur); f.Q.value = 1.2;
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t); s.stop(t + dur + 0.02);
}
function sweep(f0, f1, dur, vol, type = 'sine', when = 0) {
  const t = ac.currentTime + when;
  const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + 0.02);
}
function heartbeat() {
  if (!ac || muted) return;
  sweep(70, 45, 0.16, 0.25, 'sine', 0);
  sweep(66, 42, 0.14, 0.17, 'sine', 0.22);
}

const SFX = {
  step: (b = 1) => noise(0.08, [900, 1400, 2200][b], 400, 0.12),
  click: () => bell(midi(81), 0.03, 0.12),
  flare: () => { noise(0.22, 600, 3000, 0.12, 'bandpass'); sweep(300, 900, 0.25, 0.08, 'triangle'); },
  shield: () => sweep(120, 70, 0.22, 0.28, 'sine'),
  slipOk: () => noise(0.28, 2400, 200, 0.12, 'lowpass'),
  slipFail: () => { bell(midi(45), 0.1, 0.25, false, 0, 'triangle'); bell(midi(44), 0.1, 0.3, false, 0.12, 'triangle'); },
  gain: () => { bell(midi(74), 0.05, 0.25); bell(midi(79), 0.05, 0.3, false, 0.08); },
  loss: () => sweep(330, 180, 0.25, 0.07, 'triangle'),
  foxfire: () => { [86, 91, 93].forEach((m, i) => bell(midi(m), 0.04, 0.6, true, i * 0.07)); },
  pact: (hi = 0) => { [62, 66, 69, 74].forEach((m, i) => bell(midi(m + hi), 0.05, 0.6, true, i * 0.09)); },
  mercy: () => { for (let i = 0; i < 8; i++) bell(midi(84 + Math.floor(Math.random() * 12)), 0.025, 0.4, true, i * 0.04); },
  drain: () => sweep(200, 60, 0.3, 0.12, 'sawtooth'),
  banish: () => { noise(0.6, 3000, 300, 0.1, 'bandpass'); [69, 74, 78].forEach((m, i) => bell(midi(m), 0.05, 0.9, true, i * 0.06)); },
  dawn: () => {
    const t = ac.currentTime;
    for (const v of padVoices) v.g.gain.setTargetAtTime(0, t, 1);
    for (const m of [50, 57, 62, 66, 69]) {
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = midi(m);
      const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 4); g.gain.setTargetAtTime(0, t + 6, 2);
      o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 14);
    }
  },
  dark: () => { sweep(220, 50, 2.5, 0.12, 'triangle'); },
};
