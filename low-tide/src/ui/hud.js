// DOM HUD: top bar, tide gauge, context bar, action log, banners, phone event ticker.
import * as R from '../rules/index.js';
import { audio } from './audio.js';
import { nameOf } from './controller.js';
import { PAL } from './render.js';

const $ = (id) => document.getElementById(id);
const ARROW = (a, b) => (b == null ? '' : b > a ? ' ↑ ' : b < a ? ' ↓ ' : ' → ');
const CF = R.CONFIG;
const BUILD_CHIPS = [['runner', CF.units.runner.cost], ['warden', CF.units.warden.cost], ['skiff', CF.units.skiff.cost], ['village', CF.buildings.village.cost], ['shipyard', CF.buildings.shipyard.cost]];

// Unit glyphs as inline SVG in the same shapes the board draws (no platform emoji).
export const GLYPH = {
  runner: '<svg class="gl" viewBox="-10 -10 20 20"><path d="M-3.5 -4.5 L1.8 0 L-3.5 4.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.3" cy="0" r="1.5" fill="currentColor"/></svg>',
  warden: '<svg class="gl" viewBox="-10 -10 20 20"><path d="M-4.2 -4.3 H4.2 V0.2 Q3.1 4.1 0 5.4 Q-3.1 4.1 -4.2 0.2 Z" fill="currentColor"/></svg>',
  skiff: '<svg class="gl" viewBox="-10 -10 20 20"><path d="M-7 0.8 Q0 7.5 7 0.8 Z" fill="currentColor"/><path d="M-0.6 -0.4 V-7.5 L5 -0.4 Z" fill="currentColor"/></svg>',
};
const SPEAKER = (muted) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3.5 9h4l5-4v14l-5-4h-4z" fill="currentColor"/>${muted
  ? '<path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
  : '<path d="M15.5 9.2c1.4 1.5 1.4 4.1 0 5.6M18.3 6.6c2.9 3 2.9 7.8 0 10.8" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round"/>'}</svg>`;
const WAVE = '<svg viewBox="0 0 16 10" width="13" height="9" aria-hidden="true"><path d="M1 6 q3.5 -5 7 0 t7 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

// Elevation legend: tint, name, when it floods.
export function legendHtml() {
  const rows = CF.elevNames.map((n, e) => {
    const when = e === 0 ? 'always water' : e === 5 ? 'never floods' : e === 4 ? 'under only at Spring' : `under at ${R.tideName(e)}+`;
    return `<div class="lg-row"><i style="background:${PAL.elev[e]}"></i><b>${n}</b><span>${when}</span></div>`;
  }).join('');
  return `<div class="legend">${rows}</div>`;
}

export class Hud {
  constructor(app) {
    this.app = app; this.buildOpen = false; this.bannerTimer = 0; this.flashTimer = 0;
    this.previewRound = null;
    document.addEventListener('click', (e) => this.onClick(e));
    this.setupGauge();
    audio.onChange(() => this.renderMute());
    this.renderMute();
  }
  get c() { return this.app.controller; }
  get desktop() { return window.matchMedia('(min-width: 900px)').matches; }
  // phone landscape: board left, narrow panel right (style.css uses the same query)
  get sidePanel() { return !this.desktop && window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches; }
  get narrow() { return window.matchMedia('(max-width: 420px)').matches && !this.sidePanel; }

  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.disabled) return;
    audio.unlock();
    const act = b.dataset.act, arg = b.dataset.arg;
    const c = this.c;
    switch (act) {
      case 'mute': audio.toggle(); break;
      case 'menu': this.app.screens.menu(); break;
      case 'build':
        if (c.tutorial && !c.tutorial.allows('openBuild', {})) { c.invalid(); break; }
        if (c.deferIfBusy(() => { this.buildOpen = true; c.buildKind = null; c.sel = { unit: 0, dest: -1 }; c.refresh(); })) break;
        this.buildOpen = !this.buildOpen; c.buildKind = null; c.sel = { unit: 0, dest: -1 }; c.refresh(); break;
      case 'chip': if (arg === 'close') { this.buildOpen = false; c.openBuild(null); this.render(); } else c.openBuild(arg); break;
      case 'undo': c.undo(); break;
      case 'end': c.requestEndTurn(); break;
      case 'uact': c.unitAction(arg); break;
      case 'movehere': if (c.sel.unit && c.sel.dest >= 0) c.commitMove(c.sel.unit, c.sel.dest); break;
      case 'disembark': c.selectUnit(+arg); break;
      case 'deselect': c.deselect(); break;
      case 'ticker': c.summary = ''; this.renderTicker(); this.renderCtx(); break;
      case 'tut-continue': c.tutorial?.notify('continue', {}); break;
      default: return;
    }
    e.preventDefault();
  }

  renderMute() { const b = $('tb-mute'); if (b) { b.innerHTML = SPEAKER(audio.muted); b.setAttribute('aria-label', audio.muted ? 'Sound off — tap to turn on' : 'Sound on — tap to mute'); } }

  render() {
    const c = this.c, s = c.state; if (!s) return;
    const lv = R.level(s), nl = R.nextLevel(s);
    $('tb-round').textContent = `${s.round} / ${s.tide.length}`;
    const tide = $('tb-tide');
    // narrow phones use the gauge's short names so the next tide (above all a Spring) is never cut off
    const tn = (l) => (this.narrow && l === 4 ? 'Spr' : R.tideName(l));
    tide.textContent = nl != null ? `${tn(lv)}${ARROW(lv, nl)}${tn(nl)}` : `${tn(lv)} · final`;
    tide.title = nl != null ? `Tide now ${R.tideName(lv)}, next round ${R.tideName(nl)}` : 'Last round';
    $('tb-shells').textContent = s.shells[0];
    // the next payment (at the start of your next turn, at that round's tide)
    const inc = R.incomeNext(s, 0), incEl = $('tb-income');
    if (!inc) { incEl.innerHTML = ''; incEl.title = 'No more income: last round'; }
    else {
      incEl.innerHTML = `+${inc.total}${inc.flooded ? `<span class="fl">${WAVE}${inc.flooded}</span>` : ''}`;
      incEl.title = `Next turn: capital ${inc.capital}${inc.villages ? ` + ${inc.villages} from Villages` : ''}${inc.flooded ? ` · ${inc.flooded} Village${inc.flooded > 1 ? 's' : ''} flooded, no income` : ''}`;
    }
    $('tb-pips').innerHTML = s.map.beacons.map((b) => `<span class="pip ${s.buildings[b].owner >= 0 ? 'p' + s.buildings[b].owner : ''}"></span>`).join('') + `<b class="pip-n">${R.beaconCount(s).join('–')}</b>`;
    this.renderGauge();
    this.renderCtx();
    this.renderLog();
    this.renderTicker();
    this.markTutorial();
  }

  // ----- gauge -----
  setupGauge() {
    const g = $('gauge');
    const pick = (e) => { const col = e.target.closest('.g-col'); return col ? +col.dataset.round : null; };
    let holding = false;
    g.addEventListener('pointerdown', (e) => { const r = pick(e); if (r == null) return; holding = true; audio.unlock(); g.setPointerCapture?.(e.pointerId); this.preview(r); e.preventDefault(); });
    g.addEventListener('pointermove', (e) => {
      if (holding) { const el = document.elementFromPoint(e.clientX, e.clientY); const col = el && el.closest && el.closest('.g-col'); if (col) this.preview(+col.dataset.round); return; }
      if (e.pointerType === 'mouse') { const r = pick(e); if (r != null) this.preview(r); }
    });
    const end = () => { holding = false; this.preview(null); };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
    g.addEventListener('pointerleave', () => { if (!holding) this.preview(null); });
  }
  preview(round) {
    const s = this.c.state; if (!s) return;
    if (round === this.previewRound) return;
    const was = this.previewRound;
    this.previewRound = round;
    if (round == null && was != null) this.c.tutorial?.notify('gaugeRelease', {});
    const cap = $('preview-cap');
    if (round == null || round > s.tide.length) { this.app.renderer.previewLevel = null; this.app.renderer.previewRound = null; cap.classList.add('hidden'); }
    else {
      const lv = s.tide[round - 1];
      this.app.renderer.previewLevel = lv; this.app.renderer.previewRound = round;
      const cells = R.gridOf(s).cells; const dry = cells.filter((i) => R.landOk(s, i, lv)).length;
      const lost = round > s.round ? s.units.filter((u) => u.owner === 0 && u.type !== 'skiff' && !u.aboard && !R.landOk(s, u.pos, lv)).length : 0;
      cap.textContent = `Round ${round} — ${R.tideName(lv)} · ${dry} dry hexes${lost ? ` · ${lost} of your units would be under water` : ''}`; cap.classList.remove('hidden');
      this.c.tutorial?.notify('gauge', { round });
    }
    this.renderGauge();
    this.markTutorial();
  }
  renderGauge() {
    const s = this.c.state; if (!s) return;
    const desk = this.desktop;
    let html = '<div class="g-wrap">';
    for (let k = 0; k < 10; k++) {
      const r = s.round + k;
      if (r > s.tide.length) { html += '<div class="g-col" style="visibility:hidden"></div>'; continue; }
      const lv = s.tide[r - 1];
      const h = 8 + (lv / 4) * 84;
      const vertical = desk || window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
      const name = lv === 4 && !vertical ? 'Spr' : R.tideName(lv);
      html += `<div class="g-col ${k === 0 ? 'now' : ''} ${lv === 4 ? 'spring' : ''} ${this.previewRound === r ? 'preview' : ''}" data-round="${r}" title="Round ${r}: ${R.tideName(lv)}">
        <div class="g-bar"><div class="g-fill" style="height:${h}%"></div><div class="g-name">${name}</div></div>
        <div class="g-num">${r === s.tide.length ? r + '⚑' : r}</div><div class="g-turns"><i></i><i></i></div></div>`;
    }
    html += '</div>';
    $('gauge').innerHTML = html;
  }

  // ----- context bar -----
  renderCtx() {
    const c = this.c, s = c.state, el = $('ctx');
    if (!s) { el.innerHTML = ''; return; }
    const myTurn = s.turn === 0 && s.winner < 0;
    const idle = myTurn && !c.busy;
    const u = myTurn ? c.selected() : null;
    const desk = this.desktop;
    const n = c.undoStack.length;
    // nothing left to do but end the turn: say so and pulse the button
    const nothing = idle && !c.tutorial && R.legalActions(s).length === 1;
    const endBtn = `<button class="btn primary grow ${nothing ? 'pulse' : ''}" data-act="end" ${myTurn && !(c.busy && c.flow === 'turn') ? '' : 'disabled'}>End Turn</button>`;
    const undoBtn = `<button class="btn" data-act="undo" ${n && myTurn ? '' : 'disabled'} title="Undo the last step (Z)">Undo${n ? ` <small>${n}</small>` : ''}</button>`;
    const buildBtn = `<button class="btn ${this.buildOpen ? 'on' : ''}" data-act="build" ${myTurn ? '' : 'disabled'}>Recruit / Build</button>`;
    const chips = () => '<div class="chips">' + BUILD_CHIPS.map(([k, cost]) => {
      const why = R.buildBlocker(s, 0, k);
      return `<button class="chip ${why ? 'off' : ''} ${c.buildKind === k ? 'on' : ''}" data-act="chip" data-arg="${k}" title="${why || ''}">${nameOf(k)}<small>${cost}</small></button>`;
    }).join('') + (desk ? '' : '<button class="chip close" data-act="chip" data-arg="close" aria-label="Close">✕</button>') + '</div>';
    let html = '';
    if (u) {
      const st = R.CONFIG.units[u.type];
      const left = u.moved || u.done ? 0 : st.move;
      const hp = Array.from({ length: st.hp }, (_, i) => `<i class="${i < u.hp ? '' : 'x'}"></i>`).join('');
      const acts = u.done ? [] : c.cardActions();
      let sub = u.done ? 'Finished this turn' : u.aboard ? 'Aboard — tap a glowing hex to land' : u.moved ? 'Moved — may still act' : `Move ${left}${u.type === 'warden' ? ' · zone of control' : ''}`;
      if (u.type === 'skiff' && R.isBeached(s, u)) sub = 'Beached until the water returns';
      const cargo = u.cargo ? R.unitById(s, u.cargo) : null;
      if (cargo) sub = `Carrying ${nameOf(cargo.type)} (${cargo.hp} HP)${cargo.done || cargo.moved ? '' : ' — it can land'} · ${sub}`;
      else if (u.type === 'skiff' && !u.done) sub += ' · a land unit boards by moving onto it';
      const ghost = c.sel.dest >= 0;
      const boarding = ghost && R.reachable(s, u.id).get(c.sel.dest)?.board;
      const card = `<div class="ucard"><div class="tok p0">${GLYPH[u.type]}</div><div class="utxt"><div class="uname">${nameOf(u.type)}<span class="hp">${hp}</span></div><div class="usub">${sub}</div></div></div>`;
      let btns = '';
      if (cargo && !cargo.done && !cargo.moved) btns += `<button class="btn" data-act="disembark" data-arg="${cargo.id}">Land ${nameOf(cargo.type)}</button>`;
      if (ghost) btns += `<button class="btn primary" data-act="movehere">${boarding ? 'Board Skiff' : u.aboard ? 'Land here' : 'Move here'}</button>`;
      for (const a of acts) btns += `<button class="btn ${a.secondary ? 'sec' : 'coral'} ${a.minor ? 'minor' : ''}" data-act="uact" data-arg="${a.t}" ${a.minor ? 'title="Your capital territory already covers this hex"' : ''}>${a.label}${a.cost ? ` <small>${a.cost}</small>` : ''}</button>`;
      let hint = '';
      const onlyMinor = acts.length && acts.every((a) => a.minor) && !ghost && !(cargo && !cargo.done && !cargo.moved);
      if ((!btns || onlyMinor) && !u.done && !u.moved) hint = `<div class="ctx-msg hint">${desk ? 'Hover a ringed hex, click to move; red ring = attack' : 'Tap a ringed hex to move, a red ring to attack'}</div>`;
      if (desk) {
        html += `<div class="row">${card}<button class="btn icon" data-act="deselect" aria-label="Cancel" title="Cancel (Esc)">✕</button></div>`;
        if (btns || hint) html += `<div class="row wrap">${btns}${hint}</div>`;
        html += chips() + `<div class="row">${undoBtn}${endBtn}</div>`;
      } else {
        html += `<div class="row">${card}${btns}</div>${btns && !onlyMinor ? '' : hint}`;
        html += `<div class="row turnrow"><button class="btn" data-act="deselect">Cancel</button>${undoBtn}${endBtn}</div>`;
      }
    } else if (myTurn && (this.buildOpen || desk)) {
      if (desk) html += `<div class="ctx-msg left">${c.buildKind ? `Click a glowing hex to place the ${nameOf(c.buildKind)}.` : 'Select a unit, or recruit and build:'}</div>` + chips();
      else html += (c.buildKind ? `<div class="ctx-msg">Tap a glowing hex to place the ${nameOf(c.buildKind)}.</div>` : '') + chips();
      html += `<div class="row turnrow">${undoBtn}${endBtn}</div>`;
    } else {
      const waiting = s.winner >= 0 ? 'Match over' : !myTurn ? `Violet is ${c.aiThinking ? 'thinking' : 'moving'}… ${desk ? 'click the board or press Space to skip' : 'tap the board to skip'}` : nothing ? 'Nothing left to do this turn.' : '';
      if (waiting) html += `<div class="ctx-msg">${waiting}</div>`;
      // phone landscape: Violet's summary goes in the side panel, off the board
      if (this.tickerShown() && this.sidePanel) html += `<div class="ctx-ticker"><span>${c.summary}</span><button class="x" data-act="ticker" aria-label="Dismiss">✕</button></div>`;
      html += `<div class="row turnrow">${buildBtn}${undoBtn}${endBtn}</div>`;
    }
    el.innerHTML = html;
  }

  renderLog() {
    const el = $('log'); if (!this.desktop) return;
    const items = this.c.log.slice(-6).reverse();
    let html = '<div class="lt">LOG</div>';
    const info = this.c.lastAI && this.app.debug ? `<div class="lt" style="margin-top:6px">AI: depth ${this.c.lastAI.depth}, ${this.c.lastAI.nodes} evals, ${this.c.lastAI.wall} ms</div>` : '';
    for (const it of items) html += `<div class="li" style="color:${it.who === 0 ? '#B23A27' : it.who === 1 ? '#5A3E9E' : 'inherit'}">${it.text}</div>`;
    el.innerHTML = html + info + '<div class="lt" style="margin-top:8px">HEIGHTS</div>' + legendHtml() + '<div class="lt keys">Keys: Space end turn / skip · Z undo · Esc cancel · 1–5 build · Tab next unit · M mute · H help</div>';
  }

  // phone: one line with what Violet just did (the desktop panel has the log)
  tickerShown() { const c = this.c, s = c.state; return !!(s && !this.desktop && !c.tutorial && c.summary && s.turn === 0 && !c.busy && s.winner < 0); }
  renderTicker() {
    const el = $('ticker');
    const show = this.tickerShown() && !this.sidePanel;
    el.classList.toggle('hidden', !show);
    $('hexinfo').style.bottom = show ? `${el.offsetHeight + 14}px` : '';
    if (show) el.innerHTML = `<span>${this.c.summary}</span><button class="x" data-act="ticker" aria-label="Dismiss">✕</button>`;
  }

  // the control the tutorial is waiting for gets an amber pulse
  markTutorial() {
    for (const x of document.querySelectorAll('.tut-hl')) x.classList.remove('tut-hl');
    const sel = this.c.tutorial?.targetSelector?.();
    if (sel) for (const x of document.querySelectorAll(sel)) x.classList.add('tut-hl');
  }

  banner(text, ms = 1800, cls = '') {
    const b = $('banner'); b.textContent = text; b.className = cls;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => b.classList.add('hidden'), Math.max(ms, 900));
  }
  flash(text) {
    const b = $('hexinfo'); b.textContent = text; b.classList.remove('hidden');
    clearTimeout(this.flashTimer); this.flashTimer = setTimeout(() => { this.flashTimer = 0; b.classList.add('hidden'); }, 1800);
  }
  thinking(on, playing = false) {
    const el = $('thinking');
    const skip = this.desktop ? 'click or Space to skip' : 'tap to skip';
    el.textContent = on ? `Violet is thinking… · ${skip}` : `Violet is moving · ${skip}`;
    el.classList.toggle('hidden', !(on || playing));
    if (this.c.state) this.renderCtx();
  }
  hexInfo(hex, { sticky = false } = {}) {
    const s = this.c.state, b = $('hexinfo');
    if (!s || hex < 0 || (this.c.selected() && !sticky)) { if (!this.flashTimer) b.classList.add('hidden'); return; }
    const e = s.map.elev[hex];
    const parts = [`${R.CONFIG.elevNames[e]} (${e})`];
    const lv = R.level(s);
    if (R.isTower(s, hex)) parts.push('tower: never floods');
    else if (e <= lv) parts.push('underwater');
    else if (e === 5) parts.push('never floods');
    else { const k = R.floodsIn(s, hex); parts.push(`floods at ${R.tideName(e)}${k === Infinity ? ' (not again this match)' : k === 1 ? ' — next round' : ` — in ${k} rounds`}`); }
    const bd = s.buildings[hex]; if (bd) parts.push(`${bd.owner === 0 ? 'Coral ' : bd.owner === 1 ? 'Violet ' : 'Unlit '}${nameOf(bd.type)}`);
    if (s.map.beds.includes(hex)) parts.push(s.bedsEmpty.includes(hex) ? 'shell bed (empty)' : 'shell bed (full)');
    const u = R.unitAt(s, hex); if (u) parts.push(`${u.owner === 0 ? 'Coral' : 'Violet'} ${nameOf(u.type)} ${u.hp} HP`);
    b.textContent = parts.join(' · '); b.classList.remove('hidden');
    clearTimeout(this.flashTimer); this.flashTimer = 0;
  }
}
