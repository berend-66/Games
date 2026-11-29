// Selection state machine, undo stack, turn flow and AI playback.
//
// Every asynchronous flow (own move animation, End Turn, the AI turn) captures the match epoch when it starts
// and stops after every await if the epoch has changed: starting a new match or quitting to the title bumps the
// epoch, so a flow from the old match can never touch the new one.
import * as R from '../rules/index.js';
import { chooseTurn } from '../ai/search.js';
import { PROFILES } from '../ai/profiles.js';
import { tutorialEnemyActions } from '../rules/tutorial.js';
import { audio } from './audio.js';
import { storage } from './storage.js';

const NAMES = { runner: 'Runner', warden: 'Warden', skiff: 'Skiff', village: 'Village', tower: 'Stilt Tower', shipyard: 'Shipyard', beacon: 'Beacon', capital: 'Capital' };
export const nameOf = (k) => NAMES[k] || k;

// Where a hex is, in words: "the Flats, north-east" (the board has no coordinates).
export function placeOf(s, hex) {
  const g = R.gridOf(s), e = s.map.elev[hex];
  const x = Math.sqrt(3) * (g.Q[hex] + g.R_[hex] / 2), y = 1.5 * g.R_[hex];
  const terr = `the ${R.CONFIG.elevNames[e]}`;
  if (Math.hypot(x, y) < 2.2) return `${terr} near the centre`;
  const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  const a = Math.atan2(y, x); const k = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  return `${terr}, ${dirs[k]}`;
}

class AIClient {
  constructor() { this.seq = 0; this.pending = new Map(); this.failed = false; this.worker = null; this.spawn(); }
  spawn() {
    try {
      this.worker = new Worker(new URL('../ai/worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev) => { const p = this.pending.get(ev.data.id); if (!p) return; this.pending.delete(ev.data.id); if (ev.data.error) p.reject(new Error(ev.data.error)); else p.resolve(ev.data.result); };
      this.worker.onerror = (e) => { console.info('Low Tide: AI worker unavailable, using the main thread.', e && e.message); this.failed = true; for (const [, p] of this.pending) p.fallback(); this.pending.clear(); };
    } catch (e) { this.failed = true; this.worker = null; console.info('Low Tide: AI worker unavailable, using the main thread.'); }
  }
  // Drop every outstanding request (new match / quit): a search still running is stopped by replacing the worker.
  reset() {
    if (!this.pending.size) return;
    for (const [, p] of this.pending) p.resolve(null);
    this.pending.clear();
    if (this.worker && !this.failed) { this.worker.terminate(); this.spawn(); }
  }
  choose(state, profile, budget) {
    const local = () => { const b = budget && budget.nodes ? budget : { ms: Math.round(PROFILES[profile].ms / 3) }; return chooseTurn(state, profile, b); };
    if (!this.worker || this.failed) return new Promise((res) => setTimeout(() => res(local()), 30));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, fallback: () => resolve(local()) });
      this.worker.postMessage({ id, state, profile, budget: budget || {} });
    });
  }
}

export class Controller {
  constructor(app) {
    this.app = app; this.r = app.renderer;
    this.state = null; this.undoStack = []; this.busy = false; this.aiThinking = false; this.flow = null;
    this.sel = { unit: 0, dest: -1 }; this.buildKind = null; this.infoHex = -1;
    this.difficulty = 'easy'; this.ai = new AIClient(); this.log = []; this.fast = false;
    this.tutorial = null; this.sheet = null; this.hoverMode = false; this.errors = app.errors;
    this.epoch = 0; this.queued = null; this.summary = ''; this.dateKey = null; this.focus = [];
    this.idleSince = 0; // when the last flow (own move, Violet's turn) ended; input.js uses it for double-tap zoom
    this.animFast = storage.fastAnim; this.autoZoom = storage.autoZoom; this.autoZoomed = false; this.viewKey = '';
  }

  // ---------- lifecycle ----------
  // Cancel whatever the previous match was doing (AI search, playback, queued input).
  cancelFlows() {
    this.epoch++;
    this.ai.reset();
    this.busy = false; this.aiThinking = false; this.flow = null; this.fast = false; this.queued = null;
    this.idleSince = performance.now();
    this.app.hud?.thinking(false);
  }
  newMatch({ seed, mode = 'random', difficulty, state = null, scenario }) {
    this.cancelFlows();
    this.difficulty = difficulty || this.difficulty;
    this.state = state || R.createGame({ seed, mode, scenario });
    this.undoStack = []; this.log = []; this.summary = ''; this.focus = [];
    this.autoZoomed = false; this.viewKey = ''; this.r.viewAnim = null;
    this.clearSel(); this.r.clearAnim(); this.r.setState(this.state, true);
    this.addLog(state ? `Round ${this.state.round} — match resumed.` : `Round 1 — ${R.tideName(R.level(this.state))}. Coral to move.`);
    audio.setTide(R.level(this.state));
    this.refresh();
    // a match saved during Violet's turn continues with Violet
    if (this.state.turn === 1 && this.state.winner < 0) this.runOpponent();
  }
  get human() { return 0; }
  isHumanTurn() { return this.state && this.state.turn === 0 && this.state.winner < 0 && !this.busy; }

  // ---------- selection ----------
  clearSel() {
    const wasWarn = this.sheet && this.sheet.kind === 'warn';
    this.sel = { unit: 0, dest: -1 }; this.buildKind = null; this.app.hideSheet?.(); this.sheet = null; this.focus = [];
    // any way of closing the End Turn warning counts as "Go back" (the tutorial waits for it)
    if (wasWarn) this.tutorial?.notify('sheetBack', {});
  }
  selected() { return this.sel.unit ? R.unitById(this.state, this.sel.unit) : null; }

  gate(kind, payload) { return !this.tutorial || this.tutorial.allows(kind, payload); }

  selectUnit(id) {
    const u = R.unitById(this.state, id);
    if (!u) return;
    if (!this.gate('select', { unit: id })) return this.invalid();
    this.sel = { unit: id, dest: -1 }; this.buildKind = null; this.infoHex = -1;
    audio.play('select'); this.tutorial?.notify('select', { unit: id }); this.app.coach?.notify('select');
    this.refresh();
  }
  // Deselect on request (tap elsewhere, Cancel, Esc). The tutorial keeps its unit selected during a move beat.
  deselect() {
    if (this.sel.unit && !this.gate('deselect', { unit: this.sel.unit })) { this.invalid(); return false; }
    this.clearSel(); this.refresh(); return true;
  }

  invalid(msg) { audio.play('invalid'); if (msg) this.app.hud.flash(msg); this.tutorial?.nudge(); }

  // attack hex choice: from current hex if adjacent, else best reachable stop next to the target
  attackFrom(u, target, reach) {
    const g = R.gridOf(this.state);
    if (!u.aboard && g.nb[u.pos].includes(target.pos)) return { hex: u.pos, move: false };
    if (u.moved || !reach) return null;
    let best = null, bestScore = -1e9;
    const nl = R.nextLevel(this.state) ?? R.level(this.state);
    for (const [h, info] of reach) {
      if (!info.stop || info.board || !g.nb[h].includes(target.pos)) continue;
      let sc = this.state.map.elev[h] * 2 + (R.landOk(this.state, h, nl) || u.type === 'skiff' ? 10 : 0) - info.cost * 0.1;
      if (h === this.sel.dest) sc += 100;
      if (sc > bestScore) { bestScore = sc; best = h; }
    }
    return best == null ? null : { hex: best, move: true };
  }

  overlayFor() {
    const s = this.state, ov = this.r.emptyOverlay();
    if (!s) return ov;
    ov.info = this.infoHex;
    ov.focus = this.focus;
    const u = this.selected();
    if (u && s.winner < 0) {
      ov.selected = u.aboard ? u.aboard : u.id;
      const reach = R.reachable(s, u.id);
      const nl = R.nextLevel(s);
      ov.reach = new Map();
      const land = u.type !== 'skiff';
      for (const [h, info] of reach) if (info.stop) ov.reach.set(h, { safe: nl === null || !land || info.board || R.landOk(s, h, nl), floodsIn: land && !info.board ? R.floodsIn(s, h) : null, board: !!info.board });
      if (land && !u.moved && !u.done && !u.aboard) ov.reach.set(u.pos, { safe: nl === null || R.landOk(s, u.pos, nl), floodsIn: R.floodsIn(s, u.pos), here: true });
      const att = new Set();
      if (!u.done && !u.aboard) for (const e of R.attackTargets(s, u.id)) att.add(e.pos);
      if (!u.done && !u.moved && !(u.aboard)) {
        const g = R.gridOf(s);
        for (const [h, info] of reach) if (info.stop && !info.board) for (const n of g.nb[h]) { const e = R.unitAt(s, n); if (e && e.owner !== u.owner) att.add(n); }
      }
      if (u.aboard && !u.moved && !u.done) {
        const g = R.gridOf(s);
        for (const [h] of reach) for (const n of g.nb[h]) { const e = R.unitAt(s, n); if (e && e.owner !== u.owner) att.add(n); }
      }
      ov.attack = [...att];
      if (this.sel.dest >= 0) { ov.ghost = { unitId: ov.selected, hex: this.sel.dest }; ov.path = R.pathTo(s, u.id, this.sel.dest, reach); }
      if (u.type !== 'skiff' && s.buildings[u.pos]?.type === 'tower') ov.territory = { [u.owner]: R.territory(s, u.owner) };
    }
    if (this.buildKind) {
      ov.spots = this.spotsFor(this.buildKind);
      ov.territory = { 0: R.territory(s, 0) };
    }
    if (this.tutorial) { const t = this.tutorial.overlay(); ov.highlight = t.highlight; ov.dim = t.dim; }
    return ov;
  }
  spotsFor(kind) {
    const s = this.state;
    if (R.buildBlocker(s, 0, kind)) return [];
    return R.CONFIG.units[kind] ? R.recruitSpots(s, 0, kind) : R.buildSpots(s, 0, kind);
  }

  // Phone auto-zoom: small hexes zoom in on the selected unit's reach (and back out when it is let go), unless
  // the player has zoomed by hand. Off on desktop and when the hexes are already large.
  autoView() {
    const r = this.r, u = this.state && this.state.winner < 0 && this.state.turn === 0 ? this.selected() : null;
    const on = this.autoZoom && !this.app.hud.desktop && r.base < 22 && r.mode === 'match';
    const key = u ? `${u.id}:${u.pos}:${u.moved}:${u.done}` : '';
    if (key === this.viewKey) return;
    this.viewKey = key;
    if (r.zoom !== 1 && !this.autoZoomed && !r.viewAnim) return; // the player's own zoom wins
    if (!on || !u || u.done) { if (this.autoZoomed) { this.autoZoomed = false; r.unfocus(); } return; }
    const hx = new Set([u.pos]);
    for (const [h, info] of R.reachable(this.state, u.id)) if (info.stop) hx.add(h);
    const g = R.gridOf(this.state);
    for (const h of [...hx]) for (const n of g.nb[h]) { const e = R.unitAt(this.state, n); if (e && e.owner !== u.owner) hx.add(n); }
    if (this.tutorial) for (const h of this.tutorial.step?.hex || []) hx.add(h);
    if (hx.size < 2) { if (this.autoZoomed) { this.autoZoomed = false; r.unfocus(); } return; }
    if (r.focusOn([...hx])) this.autoZoomed = true;
    else if (this.autoZoomed) { this.autoZoomed = false; r.unfocus(); }
  }
  setAutoZoom(v) { this.autoZoom = !!v; storage.autoZoom = this.autoZoom; this.viewKey = null; if (!v && this.autoZoomed) { this.autoZoomed = false; this.r.unfocus(); } }
  // the player zoomed or panned by hand
  userView() { this.autoZoomed = false; this.r.viewAnim = null; }

  refresh() {
    if (!this.state) return;
    this.autoView();
    this.r.ov = this.overlayFor();
    this.r.doomedInfo = this.state.winner < 0 ? [...R.doomedUnits(this.state, 0), ...R.doomedUnits(this.state, 1)] : [];
    this.app.hud.render();
  }

  // ---------- animation control ----------
  // Finish the running animation at once (tap during playback, Space, or any input during an own move).
  skipAnim() {
    if (!this.busy) return;
    this.fast = true;
    const r = this.r;
    r.tweens.clear(); r.fx = r.fx.filter((f) => f.kind === 'float');
    if (r.LdAnim) { r.Ld = r.LdAnim.to; r.LdAnim = null; }
  }
  // Input that arrives while an own move is animating is applied right after it (one slot, latest wins).
  deferIfBusy(fn) {
    if (!this.busy) return false;
    if (this.flow === 'act') { this.skipAnim(); this.queued = fn; } else this.skipAnim();
    return true;
  }
  sleep(ms, ep) {
    if (this.r.speed === 0 || this.fast || ms <= 0) return Promise.resolve();
    const dur = this.animFast ? ms * 0.5 : ms;
    return new Promise((res) => {
      const t0 = performance.now();
      const tick = () => { if (this.fast || ep !== this.epoch || performance.now() - t0 >= dur) res(); else setTimeout(tick, 25); };
      setTimeout(tick, Math.min(25, dur));
    });
  }
  setFastAnim(v) { this.animFast = !!v; storage.fastAnim = this.animFast; this.r.speedMul = this.animFast ? 2 : 1; }

  // ---------- input ----------
  tapHex(hex, { hover = false } = {}) {
    const s = this.state;
    if (!s) return;
    if (this.busy) { if (!hover) this.deferIfBusy(() => this.tapHex(hex)); return; }
    this.app.coach?.notify('tap');
    if (hex < 0) { if (!hover) { if (this.sel.unit || this.buildKind) this.deselect(); else this.clearSel(); this.infoHex = -1; this.app.hud.hexInfo(-1); this.refresh(); } return; }
    if (s.winner >= 0 || s.turn !== 0) { this.showInfo(hex); return; }
    if (this.buildKind) {
      const spots = this.spotsFor(this.buildKind);
      if (spots.includes(hex)) {
        const isUnit = !!R.CONFIG.units[this.buildKind];
        const a = isUnit ? { t: 'recruit', kind: this.buildKind, at: hex } : { t: 'build', kind: this.buildKind, at: hex };
        this.buildKind = null; this.app.hud.buildOpen = false; this.act(a); return;
      }
      this.buildKind = null; this.refresh(); return;
    }
    const u = this.selected();
    const there = R.unitAt(s, hex);
    if (u) {
      const reach = R.reachable(s, u.id);
      const info = reach.get(hex);
      // enemy target?
      if (there && there.owner !== u.owner && !u.done && !u.aboard) {
        const from = this.attackFrom(u, there, reach);
        if (from) { this.showCombat(u, there, from); return; }
      }
      if (there && there.owner !== u.owner && u.aboard && !u.moved) {
        const from = this.attackFrom(u, there, reach);
        if (from) { this.showCombat(u, there, from); return; }
      }
      if (info && info.stop) {
        if (this.sel.dest === hex) { this.commitMove(u.id, hex); return; }
        if (!this.gate('dest', { unit: u.id, to: hex })) return this.invalid();
        this.sel.dest = hex; this.app.hideSheet(); this.sheet = null; audio.play('click'); this.refresh(); return;
      }
      if (there && there.owner === 0 && there.id !== u.id) { this.selectUnit(there.id); return; }
      if (there && there.id === u.id) {
        if (there.cargo) { const c = R.unitById(s, there.cargo); if (c && !c.moved && !c.done) { this.selectUnit(c.id); return; } }
        this.deselect(); return;
      }
      if (hex === u.pos && u.aboard) { this.deselect(); return; }
      if (!this.deselect()) return;
      this.showInfo(hex); return;
    }
    if (there && there.owner === 0) {
      // the tutorial's beat is about a passenger: tapping its Skiff picks the passenger
      if (this.tutorial && there.cargo && this.tutorial.beatUnit() === there.cargo) { this.selectUnit(there.cargo); return; }
      // a finished unit (or a finished Skiff and passenger) still shows its card
      this.selectUnit(there.id); return;
    }
    this.showInfo(this.infoHex === hex ? -1 : hex);
  }
  // Tap on terrain or an enemy: the info chip (touch has no hover).
  showInfo(hex) { this.infoHex = hex; this.app.hud.hexInfo(hex, { sticky: true }); this.refresh(); }

  hover(hex) {
    // desktop: hovering a reachable hex previews the move; a click then commits in one step
    const u = this.selected(); if (!u || this.busy || this.buildKind) { if (this.r.ov.hoverHex !== hex) { this.r.ov.hoverHex = hex; this.app.hud.hexInfo(hex); } return; }
    const info = R.reachable(this.state, u.id).get(hex);
    const prev = this.sel.dest;
    if (info && info.stop && this.gate('dest', { unit: u.id, to: hex })) this.sel.dest = hex;
    else if (!this.sheet) this.sel.dest = -1;
    if (prev !== this.sel.dest) this.refresh();
    this.r.ov.hoverHex = hex; this.app.hud.hexInfo(hex);
  }

  showCombat(u, target, from) {
    const s = this.state;
    const pv = R.previewAttack(s, u.id, target.id, from.hex);
    if (from.move) { this.sel.dest = from.hex; this.refresh(); }
    this.sheet = { kind: 'combat', unit: u.id, target: target.id, from };
    this.app.showCombat(u, target, pv, from, () => this.confirmAttack(), () => { this.sheet = null; this.app.hideSheet(); this.refresh(); });
  }
  confirmAttack() {
    const sh = this.sheet; if (!sh) return;
    this.sheet = null; this.app.hideSheet();
    const acts = [];
    if (sh.from.move) acts.push({ t: 'move', unit: sh.unit, to: sh.from.hex });
    acts.push({ t: 'attack', unit: sh.unit, target: sh.target });
    this.actSeq(acts);
  }

  commitMove(unitId, to) {
    if (this.deferIfBusy(() => this.commitMove(unitId, to))) return;
    if (!this.gate('move', { unit: unitId, to })) return this.invalid();
    this.act({ t: 'move', unit: unitId, to });
  }

  // unit card buttons (seize/harvest/tower), optionally preceded by the pending move
  unitAction(t) {
    if (this.deferIfBusy(() => this.unitAction(t))) return;
    const u = this.selected(); if (!u) return;
    const acts = [];
    if (this.sel.dest >= 0) {
      const mv = { t: 'move', unit: u.id, to: this.sel.dest };
      const after = R.applyAction(this.state, mv).state;
      if (R.isLegal(after, { t, unit: u.id })) acts.push(mv);
    }
    acts.push({ t, unit: u.id });
    this.actSeq(acts);
  }
  cardActions() {
    // which of seize/harvest/tower apply (at the pending destination if set)
    const u = this.selected(); if (!u || u.aboard) return [];
    let s = this.state, pre = false;
    if (this.sel.dest >= 0) { try { s = R.applyAction(s, { t: 'move', unit: u.id, to: this.sel.dest }).state; pre = true; } catch { s = this.state; } }
    const uu = R.unitById(s, u.id); if (!uu) return [];
    const out = [];
    if (R.canSeize(s, uu)) out.push({ t: 'seize', label: pre ? 'Move + Seize' : 'Seize' });
    if (R.canHarvest(s, uu)) out.push({ t: 'harvest', label: pre ? 'Move + Harvest' : `Harvest +${R.CONFIG.bedYield}` });
    if (R.canTower(s, uu)) {
      // inside your capital's territory a tower adds little (the hex is already yours): demoted to a small button
      const home = !this.tutorial && R.gridOf(s).dist(uu.pos, s.map.caps[0]) <= R.CONFIG.territoryCapital;
      out.push({ t: 'tower', label: home ? 'Tower' : pre ? 'Move + Tower' : 'Raise Tower', cost: R.CONFIG.buildings.tower.cost, secondary: true, minor: home });
    }
    return out;
  }

  openBuild(kind) {
    if (this.deferIfBusy(() => this.openBuild(kind))) return;
    if (this.state.turn !== 0 || this.state.winner >= 0) return;
    if (kind == null) { this.buildKind = null; this.refresh(); return; }
    const why = R.buildBlocker(this.state, 0, kind);
    if (why) { this.invalid(why); return; }
    if (!this.gate('build', { kind })) return this.invalid();
    this.sel = { unit: 0, dest: -1 }; this.buildKind = kind; audio.play('click');
    this.refresh();
  }

  async act(a) { return this.actSeq([a]); }
  async actSeq(acts) {
    if (this.busy) { this.deferIfBusy(() => this.actSeq(acts)); return []; }
    if (!this.state || this.state.turn !== 0) return [];
    for (const a of acts) if (a.t !== 'move' && !this.gate('action', a)) return this.invalid();
    const before = this.state;
    let s = this.state; const all = [];
    try {
      for (const a of acts) { const r = R.applyAction(s, a); s = r.state; all.push(...r.events); }
    } catch (e) { this.invalid('Not allowed'); return []; }
    const ep = this.epoch;
    this.undoStack.push(before);
    this.state = s;
    const keep = acts[acts.length - 1];
    const unitId = keep.unit;
    this.sel = { unit: 0, dest: -1 };
    const u = unitId ? R.unitById(s, unitId) : null;
    if (u && !u.done && u.owner === 0) this.sel.unit = u.id;
    this.busy = true; this.flow = 'act'; this.fast = false;
    this.r.setState(s);
    this.refresh();
    await this.play(all, ep);
    if (ep !== this.epoch) return [];
    this.busy = false; this.flow = null; this.fast = false; this.idleSince = performance.now();
    // a unit with nothing left to do is let go, so the next tap is free
    if (this.sel.unit && !this.tutorial) { const su = this.selected(); if (su && su.moved && !this.cardActions().length && !R.attackTargets(this.state, su.id).length) this.sel.unit = 0; }
    for (const a of acts) this.tutorial?.notify(a.t === 'move' ? 'move' : 'action', a);
    this.app.coach?.notify('act');
    this.app.save?.();
    this.refresh();
    const q = this.queued; this.queued = null;
    if (q) q();
    return all;
  }

  undo() {
    if (this.deferIfBusy(() => this.undo())) return false;
    if (!this.state || !this.undoStack.length || this.state.turn !== 0) { this.invalid(); return false; }
    if (!this.gate('undo', {})) { this.invalid(); return false; }
    this.state = this.undoStack.pop();
    this.r.clearAnim(); this.r.setState(this.state);
    this.clearSel(); audio.play('click'); this.addLog('Undo');
    this.tutorial?.notify('undo', {});
    this.app.save?.();
    this.refresh();
    return true;
  }

  // ---------- turn flow ----------
  // What ending the turn now would cost: units that drown at the next tide step, and an empty capital that an
  // enemy Warden could walk into.
  endTurnWarnings() {
    const s = this.state;
    return { doomed: R.doomedUnits(s, 0), threats: R.capitalThreats(s, 0) };
  }
  requestEndTurn({ force = false } = {}) {
    if (this.busy) { if (this.flow === 'act') this.deferIfBusy(() => this.requestEndTurn({ force })); else this.skipAnim(); return Promise.resolve(false); }
    if (!this.state || this.state.turn !== 0 || this.state.winner >= 0) return Promise.resolve(false);
    if (!this.gate('endTurn', { force })) { this.invalid(); return Promise.resolve(false); }
    const w = this.endTurnWarnings();
    if ((w.doomed.length || w.threats.length) && !force) {
      this.tutorial?.notify('endTurnAttempt', {});
      this.sel = { unit: 0, dest: -1 }; this.buildKind = null;
      this.sheet = { kind: 'warn' };
      this.focus = [...w.doomed.map((d) => d.hex), ...w.threats.map((t) => t.hex)];
      this.r.ensureVisible?.(this.focus);
      this.app.showWarnSheet(w, {
        back: () => { this.clearSel(); this.refresh(); },
        go: () => { this.sheet = null; this.focus = []; this.app.hideSheet(); this.endTurnFlow(); },
        pick: (id) => { this.clearSel(); const u = R.unitById(this.state, id); if (u && u.owner === 0 && !u.done) this.selectUnit(id); else this.refresh(); },
      });
      this.refresh();
      return Promise.resolve(false);
    }
    return this.endTurnFlow();
  }

  async endTurnFlow() {
    if (this.busy || !this.state || this.state.turn !== 0) return false;
    const ep = this.epoch;
    this.clearSel(); this.undoStack = []; this.busy = true; this.flow = 'turn'; this.fast = false; this.queued = null;
    const r1 = R.applyAction(this.state, { t: 'endTurn' });
    this.state = r1.state; this.r.setState(this.state); this.app.save?.(); this.refresh();
    await this.play(r1.events, ep);
    if (ep !== this.epoch) return false;
    return this.runOpponent(ep);
  }
  // Violet's turn(s) until it is Coral's turn again or the match ends.
  async runOpponent(ep = this.epoch) {
    this.busy = true; this.flow = 'turn';
    if (this.state.winner < 0 && this.state.turn === 1) { await this.aiTurn(ep); if (ep !== this.epoch) return false; }
    this.busy = false; this.flow = null; this.fast = false; this.aiThinking = false; this.idleSince = performance.now();
    this.app.hud.thinking(false);
    this.tutorial?.notify('endTurn', {});
    this.app.coach?.notify('turn');
    this.app.save?.();
    this.refresh();
    if (this.state.winner >= 0) this.app.gameOver(this.state);
    return true;
  }

  async aiTurn(ep) {
    let actions;
    const tally = { moved: 0, attacks: 0, kills: [], seized: [], recruited: [], built: [], harvested: 0 };
    if (this.tutorial) actions = tutorialEnemyActions(this.state);
    else {
      this.aiThinking = true; this.app.hud.thinking(true);
      const t0 = performance.now();
      let res = null;
      try { res = await this.ai.choose(this.state, this.difficulty, this.aiBudget); } catch (e) { if (ep === this.epoch) this.errors.push(String(e)); }
      if (ep !== this.epoch) return;
      this.aiThinking = false; this.app.hud.thinking(false, true);
      if (!res) { this.errors.push('AI returned no plan'); res = { actions: [] }; }
      actions = res.actions; this.lastAI = { ...res, wall: Math.round(performance.now() - t0) };
    }
    for (const a of actions) {
      let r;
      try { r = R.applyAction(this.state, a); } catch (e) {
        this.errors.push('AI illegal ' + JSON.stringify(a));
        if (window.__game && window.__game.strict) throw e; // test builds: an illegal AI action is a hard failure
        break;
      }
      for (const e of r.events) {
        if (e.type === 'moved') tally.moved++;
        else if (e.type === 'attacked') { tally.attacks++; if (e.killed) { const t = R.unitById(this.state, e.target); if (t) tally.kills.push(t.type); } }
        else if (e.type === 'seized') tally.seized.push(e.building);
        else if (e.type === 'recruited') tally.recruited.push(e.kind);
        else if (e.type === 'built') tally.built.push(e.kind);
        else if (e.type === 'harvested') tally.harvested++;
      }
      this.state = r.state; this.r.setState(this.state); this.refresh();
      await this.play(r.events, ep);
      if (ep !== this.epoch) return;
    }
    if (ep !== this.epoch) return;
    const r2 = R.applyAction(this.state, { t: 'endTurn' });
    const drowned = r2.events.filter((e) => e.type === 'drowned');
    this.state = r2.state; this.r.setState(this.state); this.refresh();
    this.summary = this.summarise(tally, drowned);
    await this.play(r2.events, ep);
  }
  summarise(t, drowned) {
    const parts = [];
    const list = (xs) => { const c = {}; for (const x of xs) c[x] = (c[x] || 0) + 1; return Object.entries(c).map(([k, n]) => `${n > 1 ? n + ' ' : ''}${nameOf(k)}${n > 1 ? 's' : ''}`).join(', '); };
    if (t.seized.length) parts.push('seized ' + list(t.seized));
    if (t.kills.length) parts.push('destroyed your ' + list(t.kills));
    else if (t.attacks) parts.push(`${t.attacks} attack${t.attacks > 1 ? 's' : ''}`);
    if (t.recruited.length) parts.push('recruited ' + list(t.recruited));
    if (t.built.length) parts.push('built ' + list(t.built));
    if (t.harvested) parts.push('harvested');
    if (t.moved) parts.push(`${t.moved} move${t.moved > 1 ? 's' : ''}`);
    let txt = 'Violet: ' + (parts.length ? parts.join(' · ') : 'passed');
    const mine = drowned.filter((d) => d.owner === 0), theirs = drowned.filter((d) => d.owner === 1);
    if (mine.length) txt += ` — tide took your ${list(mine.map((d) => d.unitType))}`;
    if (theirs.length) txt += ` — tide took Violet's ${list(theirs.map((d) => d.unitType))}`;
    return txt;
  }

  // Synchronous AI plan for the side to move (test hook). apply=false only returns it. Otherwise the plan is
  // applied and that side's turn ended; when that hands the turn to Violet, Violet's normal turn runs next.
  aiMoveSync({ nodeBudget = 20000, profile, apply = true } = {}) {
    if (!this.state || this.state.winner >= 0 || this.busy) return { actions: [], depth: 0, nodes: 0 };
    const prof = profile || this.difficulty;
    const res = chooseTurn(this.state, prof, { nodes: nodeBudget });
    if (!apply) return res;
    for (const a of res.actions) this.state = R.applyAction(this.state, a).state;
    this.state = R.applyAction(this.state, { t: 'endTurn' }).state;
    this.undoStack = []; this.clearSel(); this.r.clearAnim(); this.r.setState(this.state, true); this.refresh();
    this.app.save?.();
    if (this.state.winner >= 0) this.app.gameOver(this.state);
    else if (this.state.turn === 1) this.runOpponent();
    return res;
  }

  // Coral gives up (menu): Violet wins.
  resign() {
    if (!this.state || this.state.winner >= 0 || this.tutorial) return;
    this.cancelFlows();
    const s = R.cloneState(this.state); s.winner = 1; s.winReason = 'resign';
    this.state = s; this.clearSel(); this.r.setState(s); this.refresh();
    this.app.gameOver(s);
  }

  // ---------- event playback ----------
  addLog(text, who) { this.log.push({ text, who, round: this.state ? this.state.round : 0 }); if (this.log.length > 40) this.log.shift(); }

  async play(events, ep = this.epoch) {
    const r = this.r, s = this.state;
    const instant = r.speed === 0;
    const w = (ms) => this.sleep(ms, ep);
    const unitName = (id) => { const u = R.unitById(s, id); return u ? nameOf(u.type) : 'unit'; };
    const who = (o) => (o === 0 ? 'Coral' : 'Violet');
    for (let k = 0; k < events.length; k++) {
      if (ep !== this.epoch) return;
      const e = events[k];
      switch (e.type) {
        case 'moved': {
          const d = this.fast ? 0 : r.tweenMove(e.unit, e.path, e.owner);
          if (!instant && !this.fast) for (let i = 1; i < (e.path || []).length; i++) audio.play('step', i - 1);
          if (e.owner === 1) this.addLog(`Violet ${unitName(e.unit)} moves`, 1);
          await w(d + 40);
          break;
        }
        case 'boarded': this.addLog(`${unitName(e.unit)} boards a Skiff`, null); break;
        case 'attacked': {
          audio.play('attack');
          r.addFx({ kind: 'hit', hex: e.hex, dur: 350 });
          r.addFx({ kind: 'float', hex: e.hex, text: '-' + e.damage, color: '#FFD0C8', dur: 900 });
          if (e.counter) r.addFx({ kind: 'float', hex: e.from, text: '-' + e.counter, color: '#FFD0C8', dur: 900, delay: 200 });
          const a = R.unitById(s, e.unit); const ownerA = a ? a.owner : (s.turn);
          this.addLog(`${who(ownerA)} attack: ${e.damage} damage${e.killed ? ', destroyed' : ''}${e.counter ? `, counter ${e.counter}` : ''}`, ownerA);
          await w(320);
          break;
        }
        case 'died':
          r.addFx({ kind: 'die', hex: e.hex, unitType: e.unitType, owner: e.owner, dur: 550 });
          audio.play('lost'); await w(200); break;
        case 'seized':
          r.addFx({ kind: 'ring', hex: e.hex, color: e.owner === 0 ? '#E8563F' : '#6C4FB3', dur: 700 });
          audio.play(e.building === 'beacon' ? 'seize' : 'build');
          this.addLog(`${who(e.owner)} seizes a ${nameOf(e.building)}`, e.owner);
          await w(300); break;
        case 'harvested':
          r.addFx({ kind: 'float', hex: e.hex, text: '+' + e.amount, color: '#FFE08A', dur: 900 });
          audio.play('harvest'); this.addLog(`${who(e.player)} harvests ${e.amount} shells`, e.player); await w(250); break;
        case 'built': case 'recruited':
          r.addFx({ kind: 'ring', hex: e.hex, color: '#ffffff', dur: 600 });
          audio.play('build'); this.addLog(`${who(e.owner)} ${e.type === 'built' ? 'builds' : 'recruits'} a ${nameOf(e.kind)}`, e.owner); await w(220); break;
        case 'militia':
          r.addFx({ kind: 'float', hex: e.hex, text: '-' + e.damage, color: '#FFD0C8', dur: 900 });
          this.addLog(`Militia strikes the invader for ${e.damage}`, null); await w(300); break;
        case 'healed':
          r.addFx({ kind: 'float', hex: e.hex, text: '+' + e.amount, color: '#C8F2C0', dur: 900 });
          break;
        case 'tide': {
          const drowned = events.filter((x) => x.type === 'drowned');
          const up = e.to > e.from, name = R.tideName(e.to);
          let text = e.to === e.from ? `Tide holds at ${name}` : up ? `Tide rises to ${name}` : `Tide falls to ${name}`;
          if (up && e.flooded) text += ` — ${e.flooded} hex${e.flooded === 1 ? '' : 'es'} flood`;
          if (!up && e.surfaced) text += ` — ${e.surfaced} hex${e.surfaced === 1 ? '' : 'es'} surface`;
          const lost = drowned.map((d) => `${d.owner === 0 ? 'your' : 'Violet'} ${nameOf(d.unitType)}`);
          const full = text + (lost.length ? ` · ${lost.join(', ')} lost` : '');
          this.app.hud.banner(full, instant || this.fast ? 0 : 1900, lost.length ? 'bad' : '');
          this.addLog(`Round ${e.round}: ${full}`, null);
          audio.setTide(e.to);
          if (e.to !== e.from) audio.play(up ? 'tideUp' : 'tideDown', e.to === 4);
          drowned.forEach((d, i) => r.addFx({ kind: 'sink', hex: d.hex, unitType: d.unitType, owner: d.owner, dur: 900, delay: 1000 + i * 300 }));
          const dur = this.fast ? 0 : r.setLevelAnimated(e.from, e.to);
          if (this.fast) { r.Ld = e.to; r.LdAnim = null; }
          await w(dur + (drowned.length ? 300 * drowned.length + 600 : 0));
          break;
        }
        case 'drowned':
          audio.play('drown');
          this.addLog(`${who(e.owner)} ${nameOf(e.unitType)} drowned`, e.owner);
          break;
        case 'turnStart':
          if (e.player === 0) this.addLog(`Round ${e.round} — your turn`, 0);
          break;
        case 'gameOver': break;
      }
    }
    if (ep !== this.epoch) return;
    if (r.speed !== 0) r.Ld = r.LdAnim ? r.Ld : R.level(this.state);
  }
}
