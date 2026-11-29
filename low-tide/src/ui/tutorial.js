// Tutorial driver: gates input to the scripted beat, shows captions, and can perform each beat itself.
import { SCENARIOS } from '../rules/tutorial.js';
import { storage } from './storage.js';

const $ = (id) => document.getElementById(id);

export class TutorialDriver {
  constructor(app) {
    this.app = app; this.i = 0; this.gaugeSeen = false;
    this.scenario = app.controller.state && app.controller.state.scenario === 'highwater' ? 'highwater' : 'crossing';
    this.steps = SCENARIOS[this.scenario].steps;
    this.render();
  }
  get step() { return this.steps[this.i]; }
  get c() { return this.app.controller; }

  // the unit the current beat is about (it stays selected: taps elsewhere do not deselect it)
  beatUnit() {
    const e = this.step && this.step.expect; if (!e) return 0;
    if (e.kind === 'move' || e.kind === 'select') return e.unit;
    if (e.kind === 'action' && e.action.unit) return e.action.unit;
    return 0;
  }
  allows(kind, p) {
    const st = this.step; if (!st) return true;
    const e = st.expect;
    if (kind === 'deselect') return p.unit !== this.beatUnit();
    switch (e.kind) {
      case 'select': return kind === 'select' && p.unit === e.unit;
      case 'move':
        if (kind === 'select') return p.unit === e.unit;
        if (kind === 'dest' || kind === 'move') return p.unit === e.unit && p.to === e.to;
        return false;
      case 'action': {
        const a = e.action;
        if (a.t === 'recruit' || a.t === 'build') {
          if (kind === 'openBuild') return true;
          if (kind === 'build') return p.kind === a.kind;
          if (kind === 'action') return p.t === a.t && p.kind === a.kind && p.at === a.at;
          return false;
        }
        // the combat card opens on a tap of the target; only the scripted target can be attacked
        if (a.t === 'attack' && kind === 'action') return p.t === 'attack' && p.unit === a.unit && p.target === a.target;
        if (kind === 'select') return p.unit === a.unit;
        if (kind === 'action') return p.t === a.t && p.unit === a.unit;
        return false;
      }
      case 'endTurn': return kind === 'endTurn' && !p.force;
      case 'endTurnAttempt': return kind === 'endTurn' && !p.force;
      // the warning sheet is open; if it was closed some other way, End Turn opens it again
      case 'sheetBack': return kind === 'endTurn' && !p.force;
      case 'undo': return kind === 'undo';
      default: return false;
    }
  }

  notify(kind, p = {}) {
    const st = this.step; if (!st) return;
    const e = st.expect;
    let adv = false;
    if (e.kind === 'select' && kind === 'select' && p.unit === e.unit) adv = true;
    else if (e.kind === 'move' && kind === 'move' && p.unit === e.unit && p.to === e.to) adv = true;
    else if (e.kind === 'action' && kind === 'action' && p.t === e.action.t) adv = true;
    else if (e.kind === 'endTurn' && kind === 'endTurn') adv = true;
    else if (e.kind === 'endTurnAttempt' && kind === 'endTurnAttempt') adv = true;
    else if (e.kind === 'sheetBack' && kind === 'sheetBack') adv = true;
    else if (e.kind === 'undo' && kind === 'undo') adv = true;
    else if (e.kind === 'continue' && kind === 'continue') adv = true;
    else if (e.kind === 'gauge' && kind === 'gauge' && p.round === e.round) this.gaugeSeen = true;
    else if (e.kind === 'gauge' && kind === 'gaugeRelease' && this.gaugeSeen) adv = true;
    if (adv) { this.i++; this.render(); this.c.refresh(); if (this.step && this.step.expect.kind === 'done') this.finish(); }
  }
  nudge() { const el = $('caption'); el.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 250 }); }

  overlay() {
    const st = this.step; if (!st || this.c.busy) return { highlight: -1, dim: false };
    const hx = (st.hex || []).slice();
    // if the beat's unit is not selected, light it up too
    const id = this.beatUnit(), u = id && this.c.state.units.find((x) => x.id === id);
    if (u && this.c.sel.unit !== id && !hx.includes(u.pos)) hx.push(u.pos);
    return { highlight: hx, dim: hx.length > 0 };
  }
  // CSS selector of the control the beat expects (amber pulse), or null
  targetSelector() {
    const st = this.step; if (!st || this.c.busy) return null;
    const e = st.expect, hud = this.app.hud;
    switch (e.kind) {
      case 'endTurn': case 'endTurnAttempt': return '#ctx [data-act="end"]';
      case 'sheetBack': return '#sheet [data-s="back"]';
      case 'undo': return '#ctx [data-act="undo"]';
      case 'gauge': return `#gauge .g-col[data-round="${e.round}"] .g-bar`;
      case 'action':
        if (e.action.t === 'recruit' || e.action.t === 'build') return this.c.buildKind ? null : hud.buildOpen || hud.desktop ? `#ctx [data-act="chip"][data-arg="${e.action.kind}"]` : '#ctx [data-act="build"]';
        if (e.action.t === 'attack') return document.querySelector('#sheet [data-s="ok"]') ? '#sheet [data-s="ok"]' : null;
        return this.c.sel.unit === e.action.unit ? `#ctx [data-act="uact"][data-arg="${e.action.t}"]` : null;
      default: return null;
    }
  }

  render() {
    const el = $('caption'), st = this.step;
    if (!st || st.expect.kind === 'done') { el.classList.add('hidden'); return; }
    const n = this.steps.length - 1;
    el.innerHTML = `<div class="cap-step">${SCENARIOS[this.scenario].title} · ${this.i + 1} / ${n}</div><div>${st.text}</div>${st.expect.kind === 'continue' ? '<button class="btn primary" data-act="tut-continue">Continue</button>' : ''}`;
    el.classList.remove('hidden');
    this.fitBoard();
  }
  // keep the island below the caption card
  fitBoard() {
    const el = $('caption'), board = $('board'), r = this.app.renderer;
    if (!el || !board || !r.setInsetTop) return;
    const h = el.classList.contains('hidden') ? 0 : el.getBoundingClientRect().bottom - board.getBoundingClientRect().top + 4;
    r.setInsetTop(Math.max(0, Math.round(h)));
  }

  finish() {
    $('caption').classList.add('hidden'); this.app.renderer.setInsetTop?.(0);
    storage.tutorialDone = true;
    this.app.screens.tutorialDone(this.scenario);
  }

  destroy() { $('caption').classList.add('hidden'); this.app.renderer.setInsetTop?.(0); }

  // Perform the input the current beat asks for (test hook). Resolves when the game is idle again.
  async stepAuto() {
    const st = this.step; if (!st) return false;
    const e = st.expect, c = this.c, idle = () => this.app.whenIdle();
    switch (e.kind) {
      case 'select': c.selectUnit(e.unit); break;
      case 'move': c.selectUnit(e.unit); await c.commitMove(e.unit, e.to); break;
      case 'action':
        if (e.action.t === 'recruit' || e.action.t === 'build') { this.app.hud.buildOpen = true; c.openBuild(e.action.kind); c.tapHex(e.action.at); }
        else if (e.action.t === 'attack') {
          c.selectUnit(e.action.unit);
          const t = c.state.units.find((x) => x.id === e.action.target);
          c.tapHex(t.pos); // opens the combat card
          c.confirmAttack();
        } else { c.selectUnit(e.action.unit); await c.unitAction(e.action.t); }
        break;
      case 'endTurn': await c.requestEndTurn(); break;
      case 'endTurnAttempt': await c.requestEndTurn(); break;
      case 'sheetBack':
        if (document.querySelector('#sheet [data-s="back"]')) document.querySelector('#sheet [data-s="back"]').click();
        else await c.requestEndTurn();
        break;
      case 'undo': c.undo(); break;
      case 'continue': this.notify('continue'); break;
      case 'gauge': this.app.hud.preview(e.round); await new Promise((r) => setTimeout(r, 50)); this.app.hud.preview(null); break;
      default: return false;
    }
    await idle();
    return true;
  }
}
