// Boot, screen router, input, game loop and window.__game test hooks.
import * as R from '../rules/index.js';
import { chooseTurn } from '../ai/search.js';
import { Renderer } from './render.js';
import { Controller } from './controller.js';
import { Hud } from './hud.js';
import { Screens } from './screens.js';
import { TutorialDriver } from './tutorial.js';
import { Coach } from './coach.js';
import { audio } from './audio.js';
import { storage, validDifficulty } from './storage.js';
import { PROFILES } from '../ai/profiles.js';

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message || e)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason && e.reason.stack || e.reason)));

const canvas = document.getElementById('cv');
const app = { errors };
app.renderer = new Renderer(canvas);
app.controller = new Controller(app);
app.hud = new Hud(app);
app.screens = new Screens(app);
app.coach = new Coach(app);
app.dateKey = () => new Date().toISOString().slice(0, 10);
app.dailySeed = () => R.dailySeed(new Date());
app.randomSeed = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % 1000000000; };
app.hideSheet = () => app.screens.hideSheet();
app.showCombat = (...a) => app.screens.combat(...a);
app.debug = new URLSearchParams(location.search).has('debug');
app.showWarnSheet = (w, h) => app.screens.warn(w, { ...h, go: () => {
  if (app.controller.tutorial && !app.controller.tutorial.allows('endTurn', { force: true })) { app.controller.invalid(); return; }
  h.go();
} });
// Autosave: the match in progress survives a reload or a discarded tab (not the tutorial).
app.save = () => {
  const c = app.controller, s = c.state;
  if (!s || c.tutorial || s.mode === 'tutorial') return;
  if (s.winner >= 0) { storage.clearSave(); return; }
  storage.save = { v: 1, state: s, difficulty: c.difficulty, dateKey: c.dateKey, savedAt: Date.now() };
};
app.whenIdle = async () => { for (let k = 0; k < 4000 && app.controller.busy; k++) await new Promise((r) => setTimeout(r, 10)); };

function enterMatchLayout() {
  document.getElementById('app').classList.remove('title');
  app.renderer.mode = 'match';
  app.screens.hide();
  requestAnimationFrame(() => { app.renderer.resize(); app.controller.refresh(); });
  app.renderer.resize();
}

app.startMatch = ({ seed, mode = 'random', difficulty, resume = null } = {}) => {
  const c = app.controller;
  if (c.tutorial) { c.tutorial.destroy(); c.tutorial = null; }
  clearTimeout(app.endTimer);
  const diff = validDifficulty(difficulty) ? difficulty : storage.difficulty;
  app.hud.buildOpen = false;
  app.hideSheet();
  // the daily result is filed under the day the match started, not the day it ended
  c.dateKey = resume ? resume.dateKey || null : mode === 'daily' ? app.dateKey() : null;
  app.screens.current = 'match';
  c.newMatch({ seed, mode, difficulty: diff, state: resume ? resume.state : null });
  enterMatchLayout();
  c.refresh();
  app.save();
  app.coach.start();
  try { history.replaceState(null, '', `?seed=${seed}&diff=${diff}${mode === 'daily' ? '&daily=1' : ''}${app.debug ? '&debug' : ''}`); } catch { /* file:// */ }
};
// Resume a validated save; if anything still goes wrong, the save is dropped and the title shown.
app.resumeMatch = (sv) => {
  try { app.startMatch({ seed: sv.state.seed, mode: sv.state.mode, difficulty: sv.difficulty, resume: sv }); return true; } catch (err) {
    errors.push('resume failed: ' + String(err && err.message || err));
    storage.clearSave(); app.quitToTitle(); return false;
  }
};
// Start a new match from the title, a URL or the tutorial's last screen. An unfinished save of another match is
// never overwritten silently: the player chooses to continue it or to start the new one.
app.requestMatch = (opts) => {
  const sv = storage.save;
  if (sv && sv.state.winner < 0) {
    if (sv.state.seed === opts.seed && sv.state.mode === opts.mode) return app.resumeMatch(sv);
    app.screens.confirmDiscard(sv, { resume: () => app.resumeMatch(sv), fresh: () => { storage.clearSave(); app.startMatch(opts); } });
    return false;
  }
  app.startMatch(opts); return true;
};
app.startTutorial = (scenario = 'crossing') => {
  const c = app.controller;
  clearTimeout(app.endTimer);
  app.coach.stop();
  app.hud.buildOpen = false;
  app.hideSheet();
  c.dateKey = null;
  c.newMatch({ seed: 1, mode: 'tutorial', difficulty: 'easy', scenario });
  c.tutorial = new TutorialDriver(app);
  app.screens.current = 'tutorial';
  enterMatchLayout();
  c.refresh();
};
app.quitToTitle = () => {
  const c = app.controller;
  clearTimeout(app.endTimer);
  app.coach.stop();
  if (c.tutorial) { c.tutorial.destroy(); c.tutorial = null; }
  c.cancelFlows(); c.clearSel(); c.state = null; app.hideSheet(); app.renderer.clearAnim();
  try { history.replaceState(null, '', location.pathname); } catch { /* file:// */ }
  app.screens.title();
};
app.gameOver = (s) => {
  if (s.mode === 'tutorial') return;
  app.coach.stop();
  storage.clearSave();
  if (s.winner === 0) storage.recordWin();
  if (s.mode === 'daily' && app.controller.dateKey) {
    const outcome = s.winner === 0 ? 'win' : s.winner === 2 ? 'draw' : 'loss';
    const b = R.beaconCount(s);
    storage.setDaily(app.controller.dateKey, { outcome, diff: app.controller.difficulty, diffRank: ['easy', 'medium', 'hard'].indexOf(app.controller.difficulty), reason: s.winReason === 'capital' ? 'capital' : s.winReason === 'resign' ? 'resigned' : `beacons ${b[0]}–${b[1]}` });
  }
  // the end screen follows after a beat, but only if this match is still the one on screen
  const ep = app.controller.epoch;
  clearTimeout(app.endTimer);
  const show = () => { if (app.controller.epoch === ep && app.controller.state === s) app.screens.end(s); };
  if (app.renderer.speed === 0) show(); else app.endTimer = setTimeout(show, 700);
};

// ---------- input on the board ----------
const pointers = new Map();
let gesture = null, lastTap = { t: 0, x: 0, y: 0 };
const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  canvas.setPointerCapture?.(e.pointerId);
  const p = local(e); pointers.set(e.pointerId, p);
  if (pointers.size === 1) gesture = { kind: 'tap', x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), type: e.pointerType };
  else if (pointers.size === 2) { const [a, b] = [...pointers.values()]; gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: app.renderer.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
});
canvas.addEventListener('pointermove', (e) => {
  const p = local(e);
  if (!pointers.has(e.pointerId)) { if (e.pointerType === 'mouse' && app.controller.state && app.renderer.mode === 'match') app.controller.hover(app.renderer.screenToHex(p.x, p.y)); return; }
  const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, p);
  if (!gesture) return;
  if (gesture.kind === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    const target = gesture.z0 * d / Math.max(10, gesture.d0);
    app.controller.userView();
    app.renderer.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / app.renderer.zoom);
  } else if (gesture.kind === 'tap' || gesture.kind === 'pan') {
    if (gesture.kind === 'tap' && Math.hypot(p.x - gesture.x0, p.y - gesture.y0) > 10) gesture.kind = 'pan';
    if (gesture.kind === 'pan') { app.controller.userView(); app.renderer.pan(p.x - prev.x, p.y - prev.y); }
    if (e.pointerType === 'mouse' && app.controller.state) app.controller.hover(app.renderer.screenToHex(p.x, p.y));
  }
});
const endPointer = (e) => {
  const p = local(e);
  pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.kind === 'tap' && pointers.size === 0) {
    const now = performance.now();
    if (app.renderer.mode === 'match' && app.controller.state) {
      const hex = app.renderer.screenToHex(p.x, p.y);
      // double-tap zoom: both taps on the idle board, and not within 600 ms of Violet's turn (or an own move)
      // ending, so taps that were skipping the playback never zoom
      const c = app.controller;
      if (now - lastTap.t < 300 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 20 && gesture.type !== 'mouse' && !c.selected() && !c.busy && lastTap.t - c.idleSince > 600) {
        app.controller.userView();
        app.renderer.zoomAt(p.x, p.y, app.renderer.zoom > 1.5 ? 1 / app.renderer.zoom : 2);
        lastTap = { t: 0, x: 0, y: 0 };
      } else {
        app.controller.tapHex(hex);
        // taps that skip Violet's playback are not the first half of a double-tap zoom
        lastTap = app.controller.busy ? { t: 0, x: 0, y: 0 } : { t: now, x: p.x, y: p.y };
      }
    }
  }
  if (pointers.size === 0) gesture = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); gesture = null; });
canvas.addEventListener('pointerleave', () => { if (app.renderer.ov) app.renderer.ov.hoverHex = -1; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); const p = local(e); app.controller.userView(); app.renderer.zoomAt(p.x, p.y, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  audio.unlock();
  const c = app.controller, inMatch = c.state && (app.screens.current === 'match' || app.screens.current === 'tutorial');
  if (e.key === 'm' || e.key === 'M') { audio.toggle(); return; }
  if (e.key === 'h' || e.key === 'H') { if (app.screens.current === 'howto') app.screens.back(); else if (inMatch || app.screens.current === 'title') app.screens.howto(); return; }
  if (e.key === 'Escape') {
    if (app.screens.current === 'howto') { app.screens.back(); return; }
    if (app.screens.current === 'menu') { app.screens.resume(); return; }
    if (inMatch) { if (c.sel.unit || c.buildKind) c.deselect(); else c.clearSel(); app.hud.buildOpen = false; c.refresh(); }
    return;
  }
  if (!inMatch) return;
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (e.target && e.target.closest && e.target.closest('button') && e.key === 'Enter') return; // the focused button handles it
    if (c.busy && c.flow === 'turn') { c.skipAnim(); return; } // skip Violet's playback
    const sb = document.querySelector('#sheet [data-s="ok"]'); if (sb) sb.click(); else c.requestEndTurn(); return;
  }
  if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); c.undo(); return; }
  if (e.key === 'Tab') {
    e.preventDefault();
    const ready = c.state.units.filter((u) => u.owner === 0 && !u.done && !u.aboard);
    if (!ready.length) return;
    const cur = ready.findIndex((u) => u.id === c.sel.unit);
    c.selectUnit(ready[(cur + 1) % ready.length].id); return;
  }
  const k = ['1', '2', '3', '4', '5'].indexOf(e.key);
  if (k >= 0) { app.hud.buildOpen = true; c.openBuild(['runner', 'warden', 'skiff', 'village', 'shipyard'][k]); }
});
window.addEventListener('resize', () => { app.renderer.resize(); if (app.controller.state) app.hud.render(); });

// ---------- loop ----------
// Full rate while anything moves; about 20 fps for the idle water; nothing while the tab is hidden.
let lastFrame = 0, rafId = 0;
function loop(t) {
  rafId = 0;
  const r = app.renderer;
  const active = r.isAnimating() || gesture || app.hud.previewRound != null;
  if (active || t - lastFrame >= 48) {
    lastFrame = t;
    try { r.frame(t); } catch (err) { if (errors.length < 50) errors.push(String(err.stack || err)); }
  }
  if (!document.hidden) rafId = requestAnimationFrame(loop);
}
rafId = requestAnimationFrame(loop);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { audio.suspend(); app.save(); }
  else { audio.resume(); if (!rafId) rafId = requestAnimationFrame(loop); }
});
window.addEventListener('pagehide', () => app.save());

// ---------- test hooks ----------
const clone = (x) => JSON.parse(JSON.stringify(x));
window.__game = {
  state: () => (app.controller.state ? { ...clone(app.controller.state), screen: app.screens.current, selected: app.controller.sel.unit, aiThinking: app.controller.aiThinking } : { screen: app.screens.current }),
  screen: () => app.screens.current,
  newGame: ({ seed = 1, difficulty = 'easy', mode = 'random', scenario } = {}) => { if (mode === 'tutorial') app.startTutorial(scenario); else app.startMatch({ seed, mode, difficulty }); return true; },
  legal: () => (app.controller.state ? R.legalActions(app.controller.state) : []),
  act: (a) => {
    const c = app.controller;
    if (!c.state || c.state.turn !== 0 || c.busy) throw new Error('not the human turn');
    if (!R.isLegal(c.state, a)) throw new Error('illegal action ' + JSON.stringify(a));
    if (a.t === 'endTurn') { c.requestEndTurn({ force: true }); return []; }
    const r = R.applyAction(c.state, a);
    c.undoStack.push(c.state); c.state = r.state; app.renderer.setState(c.state); c.refresh();
    return r.events;
  },
  preview: (a) => {
    const s = app.controller.state;
    if (a.t === 'attack') return R.previewAttack(s, a.unit, a.target, a.from);
    if (a.t === 'move') { const m = R.reachable(s, a.unit); const i = m.get(a.to); return i ? { ...i, path: R.pathTo(s, a.unit, a.to, m), safe: R.nextLevel(s) == null || R.landOk(s, a.to, R.nextLevel(s)) } : null; }
    return { legal: R.isLegal(s, a) };
  },
  forecast: (n = 1) => R.floodForecast(app.controller.state, n),
  doomed: (p = 0) => R.doomedUnits(app.controller.state, p),
  undo: () => app.controller.undo(),
  endTurn: async ({ force = true } = {}) => { await app.controller.requestEndTurn({ force }); await app.whenIdle(); return clone(app.controller.state); },
  // The AI's plan for the side to move. apply=true (default) plays it and ends that side's turn; if that hands the
  // turn to Violet, Violet's normal (animated, worker) turn follows, so the match never stalls.
  aiMove: ({ nodeBudget = 20000, apply = true } = {}) => { const r = app.controller.aiMoveSync({ nodeBudget, apply }); return { actions: r.actions, depth: r.depth, nodes: r.nodes }; },
  autoplay: async ({ policy = 'easy', maxRounds = 24, nodeBudget = 6000 } = {}) => {
    const c = app.controller;
    while (c.state && c.state.winner < 0 && c.state.round <= maxRounds) {
      const res = chooseTurn(c.state, policy, { nodes: nodeBudget });
      for (const a of res.actions) c.state = R.applyAction(c.state, a).state;
      c.state = R.applyAction(c.state, { t: 'endTurn' }).state;
      if (c.state.turn === 0) await new Promise((r) => setTimeout(r, 0));
    }
    c.undoStack = []; c.clearSel(); app.renderer.clearAnim(); app.renderer.setState(c.state, true); c.refresh();
    if (c.state.winner >= 0) app.gameOver(c.state);
    await new Promise((r) => setTimeout(r, 50));
    return clone(c.state);
  },
  setSpeed: (v) => { app.renderer.speed = v; if (v === 0) app.renderer.clearAnim(); },
  skip: () => app.controller.skipAnim(),
  // an action through the real input path (animation, busy flag, queued input), unlike act()
  input: (a) => { const c = app.controller; if (a.t === 'endTurn') return c.requestEndTurn({ force: true }); return c.actSeq([a]); },
  busy: () => app.controller.busy,
  epoch: () => app.controller.epoch,
  saved: () => storage.save,
  strict: false,
  setAIBudget: (b) => { app.controller.aiBudget = b; },
  lastAI: () => app.controller.lastAI,
  tutorial: { step: () => (app.controller.tutorial ? app.controller.tutorial.stepAuto() : Promise.resolve(false)), index: () => (app.controller.tutorial ? app.controller.tutorial.i : -1), id: () => app.controller.tutorial?.step?.id },
  hexToPixel: (i) => { const p = app.renderer.hexCenter(i); const r = canvas.getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; },
  tap: (i) => app.controller.tapHex(i),
  previewGauge: (round) => app.hud.preview(round),
  load: (st) => { const c = app.controller; c.state = clone(st); c.undoStack = []; c.clearSel(); app.renderer.clearAnim(); app.renderer.setState(c.state, true); c.refresh(); return true; },
  select: (id) => app.controller.selectUnit(id),
  view: () => { const r = app.renderer; return { zoom: r.zoom, panX: r.panX, panY: r.panY, hex: r.s, base: r.base, w: r.w, h: r.h, mode: r.mode, level: r.Ld, insetTop: r.insetTop, animating: !!r.viewAnim, autoZoomed: app.controller.autoZoomed }; },
  setAutoZoom: (v) => app.controller.setAutoZoom(v),
  summary: () => app.controller.summary,
  coach: () => app.coach.current(),
  storage,
  errors,
  profiles: PROFILES,
  rules: R,
};

// ---------- boot ----------
const params = new URLSearchParams(location.search);
app.controller.setFastAnim(storage.fastAnim);
function boot() {
  if (!params.has('seed')) { app.screens.title(); return; }
  // The URL difficulty applies to this match only; it does not change the remembered default.
  const diff = params.get('diff'), seed = +params.get('seed') >>> 0;
  const sv = storage.save;
  // A save of this seed is resumed whatever the URL says: it carries its own mode, difficulty and daily date
  // (a daily started yesterday resumes as yesterday's daily).
  if (sv && sv.state.winner < 0 && sv.state.seed === seed) { app.resumeMatch(sv); return; }
  // daily=1 is honoured only for today's daily seed, so an old bookmark cannot file a result under today
  const mode = params.get('daily') && seed === app.dailySeed() ? 'daily' : 'random';
  app.requestMatch({ seed, mode, difficulty: validDifficulty(diff) ? diff : undefined });
}
try { boot(); } catch (err) { errors.push('boot failed: ' + String(err && err.stack || err)); storage.clearSave(); app.quitToTitle(); }
