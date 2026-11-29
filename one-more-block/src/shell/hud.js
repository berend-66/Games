// HUD: DOM over the canvas, updated every frame from the run state.
import { CFG } from '../config.js';
import { multiplier } from '../core/scoring.js';
import { heightOf, bestHeightOf, duskFraction } from '../core/sim.js';

const $ = (id) => document.getElementById(id);
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
export function fmtTime(ticks) {
  const s = ticks / CFG.tick.hz, m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

export function makeHud() {
  const el = {
    hud: $('hud'), height: $('height'), best: $('bestHeight'), dusk: $('dusk'), sun: document.querySelector('#dusk .sun'),
    time: $('runTime'), last: $('lastLight'), practice: $('practiceTag'), banked: $('banked'), gamble: $('gamble'),
    ring: document.querySelector('#cross .ring'), pips: $('pips'), hint: $('hint'), toasts: $('toasts'), labels: $('labels'),
    decide: $('decide'), streak: $('streak'),
  };
  const hintQueue = [];
  let decideUntil = 0;
  const pips = [];
  for (let i = 0; i < 8; i++) { const p = document.createElement('i'); if (i === 0 || i === 4) p.className = 'big'; el.pips.appendChild(p); pips.push(p); }
  let lastChain = 0, lastPip = -1, popT = 0, hintUntil = 0, bestHeight = 0;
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
      el.hint.textContent = text; el.hint.style.opacity = text ? 1 : 0; hintUntil = performance.now() + ms;
    },
    decision(text, ms = 3500) { el.decide.textContent = text; el.decide.style.opacity = 1; decideUntil = performance.now() + ms; },
    update(run, tf, now) {
      const h = Math.max(0, heightOf(run));
      el.height.textContent = `${h.toFixed(1)} m`;
      el.best.textContent = `best ${Math.max(bestHeight, bestHeightOf(run)).toFixed(1)} m`;
      const f = run.practice ? 0 : duskFraction(run);
      el.sun.style.left = `${(f * 100).toFixed(2)}%`;
      el.time.textContent = fmtTime(run.tick);
      const last = !run.practice && f >= CFG.scoring.lastLight;
      el.dusk.classList.toggle('last', last); el.last.classList.toggle('hidden', !last);
      el.practice.classList.toggle('hidden', !run.practice);
      el.dusk.style.visibility = run.practice ? 'hidden' : 'visible';
      el.banked.textContent = fmtInt(run.score.banked);
      el.gamble.textContent = `+${fmtInt(100 * run.score.pending)} x${multiplier(run.score).toFixed(2)}`;
      el.streak.textContent = run.score.streak >= 2 ? `beat streak ${run.score.streak}` : '';
      if (run.score.chain > lastChain) { el.gamble.classList.add('pop'); popT = now + 140; }
      if (now > popT) el.gamble.classList.remove('pop');
      lastChain = run.score.chain;
      // beat ring: shrinks onto the dot over each beat, flashes on the beat
      const bt = tf / CFG.tick.perBeat, ph = bt - Math.floor(bt);
      const pip = ((Math.floor(bt) % 8) + 8) % 8;
      const down = pip === 0 || pip === 4;
      el.ring.style.transform = `scale(${((ph < 0.12 && down ? 1.18 : 1) - ph * 0.8).toFixed(3)})`;
      el.ring.classList.toggle('flash', ph < 0.12);
      el.ring.classList.toggle('down', down);
      if (pip !== lastPip) { pips.forEach((p, i) => p.classList.toggle('on', i === pip)); lastPip = pip; }
      if (hintUntil && now > hintUntil) {
        if (hintQueue.length) { const [t, ms] = hintQueue.shift(); el.hint.textContent = t; hintUntil = now + ms; }
        else { el.hint.style.opacity = 0; hintUntil = 0; }
      }
      if (decideUntil && now > decideUntil) { el.decide.style.opacity = 0; decideUntil = 0; }
    },
    // labels: [{text, x, y}] in CSS pixels
    labels(list) {
      while (labelEls.length < list.length) { const d = document.createElement('div'); d.className = 'sig'; el.labels.appendChild(d); labelEls.push(d); }
      labelEls.forEach((d, i) => {
        const l = list[i];
        if (!l) { d.style.display = 'none'; return; }
        d.style.display = 'block'; d.textContent = l.text; d.style.left = `${l.x}px`; d.style.top = `${l.y}px`;
      });
    },
  };
}
