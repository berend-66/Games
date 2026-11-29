// HUD: DOM over the canvas, updated every frame from the run state.
import { CFG } from '../config.js';
import { multiplier } from '../core/scoring.js';
import { heightOf, bestHeightOf, duskFraction } from '../core/sim.js';

const $ = (id) => document.getElementById(id);
// The HUD is written every frame, but most values change a few times a second at most. Writing a
// text or a style only when it differs from what was written last keeps the browser from
// re-running style, layout and paint for the HUD on every frame.
const last = new Map();
function setText(el, v) { if (last.get(el) !== v) { last.set(el, v); el.textContent = v; } }
const styleCache = new WeakMap();
function setStyle(el, prop, v) {
  let c = styleCache.get(el); if (!c) { c = {}; styleCache.set(el, c); }
  if (c[prop] !== v) { c[prop] = v; el.style[prop] = v; }
}
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
export function fmtTime(ticks) {
  const s = ticks / CFG.tick.hz, m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

export function makeHud() {
  const el = {
    hud: $('hud'), height: $('height'), best: $('bestHeight'), dusk: $('dusk'), sun: document.querySelector('#dusk .sunTrack'),
    time: $('runTime'), last: $('lastLight'), practice: $('practiceTag'), banked: $('banked'), gamble: $('gamble'),
    ring: document.querySelector('#cross .ring'), pips: $('pips'), hint: $('hint'), toasts: $('toasts'), labels: $('labels'),
    decide: $('decide'), streak: $('streak'),
  };
  const hintQueue = [];
  let decideUntil = 0;
  const pips = [];
  for (let i = 0; i < 8; i++) { const p = document.createElement('i'); if (i === 0 || i === 4) p.className = 'big'; el.pips.appendChild(p); pips.push(p); }
  let lastChain = 0, lastPip = -1, popT = 0, hintUntil = 0, bestHeight = 0;
  let lastTick = -1, lastBanked = NaN, lastPending = NaN, lastMult = NaN, lastStreak = -1, lastH = NaN, lastBest = NaN, lastSun = NaN, lastRing = NaN;
  const labelEls = [];

  return {
    show(on) { el.hud.classList.toggle('hidden', !on); },
    setBest(h) { bestHeight = h; },
    // key: toasts with the same key replace each other instead of stacking (ON BEAT x3).
    toast(text, cls = '', key = null) {
      if (key) for (const old of Array.from(el.toasts.children)) if (old.dataset.key === key) old.remove();
      const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = text;
      if (key) t.dataset.key = key;
      el.toasts.appendChild(t);
      while (el.toasts.children.length > 2) el.toasts.firstChild.remove();
      setTimeout(() => t.remove(), 1650);
    },
    // queue: wait for the hint on screen to finish instead of replacing it.
    hint(text, ms = 6000, queue = false) {
      if (queue && hintUntil && performance.now() < hintUntil) { hintQueue.push([text, ms]); return; }
      el.hint.textContent = text; setStyle(el.hint, 'opacity', text ? '1' : '0'); hintUntil = performance.now() + ms;
    },
    decision(text, ms = 3500) { el.decide.textContent = text; setStyle(el.decide, 'opacity', '1'); decideUntil = performance.now() + ms; },
    update(run, tf, now) {
      // Each string is built only when the number it shows has changed (same text as before).
      const h = Math.round(Math.max(0, heightOf(run)) * 10);
      if (h !== lastH) { lastH = h; setText(el.height, `${(h / 10).toFixed(1)} m`); }
      const best = Math.round(Math.max(bestHeight, bestHeightOf(run)) * 10);
      if (best !== lastBest) { lastBest = best; setText(el.best, `best ${(best / 10).toFixed(1)} m`); }
      const f = run.practice ? 0 : duskFraction(run);
      const sun = Math.round(f * 10000);
      // A transform of the full-width track (percent of the bar, as `left` was): no layout per change.
      if (sun !== lastSun) { lastSun = sun; setStyle(el.sun, 'transform', `translateX(${(f * 100).toFixed(2)}%)`); }
      if (run.tick !== lastTick) { lastTick = run.tick; setText(el.time, fmtTime(run.tick)); }
      const last = !run.practice && f >= CFG.scoring.lastLight;
      el.dusk.classList.toggle('last', last); el.last.classList.toggle('hidden', !last);
      el.practice.classList.toggle('hidden', !run.practice);
      setStyle(el.dusk, 'visibility', run.practice ? 'hidden' : 'visible');
      if (run.score.banked !== lastBanked) { lastBanked = run.score.banked; setText(el.banked, fmtInt(run.score.banked)); }
      const mult = multiplier(run.score);
      if (run.score.pending !== lastPending || mult !== lastMult) { lastPending = run.score.pending; lastMult = mult; setText(el.gamble, `+${fmtInt(100 * run.score.pending)} x${mult.toFixed(2)}`); }
      if (run.score.streak !== lastStreak) { lastStreak = run.score.streak; setText(el.streak, run.score.streak >= 2 ? `beat streak ${run.score.streak}` : ''); }
      if (run.score.chain > lastChain) { el.gamble.classList.add('pop'); popT = now + 140; }
      if (now > popT) el.gamble.classList.remove('pop');
      lastChain = run.score.chain;
      // beat ring: shrinks onto the dot over each beat, flashes on the beat
      const bt = tf / CFG.tick.perBeat, ph = bt - Math.floor(bt);
      const pip = ((Math.floor(bt) % 8) + 8) % 8;
      const down = pip === 0 || pip === 4;
      const ring = Math.round(((ph < 0.12 && down ? 1.18 : 1) - ph * 0.8) * 1000);
      if (ring !== lastRing) { lastRing = ring; el.ring.style.transform = `scale(${(ring / 1000).toFixed(3)})`; }
      el.ring.classList.toggle('flash', ph < 0.12);
      el.ring.classList.toggle('down', down);
      if (pip !== lastPip) { pips.forEach((p, i) => p.classList.toggle('on', i === pip)); lastPip = pip; }
      if (hintUntil && now > hintUntil) {
        if (hintQueue.length) { const [t, ms] = hintQueue.shift(); el.hint.textContent = t; hintUntil = now + ms; }
        else { setStyle(el.hint, 'opacity', '0'); hintUntil = 0; }
      }
      if (decideUntil && now > decideUntil) { setStyle(el.decide, 'opacity', '0'); decideUntil = 0; }
    },
    // labels: [{text, x, y}] in CSS pixels
    labels(list) {
      while (labelEls.length < list.length) { const d = document.createElement('div'); d.className = 'sig'; el.labels.appendChild(d); labelEls.push(d); }
      for (let i = 0; i < labelEls.length; i++) {
        const d = labelEls[i], l = list[i];
        if (!l) { setStyle(d, 'display', 'none'); continue; }
        setStyle(d, 'display', 'block'); setText(d, l.text); setStyle(d, 'left', `${l.x}px`); setStyle(d, 'top', `${l.y}px`);
      }
    },
  };
}
