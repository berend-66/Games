// First-match coach: the objective and three short hints in the caption card, shown in the first real match
// until the player ends a turn or hides them. Never during the tutorial; remembered once done.
import { CONFIG } from '../rules/config.js';
import { storage } from './storage.js';

const $ = (id) => document.getElementById(id);

export class Coach {
  constructor(app) { this.app = app; this.k = -1; }
  get tap() { return this.app.hud.desktop ? 'Click' : 'Tap'; }
  hints() {
    const t = this.tap;
    return [
      { id: 'goal', text: `<b>Goal:</b> hold more lit beacons than Violet after round ${CONFIG.rounds}, or take its capital. ${t} one of your units to begin.` },
      { id: 'move', text: `White rings stay dry next round, amber ones flood; the number is how many rounds a hex stays dry. ${t} a ring, then ${t.toLowerCase()} it again to move.` },
      { id: 'end', text: 'Move or act with each unit, then press <b>End Turn</b>. The gauge above shows the tide for the next ten rounds.' },
    ];
  }
  current() { return this.k >= 0 ? this.hints()[this.k].id : null; }
  start() {
    const s = this.app.controller.state;
    if (storage.coachDone || !s || s.mode === 'tutorial' || s.round > 2) { this.stop(); return; }
    this.k = 0; this.render();
  }
  stop() {
    if (this.k < 0) return;
    this.k = -1;
    if (!this.app.controller.tutorial) { $('caption').classList.add('hidden'); this.app.renderer.setInsetTop?.(0); }
  }
  finish() { storage.coachDone = true; this.stop(); }
  notify(kind) {
    if (this.k < 0) return;
    const id = this.current();
    if (id === 'goal' && kind === 'select') this.k = 1;
    else if (id === 'move' && kind === 'act') this.k = 2;
    else if (kind === 'turn') { this.finish(); return; }
    else return;
    this.render();
  }
  render() {
    const el = $('caption');
    if (this.k < 0) return;
    el.innerHTML = `<div class="cap-step">TIP ${this.k + 1} / 3<button class="cap-x" data-coach="hide" aria-label="Hide tips">Hide tips ✕</button></div><div>${this.hints()[this.k].text}</div>`;
    el.classList.remove('hidden');
    el.onclick = (e) => { if (e.target.closest('[data-coach="hide"]')) { e.preventDefault(); this.finish(); } };
    // keep the island below the card
    const board = $('board'), r = this.app.renderer;
    requestAnimationFrame(() => {
      if (this.k < 0 || el.classList.contains('hidden')) return;
      const h = el.getBoundingClientRect().bottom - board.getBoundingClientRect().top + 4;
      r.setInsetTop?.(Math.max(0, Math.round(h)));
    });
  }
}
