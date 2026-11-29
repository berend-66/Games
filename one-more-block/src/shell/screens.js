// Screen switching and the text of the end screens.
import { fmtTime } from './hud.js';

const SCREENS = ['title', 'loading', 'pause', 'howto', 'summit', 'night', 'signed'];
const $ = (id) => document.getElementById(id);

export function showScreen(name) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== name);
}
export function showOverlay(name, on) { $(name).classList.toggle('hidden', !on); }

function stats(el, rows) {
  el.innerHTML = '';
  for (const [k, v, isNew] of rows) {
    const a = document.createElement('div'); a.textContent = k;
    const b = document.createElement('div'); b.textContent = v;
    if (isNew) { const r = document.createElement('span'); r.className = 'rec'; r.textContent = 'NEW BEST'; b.appendChild(r); }
    el.append(a, b);
  }
}

export function fillSummit(d) {
  const m = $('summitMedal');
  m.innerHTML = '';
  if (d.medal) { const s = document.createElement('span'); s.className = 'medal ' + d.medal; s.textContent = d.medal; m.appendChild(s); }
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  stats($('summitStats'), [
    ['Banked', fmt(d.banked - d.timeBonus)],
    ['Time bonus', d.practice ? 'practice' : '+' + fmt(d.timeBonus)],
    ['Score', fmt(d.banked), d.newScore],
    ['Time', fmtTime(d.ticks), d.newTime],
    ['Par', fmtTime(d.parTicks)],
    ['Falls', String(d.falls)],
    ['Blocks added to this tower', String(d.placed)],
  ]);
  $('btnPlace').disabled = !d.canPlace;
  $('placeNote').textContent = d.placeNote || '';
}

export function fillNight(d) {
  $('nightTitle').textContent = `Night fell at ${d.height.toFixed(1)} m`;
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  stats($('nightStats'), [
    ['Score (banked)', fmt(d.banked), d.newScore],
    ['Lost in the dark', fmt(d.lost)],
    ['Best height this tower', `${d.bestHeight.toFixed(1)} m`, d.newHeight],
    ['Longest beat streak', String(d.streak || 0)],
    ['Falls', String(d.falls)],
  ]);
}
