// Boot, screen router, frame loop, input, and window.__game.
import { newRun, legalActions, applyAction, snapshot, reachable, VERSION, abandonRun, isPlayableState } from '../rules/engine.js';
import { POLICIES } from '../rules/bots.js';
import { C, REGIONS } from '../rules/constants.js';
import { SPIRIT } from '../rules/spirits.js';
import { BOON } from '../rules/boons.js';
import { recordOf } from '../rules/legacy.js';
import { canStepAt, guttering, currentIntent, intentSight } from '../rules/derive.js';
import { store } from './store.js';
import { anim, tween, effect, later, stepAnim, settle } from './anim.js';
import { initSprites, drawBack, drawVignette, drawLanternGlow, drawFireflies, skyColors, clamp, sprites, hueSprite } from './scene.js';
import { drawWanderer, lanternPoint, drawSpirit, drawShade, drawLandmark, drawFragments, drawGlyph, drawTaleProp } from './actors.js';
import { mapLayout, nodeXY, drawMap } from './mapview.js';
import { renderHud, renderBrightness } from './hud.js';
import { buildSheet, swapDialog, endPanel, journalBody, nodeInfo, spiritCard, turnLine, fateWords } from './sheets.js';
import { forecastShown } from './hud.js';
import { thresholdForecast } from '../rules/forecast.js';
import { revealPreview } from '../rules/sight.js';
import { medalOf, MEDAL_NAMES } from '../rules/score.js';
import { h, clear, icon } from './dom.js';
import { audio } from './audio.js';
import { perf } from './perf.js';
import { pacing, paceFrame, paceQuiet } from './pacing.js';

const $ = (id) => document.getElementById(id);
const OPAQUE_OFF = /[?&]opaque=0/.test(location.search); // for comparisons only
const canvas = $('scene');
// The scene is repainted edge to edge every frame (the sky is opaque), so the canvas is opaque: the browser
// then need not blend it with the page behind it.
const ctx = canvas.getContext('2d', { alpha: !OPAQUE_OFF });
const el = { notices: $('notices'), hud: $('hud'), bright: $('brightness'), sheet: $('sheet'), nodes: $('nodes'), preview: $('preview'), overlay: $('overlay'), journal: $('journal'), coach: $('coach'), toast: $('toast'), column: $('column'), jback: $('jback'), rotate: $('rotate') };
el.sheet.addEventListener('scroll', () => scrollCue(), { passive: true });
el.jback.addEventListener('click', () => { ui.journalOpen = false; render(); });
const STAGE_PHASES = new Set(['gate', 'tale', 'taleResult', 'standoff', 'well', 'shrine', 'spirit', 'waystone', 'ghost', 'threshold']);
const GLOW = [70, 130, 210];
const END_GRACE_MS = 800;
const BANNER_MS = 1700;

let S = null;
let W = 0, H = 0, DPR = 1;
// ?live=1 draws everything the old, direct way (no cached bitmaps): only for checking the two look alike
const LIVE_Q = (location.search.match(/[?&]live=([a-z0-9,]+)/) || [])[1] || '';
const LIVE = LIVE_Q === '1', LIVE_BACK = LIVE || LIVE_Q.includes('back'), LIVE_VIG = LIVE || LIVE_Q.includes('vig');
const settings = store.settings();
anim.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
anim.speed = settings.speed || 1;
audio.setMuted(!!settings.muted);

const vis = { t: 0.32, tTarget: 0.32, tOverride: null, glowR: 130, stage: 0, walkP: 1, walkFrom: null, flare: 0, low: 0, converge: 0, lunge: 0, hit: 0, darkLunge: 0, crack: 0, pulse: 0, banish: null, lanternAt: { x: 0, y: 0 }, shadeAt: { x: 0, y: 0 }, lastTime: 0, region: 0, dawnAt: 0 };
const ui = {
  screen: 'title', bright: 1, selected: null, hover: null, lock: false, lastEvents: [], muted: !!settings.muted,
  notes: store.notes(), journalTab: 'pacts', journalOpen: false, overlay: null, swapping: null, pointer: 'mouse',
  act: (a) => doAct(a),
  setBright(b) { if (ui.bright !== b) { vis.pulse = 1; tween(vis, 'pulse', 0, 500); } ui.bright = b; audio.setBrightness(b); audio.sfx('click'); render(); },
  info(title, text) { toast(title + ': ' + text, 5000); },
  openJournal(tab) { if (tab) ui.journalTab = tab; ui.journalOpen = !ui.journalOpen || !!tab; render(); },
  openHelp() { showOverlay('help'); },
  leaveRun() { if (S) store.save(S); S = null; ui.screen = 'title'; ui.overlay = null; ui.journalOpen = false; clearToasts(); render(); },
  abandon() {
    if (!S) return;
    const r = abandonRun(S);
    S = r.state; ui.lastEvents = r.events; ui.overlay = null; ui.journalOpen = false;
    endRun(); ui.endHold = false; render();
  },
  toggleMute() { ui.muted = !ui.muted; settings.muted = ui.muted; store.setSettings(settings); audio.setMuted(ui.muted); render(); },
  swap(newId, onPick) { ui.swapping = { newId, onPick }; render(); },
  walkAgain() { startRun(randomSeed(), 'random'); },
  samePath() { startRun(S.seed, S.mode === 'daily' ? 'daily' : 'random', { tier: S.tier | 0 }); },
  toTitle() { S = null; ui.screen = 'title'; ui.overlay = null; ui.confirm = null; clearToasts(); render(); },
};

// ---------------- geometry ----------------
// Map area: from below the HUD (and the notice lane, when a coach mark or toast shows) to above the
// preview bar. Measured from the DOM on every render, so wrapped chips or a coach mark push the map down.
const lane = { top: 118, bottom: 146 };
function measureLanes() {
  try {
    const hb = el.hud.getBoundingClientRect().bottom || 0;
    if (!hb) return;
    const side = document.body.classList.contains('wide'); // notices sit beside the column on wide screens
    el.notices.style.top = side ? '' : Math.round(hb + 2) + 'px';
    let coachH = !side && el.coach.classList.contains('on') ? el.coach.getBoundingClientRect().height + 6 : 0;
    const pv = el.preview.getBoundingClientRect();
    lane.bottom = pv.top ? Math.max(120, Math.round(H - pv.top + 6)) : 146;
    // on a short screen the coach mark lies over the map rather than squeezing its rows together
    if (coachH && H - lane.bottom - (hb + 36 + coachH) < 220) coachH = 0;
    lane.top = Math.max(96, Math.round(hb + (side ? 6 : 36) + coachH)); // 30 px are kept free for toasts

  } catch (e) { /* first frame */ }
}
function hudBottom() { try { return Math.round(el.hud.getBoundingClientRect().bottom || 0); } catch (e) { return 0; } }
// A sheet never slides under a coach mark: its top is capped at the coach's bottom (phones only;
// on wide screens the notices sit beside the column).
function capSheet() {
  try {
    const side = document.body.classList.contains('wide');
    if (!side && el.coach.classList.contains('on') && el.sheet.classList.contains('open')) {
      const cb = el.coach.getBoundingClientRect().bottom;
      el.sheet.style.maxHeight = Math.max(180, Math.round(H - cb - 8)) + 'px';
    } else el.sheet.style.maxHeight = '';
  } catch (e) { /* first frame */ }
}
function geom() {
  const colW = Math.min(480, W);
  const journal = W >= 900;
  let colX = (W - colW) / 2;
  if (journal) colX = Math.max(colX, 312);
  return { W, H, colW, colX, top: lane.top, bottom: H - lane.bottom, journal };
}
// Encounter staging: the wanderer and the subject stand on a foreground hill (drawn in drawStageGround).
function groundY() { return H * (H < 700 ? 0.4 : 0.42); }
// At the Dusk Gate the wanderer stands just above the (tall) sheet, so the figure and the spirits stay in view.
function gateY() {
  const sheetTop = el.sheet.classList.contains('open') ? H - el.sheet.offsetHeight : H;
  return Math.max(lane.top + 90, Math.min(groundY(), sheetTop - 14));
}
function stagePos(G) { return { x: G.colX + G.colW * 0.3, y: groundY() }; }
function subjectPos(G) { return { x: G.colX + G.colW * 0.7, y: groundY() - 34 }; }

// The canvas in device pixels: at most pacing.dprCap per CSS pixel (2, or 1.5 once pacing.js finds the
// device cannot keep up). Every cached bitmap is keyed on DPR, so they are all rebuilt after a change.
function sizeCanvas() {
  DPR = Math.min(pacing.dprCap, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  paceQuiet(performance.now());
}
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  sizeCanvas();
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const G = geom();
  el.column.style.left = G.colX + 'px'; el.column.style.width = G.colW + 'px';
  document.body.classList.toggle('wide', G.journal);
  document.body.classList.toggle('mid', W >= 600 && W < 900);
  document.body.classList.toggle('short', H < 520);
  document.body.classList.toggle('rotate', H < 480 && W > H);
  render();
}

// ---------------- runs ----------------
function todaySeed() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `foxfire-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function randomSeed() {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = new Uint8Array(6);
  try { crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 6; i++) b[i] = (Date.now() >> (i * 3)) & 255; }
  return Array.from(b, (x) => A[x % A.length]).join('');
}
// The local calendar date, as the daily seed uses (not the UTC date).
function today() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
let nonce = 0;
function recordId(base) { nonce++; return `${base}|${Date.now().toString(36)}${nonce.toString(36)}`; }

function startRun(seed, mode, opts = {}) {
  const legacy = opts.legacy !== undefined ? opts.legacy : store.legacy();
  const firstRun = opts.firstRun !== undefined ? opts.firstRun : !(settings.runs > 0);
  const tier = opts.tier !== undefined ? opts.tier : Math.min(settings.tier || 0, unlockedTier());
  S = newRun(seed, { mode, legacy, firstRun, tier });
  S.clock = 0; // wall-clock milliseconds of play (UI only; the rules never read it)
  settings.runs = (settings.runs || 0) + 1; store.setSettings(settings);
  ui.screen = 'game'; ui.overlay = null; ui.selected = null; ui.hover = null; ui.lastEvents = []; ui.lastTurn = ''; ui.lock = false; ui.swapping = null; ui.endHold = false; ui.confirm = null; ui.journalOpen = false;
  ui.bright = 1; ui.shownOil = null; ui.lastShown = ''; clearToasts();
  vis.walkP = 1; vis.walkFrom = null; vis.stage = 1; vis.t = 0; vis.tTarget = 0; vis.banish = null;
  audio.setRegion(0); audio.setMode('map'); audio.setBrightness(1);
  store.save(S);
  render();
  return S;
}

function doAct(action) {
  if (!S) return [];
  const clean = { ...action }; delete clean.preview;
  let res;
  try { res = applyAction(S, clean); } catch (e) { console.warn(e.message); return []; }
  const prev = S;
  S = res.state;
  ui.lastEvents = res.events;
  ui.swapping = null;
  ui.hover = null; // the node buttons are rebuilt: a hover on a removed button must not linger
  if (clean.type === 'step') { ui.selected = null; ui.lastShown = shownLine(prev, S, res.events, clean.brightness); }
  else if (S.phase === 'map' && prev.phase !== 'map') ui.lastShown = '';
  ui.lastTurn = clean.type === 'standoff' && S.phase === 'standoff' ? turnLine(res.events) : clean.type === 'threshold' ? '' : S.phase === 'standoff' ? turnLine(res.events.filter((e) => e.type === 'ambush' || e.type === 'weakened')) : '';
  handleEvents(prev, S, res.events, clean);
  countOil(prev.oil, S.oil);
  ui.notes = store.addShadeNotes(S.met.shades);
  if (S.phase === 'won' || S.phase === 'lost') { endRun(); ui.endHold = true; if (S.phase === 'won') vis.dawnAt = performance.now(); later(S.phase === 'won' ? 2800 : 1600, () => { ui.endHold = false; ui.endShownAt = performance.now(); render(); }); }
  else store.save(S);
  render();
  return res.events;
}

// End-of-run bookkeeping. Each step is guarded so the end panel always renders, whatever storage holds.
function endRun() {
  try { store.clearSave(); } catch (e) { console.warn(e); }
  clearToasts();
  ui.endShownAt = performance.now();
  const date = today();
  const won = S.phase === 'won';
  try {
    const best = store.best();
    const isReplay = S.mode === 'daily' && best.some((b) => b.seed === S.seed && b.mode === 'daily');
    store.addBest({ name: S.name, score: S.result.total, seed: S.seed, mode: S.mode === 'daily' ? (isReplay ? 'replay' : 'daily') : 'random', date,
      fate: won ? (S.darkBanished ? 'dawn, banished' : 'dawn') : (S.death ? S.death.fate : 'other'), pacts: S.pacts.slice(), ghost: S.ghostPact ? S.ghostPact.id : null, won,
      tier: S.tier | 0, time: Math.round((S.clock || 0) / 1000), medal: medalOf(S.result.total, won) });
  } catch (e) { console.warn(e); }
  // a lost wanderer is remembered (one who turned back is not); the id is unique per night played
  try { if (!won && S.death && S.death.fate !== 'abandoned') { const rec = recordOf(S); store.addLegacy({ ...rec, id: recordId(rec.id), date }); } } catch (e) { console.warn(e); }
  // a dawn unlocks the next tier
  try { if (won) { settings.dawns = (settings.dawns || 0) + 1; settings.unlocked = Math.max(settings.unlocked || 0, Math.min(C.tiers.length - 1, (S.tier | 0) + 1)); store.setSettings(settings); } } catch (e) { console.warn(e); }
}
function unlockedTier() { return Math.max(0, Math.min(C.tiers.length - 1, settings.unlocked | 0)); }

// One line after each step: what the light just showed (types only of what is now known).
const KIND = { tale: 'a tale', shade: 'a shade', well: 'a well', shrine: 'a shrine', spirit: 'a spirit' };
function shownLine(prev, next, events, b) {
  if (next.phase === 'won' || next.phase === 'lost') return '';
  const ids = [];
  for (const e of events) if (e.type === 'reveal' && e.nodes) ids.push(...e.nodes);
  const L = ['Dim', 'Steady', 'Bright'][b];
  const kinds = ids.map((id) => next.map.nodes[id]).filter((n) => n && n.revealed && KIND[n.type]).map((n) => KIND[n.type]);
  if (events.some((e) => e.type === 'region')) return '';
  if (!kinds.length) return b === 0 ? 'Dim showed nothing new.' : `${L} showed nothing new.`;
  return `${L} showed: ${kinds.join(', ')}.`;
}

// The oil number counts to its new value and the gauge flashes green or red.
let countTimer = null;
function countOil(from, to) {
  if (from === to) return;
  ui.oilFlash = to > from ? 'up' : 'down';
  clearInterval(countTimer);
  if (anim.speed === 0 || anim.reduced) { ui.shownOil = null; setTimeout(() => { ui.oilFlash = null; renderHudOnly(); }, 500); return; }
  let v = from;
  const stepMs = Math.max(30, Math.min(90, 500 / Math.abs(to - from)));
  ui.shownOil = v;
  countTimer = setInterval(() => {
    v += Math.sign(to - v);
    ui.shownOil = v;
    if (v === to) { clearInterval(countTimer); ui.shownOil = null; setTimeout(() => { ui.oilFlash = null; renderHudOnly(); }, 350); }
    renderHudOnly();
  }, stepMs);
}
function renderHudOnly() {
  const inGame = ui.screen === 'game' && S && S.phase !== 'won' && S.phase !== 'lost';
  renderHud(el.hud, inGame ? S : null, ui);
}

// ---------------- events -> feedback ----------------
function handleEvents(prev, next, events, action) {
  for (const e of events) {
    switch (e.type) {
      case 'burn': audio.sfx('step', e.brightness); break;
      case 'move': {
        vis.walkFrom = { ...wandererMapPos(prev) };
        vis.rowFrom = prev.row; vis.rowRegion = prev.region; // the ridges' parallax glides to the new row
        vis.walkP = 0;
        ui.lock = true;
        tween(vis, 'walkP', 1, 600, null);
        later(640, () => { ui.lock = false; render(); });
        break;
      }
      case 'oil': {
        if (!e.delta) break;
        const LBL = { flare: 'Flare', shield: 'Shield', drain: '', ambush: 'Ambush', rest: 'Rest', well: 'Well', foxfire: 'Foxfire', banish: 'Banished', trim: 'Trim', tale: '', shrine: 'Shrine', giveback: 'Pacts given back' };
        const txt = (e.delta > 0 ? '+' : '') + e.delta + (LBL[e.why] ? ' ' + LBL[e.why] : '');
        // the shade's drain is the reply: it lands a beat after your own action
        const delay = e.why === 'drain' ? 420 : 0;
        later(delay, () => floatText(txt, e.delta > 0 ? '#ffd08a' : '#ff8a7a', e.why === 'drain' ? 18 : 0));
        if (e.delta > 0 && e.why !== 'flare') { audio.sfx('gain'); if (['well', 'rest', 'foxfire', 'banish', 'tale', 'giveback'].includes(e.why)) effect('drops', { n: Math.min(10, e.delta), from: e.why === 'foxfire' ? null : 'subject' }, 900); }
        if (e.delta < 0 && ['ambush', 'tale'].includes(e.why)) audio.sfx('loss');
        break;
      }
      case 'foxfire': audio.sfx('foxfire'); effect('sparkle', { color: '#7dffb0' }, 900); break;
      case 'flare': audio.sfx('flare'); vis.flare = 1; tween(vis, 'flare', 0, 400); effect('ring', { color: '#ffffff' }, 450); effect('hit', {}, 300); effect('shadeFloat', { text: `-${e.dmg} Dread`, color: '#e8f0ff' }, 1300); if (next.standoff && next.standoff.boss) { vis.crack = 1; tween(vis, 'crack', 0, 700); } break;
      case 'unravel': effect('shadeFloat', { text: `-${e.n} Dread`, color: '#e6c6ff' }, 1300); break;
      case 'shield': audio.sfx('shield'); effect('ring', { color: '#9fb4ff' }, 400); break;
      case 'drain': if (e.n > 0) {
        const boss = prev.standoff && prev.standoff.boss;
        later(380, () => { audio.sfx('drain'); vis.lunge = 1; tween(vis, 'lunge', 0, 450); if (boss) { vis.darkLunge = 1; tween(vis, 'darkLunge', 0, 700); } effect('flash', {}, 300); effect('shadeFloat', { text: { R: 'Reach', L: 'Loom', W: 'Waver' }[e.intent] + ` -${e.n}`, color: '#ff8a7a', dy: 26 }, 1200); audio.sfx('loss'); });
      } else if (e.blocked) later(380, () => effect('shadeFloat', { text: 'Blocked', color: '#9fb4ff', dy: 26 }, 1000));
      break;
      case 'dawnNear': toast('Dawn comes a turn sooner.', 1800); break;
      case 'giveback': toast('The spirits go out into the trees. They leave the oil behind.', 3200); break;
      case 'ambush': toast('Ambush: you walked into it blind.', 2600); break;
      case 'slip': audio.sfx(e.ok ? 'slipOk' : 'slipFail'); if (e.ok) { vis.low = 1; tween(vis, 'low', 0, 900); } break;
      case 'banish': audio.sfx('banish'); vis.banish = { id: prev.standoff ? prev.standoff.shadeId : 'gloamling', great: prev.standoff && prev.standoff.great, p: 0 }; tween(vis.banish, 'p', 1, 1100); break;
      case 'mercy': audio.sfx('mercy'); vis.converge = 1; tween(vis, 'converge', 0, 1600); toast('The fireflies gather and will not let your lantern go out. (Mercy used)', 3600); break;
      case 'pact': audio.sfx('pact', e.ghost ? -5 : 0); effect('ring', { color: e.ghost ? '#dfe6f5' : SPIRIT[e.id].hue }, 700); break;
      case 'find': toast('Discovery: ' + e.label, 2400); break;
      case 'demand': toast(`${SPIRIT[e.id].name}'s demand unmet: -${e.penalty} oil`, 3200); break;
      case 'weakened': toast(`Weakened: it starts ${e.n} Dread lower.`, 2400); break;
      case 'region': {
        // the region's name shows over a dimmed map, and fades before its paths can be tapped
        audio.setRegion(e.region); vis.region = e.region;
        effect('banner', { text: REGIONS[e.region].name, sub: ['Dusk', 'Nightfall', 'Deep night', 'The small hours', 'Before dawn'][e.region] }, BANNER_MS);
        ui.lock = true; later(BANNER_MS - 250, () => { ui.lock = false; render(); });
        break;
      }
      case 'atRest': store.markAtRest(e.recordId); break;
      case 'withdraw': toast(e.boss ? 'The sun does not wait for either of you.' : 'It tires of you and withdraws.', 2600); break;
      case 'dawn': audio.sfx('dawn'); break;
      case 'dark': audio.sfx('dark'); break;
      default: break;
    }
  }
  audio.setMode(next.phase === 'standoff' ? 'standoff' : 'map');
  audio.setLowOil(guttering(next));
  if (next.phase !== 'map') audio.setBrightness(next.brightness);
}

// Floats that start together are stacked, so two numbers never print over each other.
function floatText(text, color, dy = 0) {
  const busy = anim.effects.filter((e) => e.kind === 'float' && anim.now - e.start < 350).length;
  effect('float', { text, color, x: vis.lanternAt.x, y: vis.lanternAt.y - 20 - dy - busy * 20 }, 1300);
}
// Toasts queue: one at a time, and none while a coach mark is showing (they wait for "Got it").
let toastTimer = null, toastBusy = false, toastNow = null;
// a coach mark that appears over a showing toast sends the toast back to the front of the queue
function holdToast() {
  if (!toastBusy || !toastNow) return;
  clearTimeout(toastTimer); toastBusy = false; el.toast.classList.remove('on');
  toastQueue.unshift(toastNow); toastNow = null;
}
const toastQueue = [];
function toast(text, ms = 2400) {
  if (toastQueue.length >= 3) toastQueue.shift();
  toastQueue.push({ text, ms });
  setTimeout(pumpToast, 0); // after the render that follows, so a coach mark shown by it holds the toast back
}
function pumpToast() {
  if (toastBusy || !toastQueue.length) return;
  if (el.coach.classList.contains('on') || ui.lock) return; // the render that ends the lock pumps again
  const { text, ms } = toastQueue.shift();
  toastBusy = true; toastNow = { text, ms };
  el.toast.textContent = text;
  el.toast.classList.add('on');
  clearTimeout(toastTimer);
  const dur = anim.speed === 0 ? 1200 : toastQueue.length ? Math.min(ms, 1800) : ms;
  toastTimer = setTimeout(() => { el.toast.classList.remove('on'); toastBusy = false; toastNow = null; setTimeout(pumpToast, 200); }, dur);
}
function clearToasts() {
  toastQueue.length = 0; clearTimeout(toastTimer); toastBusy = false; toastNow = null;
  el.toast.classList.remove('on'); el.toast.textContent = '';
}

// ---------------- DOM rendering ----------------
function showOverlay(name) { ui.overlay = name; render(); }

function closeX(onclick, label = 'Close') { return h('button', { class: 'closex', 'aria-label': label, title: label + ' (Esc)', onclick }, '×'); }

function render() {
  let G = geom();
  document.body.dataset.screen = screenName();
  // overlay (title / help / best / end / swap / confirm)
  clear(el.overlay);
  el.overlay.className = '';
  el.overlay.onclick = null;
  const closable = () => { el.overlay.onclick = (e) => { if (e.target === el.overlay) { ui.overlay = null; ui.confirm = null; render(); } }; };
  if (ui.screen === 'title' && !ui.overlay && !ui.confirm) el.overlay.appendChild(titlePanel()), el.overlay.className = 'on title';
  if (ui.confirm) { el.overlay.appendChild(confirmPanel(ui.confirm)); el.overlay.className = 'on'; closable(); }
  else if (ui.overlay === 'help') { el.overlay.appendChild(helpPanel()); el.overlay.className = 'on'; closable(); }
  else if (ui.overlay === 'best') { el.overlay.appendChild(bestPanel()); el.overlay.className = 'on'; closable(); }
  if (S && ui.screen === 'game' && (S.phase === 'won' || S.phase === 'lost') && !ui.overlay && !ui.endHold) { el.overlay.appendChild(endPanel(S, ui)); el.overlay.className = 'on end'; }
  if (S && ui.swapping) { el.overlay.appendChild(swapDialog(S, ui.swapping.newId, (rel) => ui.swapping.onPick(rel), () => { ui.swapping = null; render(); })); el.overlay.className = 'on'; }
  { const pn = el.overlay.querySelector('.panel:not(.titlep)'); if (pn) keyHints(pn); }
  const inGame = ui.screen === 'game' && S && S.phase !== 'won' && S.phase !== 'lost';
  el.column.classList.toggle('hidden', !inGame);
  // keep the chosen light affordable
  if (inGame && S.phase === 'map' && !canStepAt(S, ui.bright)) { let b = ui.bright; while (b > 0 && !canStepAt(S, b)) b--; ui.bright = b; }
  ui.narrow = W < 380; ui.slim = W < 400;
  ui.compactChips = W < 420 && inGame && (S.pacts.length + (S.ghostPact ? 1 : 0) + (S.boons.length ? 1 : 0) + (forecastShown(S) ? 1 : 0)) >= 3;
  renderHud(el.hud, inGame ? S : null, ui);
  renderBrightness(el.bright, inGame ? S : null, ui);
  coach();
  if (inGame) { measureLanes(); G = geom(); }
  // sheet (rebuilt on every render; keyboard focus inside it is carried over)
  const hadFocus = el.sheet.contains(document.activeElement) ? document.activeElement.dataset.num || '1' : null;
  clear(el.sheet);
  const stage = inGame && STAGE_PHASES.has(S.phase);
  const sheetKey = inGame ? S.phase + ':' + S.steps + ':' + (S.standoff ? S.standoff.turn : '') + ':' + S.log.length : '';
  if (stage && !ui.lock) {
    const s = buildSheet(S, ui);
    if (s) el.sheet.appendChild(s);
    el.sheet.classList.add('open');
    el.sheet.classList.toggle('tall', S.phase === 'waystone' || S.phase === 'threshold');
    el.sheet.classList.toggle('gatesheet', S.phase === 'gate');
    el.sheet.scrollTop = 0;
    keyHints(el.sheet);
    if (!ui.overlay && !ui.swapping && ui.pointer !== 'touch' && (ui.sheetKey !== sheetKey || hadFocus)) {
      const f = (ui.sheetKey === sheetKey && hadFocus && el.sheet.querySelector(`button[data-num="${hadFocus}"]:not([disabled])`)) || el.sheet.querySelector('button:not([disabled])[data-num]');
      if (f) f.focus({ preventScroll: true });
    }
    ui.sheetKey = sheetKey;
  } else el.sheet.classList.remove('open', 'tall', 'gatesheet');
  capSheet();
  scrollCue();
  // node buttons + preview
  clear(el.nodes); clear(el.preview);
  if (inGame && S.phase === 'map' && !ui.lock) {
    const L = mapLayout(S, S.region, G);
    for (const id of reachable(S)) {
      const p = nodeXY(L, id);
      const n = S.map.nodes[id];
      const info = nodeInfo(S, n);
      const b = h('button', { class: 'nodebtn' + (ui.selected === id ? ' sel' : ''), style: `left:${p.x - 32}px;top:${p.y - 26}px`, 'aria-label': `Walk to: ${info.title}`, 'data-node': id,
        onpointerdown: (e) => { ui.pointer = e.pointerType || 'mouse'; },
        onpointerenter: (e) => { if ((e.pointerType || 'mouse') === 'mouse') { ui.hover = id; renderPreview(); } },
        onpointerleave: () => { if (ui.hover === id) { ui.hover = null; renderPreview(); } },
        onclick: () => nodeClick(id) });
      el.nodes.appendChild(b);
    }
    renderPreview();
  }
  // journal (a solid floating panel on phones, with a backdrop and a fixed close button)
  clear(el.journal);
  const showJ = inGame && (G.journal || ui.journalOpen);
  el.journal.classList.toggle('on', showJ);
  el.journal.classList.toggle('float', showJ && !G.journal);
  el.jback.classList.toggle('on', showJ && !G.journal);
  if (showJ) {
    if (!G.journal) el.journal.appendChild(h('div', { class: 'jhead' }, h('h2', {}, 'Journal'), closeX(() => { ui.journalOpen = false; render(); }, 'Close journal')));
    el.journal.appendChild(journalBody(S, { ...ui, journalTab: (t) => { ui.journalTab = t; render(); } }, ui.journalTab));
  }
  pumpToast();
}

// Number keys for every visible choice on a sheet or panel; the hint is shown on the button.
function keyHints(root) {
  let k = 0;
  for (const b of root.querySelectorAll('button.choice, button.act')) {
    if (b.disabled || b.offsetParent === null && root !== el.overlay) continue;
    if (b.closest('details:not([open])')) continue;
    if (++k > 9) break;
    b.dataset.num = String(k);
    if (!b.querySelector('kbd')) {
      const target = b.querySelector('.cl, .an') || b;
      target.appendChild(h('kbd', { class: 'num' }, String(k)));
    }
    if (!b.dataset.key) b.dataset.key = String(k);
  }
}
function scrollCue() {
  const sh = el.sheet;
  const more = sh.classList.contains('open') && sh.scrollHeight > sh.clientHeight + 8 && sh.scrollTop + sh.clientHeight < sh.scrollHeight - 8;
  sh.classList.toggle('more', more);
}

function renderPreview() {
  clear(el.preview);
  if (!S || S.phase !== 'map') return;
  const reach = reachable(S);
  // ignore a selection or hover that is not a reachable node (e.g. from a previous run or step)
  if (ui.selected && !reach.includes(ui.selected)) ui.selected = null;
  if (ui.hover && !reach.includes(ui.hover)) ui.hover = null;
  const id = ui.selected || ui.hover;
  if (!id) {
    const hint = guttering(S) ? 'Guttering: Dim steps are free. Pick a light, then a path.' : S.row === -1 ? 'Pick a light, then a path.' : 'Pick a light, then tap a glowing path.';
    el.preview.appendChild(h('p', { class: 'pv-hint' + (guttering(S) ? ' gut' : '') }, ui.lastShown ? h('span', { class: 'pv-shown' }, ui.lastShown + ' ') : null, hint));
    return;
  }
  const n = S.map.nodes[id];
  const info = nodeInfo(S, n);
  const a = legalActions(S).find((x) => x.type === 'step' && x.node === id && x.brightness === ui.bright);
  const lc = lightCompare(id);
  if (lc) el.preview.appendChild(lc);
  el.preview.appendChild(h('div', { class: 'pv' },
    h('div', { class: 'pv-text' }, h('b', {}, info.title), h('span', {}, info.text)),
    a ? h('button', { class: 'walk', onclick: () => walk(id) }, 'Walk', h('small', {}, `${['Dim', 'Steady', 'Bright'][ui.bright]} · ${a.preview.text}`)) : null));
}
// What each light would show from this node, side by side (counts only: nothing hidden leaks).
function lightCompare(id) {
  const n = S.map.nodes[id];
  if (!n || n.type === 'waystone' || n.type === 'threshold') return null;
  const bits = [0, 1, 2].filter((b) => canStepAt(S, b)).map((b) => {
    const p = revealPreview(S, id, b);
    const k = p.reveal.length, d = p.detail.length;
    const txt = b === 0 ? (p.gather ? 'gathers foxfire' : p.bat ? 'Bat shows shades' : 'shows nothing') : k || d ? `shows ${k} new` + (b === 2 && d ? ` + ${d} detail${d > 1 ? 's' : ''}` : '') : 'nothing new';
    return h('span', { class: 'lc' + (b === ui.bright ? ' on' : '') }, h('b', {}, ['Dim', 'Steady', 'Bright'][b]), ' ' + txt);
  });
  return h('div', { class: 'lcmp', 'aria-label': 'What each light would show from there' }, bits);
}
function previewFor() {
  if (!S || S.phase !== 'map' || ui.lock) return null;
  const id = ui.selected || ui.hover;
  if (!id || !reachable(S).includes(id)) return null;
  return { node: id, ...revealPreview(S, id, ui.bright) };
}

function nodeClick(id) {
  const single = settings.singleTap !== null && settings.singleTap !== undefined ? settings.singleTap : ui.pointer === 'mouse';
  if (single || ui.selected === id) walk(id);
  else { ui.selected = id; audio.sfx('click'); render(); }
}
function walk(id) {
  if (!S || S.phase !== 'map' || ui.lock) return;
  doAct({ type: 'step', node: id, brightness: ui.bright });
}

// ---------------- coach marks ----------------
// One at a time, never two on the same screen; each shows once per browser.
function coach() {
  clear(el.coach); el.coach.className = '';
  if (!S || ui.screen !== 'game' || ui.overlay || ui.lock || ui.swapping) return;
  const seen = settings.seenCoach || (settings.seenCoach = {});
  const screenKey = S.phase + ':' + S.steps;
  if (ui.coachDismissedAt === screenKey) return;
  const foxAhead = S.phase === 'map' && reachable(S).some((id) => { const n = S.map.nodes[id]; return n.foxSeen && n.foxfire && !n.foxTaken; });
  let key = null, text = '';
  if (S.phase === 'map' && S.region === 0 && S.row === -1 && !seen.light) { key = 'light'; text = 'Pick a light, then a path. Brighter light shows more of what lies ahead, and burns more oil.'; }
  else if (S.phase === 'map' && guttering(S) && !seen.gutter) { key = 'gutter'; text = 'The lantern is guttering. Dim steps cost nothing now, and the fireflies gather.'; }
  else if (foxAhead && !seen.fox) { key = 'fox'; text = 'A green glow ahead: foxfire. Step onto it at Dim to gather it.'; }
  else if (S.phase === 'standoff' && !S.standoff.boss && !seen.standoff) {
    // built from what is legal here: under the Moth there is no Slip
    const acts = legalActions(S).map((a) => a.act);
    const parts = ['Flare to wear down its Dread'];
    if (acts.includes('shield')) parts.push('Shield against a Loom');
    if (acts.includes('slip')) parts.push('Slip away');
    key = 'standoff'; text = `Read its intent. ${parts.slice(0, -1).join(', ')}${parts.length > 1 ? ', or ' : ''}${parts[parts.length - 1]}. Every button says what will happen.`;
  }
  else if (S.phase === 'waystone' && !seen.way) { key = 'way'; text = 'Rest refills a low lantern. Trim makes it bigger for later. The gold line on the sheet says what the Threshold will ask.'; }
  else if (S.phase === 'threshold' && !seen.thr) { key = 'thr'; text = 'The last fight. Pick the light you face it with: each button says what it will take.'; }
  if (!key) return;
  const dismiss = () => { seen[key] = 1; ui.coachDismissedAt = screenKey; store.setSettings(settings); coach(); measureLanes(); capSheet(); scrollCue(); pumpToast(); };
  const btn = h('button', { class: 'coachbtn', onclick: dismiss }, text, h('small', {}, 'Got it'));
  el.coach.className = 'on' + (STAGE_PHASES.has(S.phase) ? ' stage' : '');
  holdToast();
  el.coach.appendChild(btn);
}

// ---------------- panels ----------------
function confirmPanel(c) {
  return h('div', { class: 'panel confirm', role: 'dialog', 'aria-label': c.title },
    h('div', { class: 'phead' }, h('h2', {}, c.title), closeX(() => { ui.confirm = null; render(); }, 'Cancel')),
    h('p', { class: 'sub' }, c.text),
    h('div', { class: 'choices' },
      h('button', { class: 'choice primary', onclick: () => { const f = c.yes; ui.confirm = null; f(); } }, h('span', { class: 'cl' }, c.yesLabel)),
      h('button', { class: 'choice quiet', onclick: () => { ui.confirm = null; render(); } }, h('span', { class: 'cl' }, c.noLabel || 'Keep it'))));
}
// Starting a new night when a saved one exists asks first.
function guardedStart(seed, mode) {
  seed = String(seed).trim().slice(0, 32) || randomSeed();
  const save = store.loadSave();
  if (save && isPlayableState(save)) {
    ui.confirm = { title: 'Start a new night?', text: `${save.name} is still out in ${REGIONS[Math.min(save.region, 4)].name} with ${save.oil} oil. Starting a new night ends that one.`, yesLabel: 'Start a new night', noLabel: 'Keep the saved night', yes: () => startRun(seed, mode) };
    render();
    return;
  }
  startRun(seed, mode);
}
function titlePanel() {
  let save = store.loadSave();
  if (save && !isPlayableState(save)) { store.clearSave(); save = null; }
  const seedInput = h('input', { id: 'seedIn', type: 'text', maxlength: 32, placeholder: 'seed', 'aria-label': 'Seed', autocomplete: 'off', spellcheck: 'false' });
  return h('div', { class: 'panel titlep' },
    h('h1', { class: 'logo' }, 'FOXFIRE'),
    h('p', { class: 'tag' }, 'One night. One lantern. Walk from dusk to dawn.'),
    h('div', { class: 'tbtns' },
      save && save.phase && save.phase !== 'won' && save.phase !== 'lost' ? h('button', { class: 'choice primary', onclick: () => resume(save) }, h('span', { class: 'cl' }, 'Resume', h('small', { class: 'why' }, `${save.name}, ${REGIONS[Math.min(save.region, 4)].name}, ${save.oil} oil`))) : null,
      h('button', { class: 'choice ' + (save ? '' : 'primary'), onclick: () => guardedStart(todaySeed(), 'daily') }, h('span', { class: 'cl' }, "Tonight's Path", h('small', { class: 'why' }, 'the same forest for everyone today'))),
      h('button', { class: 'choice', onclick: () => { const v = seedInput.value.trim(); guardedStart(v || randomSeed(), 'random'); } }, h('span', { class: 'cl' }, 'Wander', h('small', { class: 'why' }, 'a new forest, or the seed you type'))),
      h('div', { class: 'seedrow' }, seedInput),
      tierRow(),
      medalLine(),
      h('div', { class: 'row-btns' },
        h('button', { class: 'choice quiet', onclick: () => showOverlay('help') }, h('span', { class: 'cl' }, 'How to Play')),
        h('button', { class: 'choice quiet', onclick: () => showOverlay('best') }, h('span', { class: 'cl' }, 'Best Runs')),
        h('button', { class: 'choice quiet', 'aria-label': ui.muted ? 'Unmute' : 'Mute', onclick: () => ui.toggleMute() }, h('span', { class: 'cl' }, icon(ui.muted ? 'mute' : 'sound'), ui.muted ? ' Sound off' : ' Sound on')))),
    h('p', { class: 'foot' }, 'v' + VERSION + ' · mouse, touch or keyboard · no data leaves this page'));
}
// The night's tier: offered once a dawn has been reached; each dawn unlocks the next.
function tierRow() {
  const top = unlockedTier();
  if (top <= 0) return null;
  const cur = Math.min(settings.tier || 0, top);
  const T = C.tiers[cur];
  const what = cur === 0 ? 'the usual night' : tierWords(T);
  return h('button', { class: 'choice tier', 'aria-label': `Night: ${T.name}. Change`, onclick: () => { settings.tier = (cur + 1) % (top + 1); store.setSettings(settings); render(); } },
    h('span', { class: 'cl' }, `Night: ${T.name}`, h('small', { class: 'why' }, what)), h('span', { class: 'cr' }, h('span', { class: 'fxc' }, `${cur + 1}/${top + 1}`)));
}
function tierWords(T) {
  const T0 = C.tiers[0];
  return [T.dread || T.grasp ? `the Long Dark +${T.dread} Dread${T.grasp ? `, +${T.grasp} Grasp` : ''}` : '', T.shade ? `shades +${Math.round(T.shade * 100)}% Dread${T.shadeGrasp ? `, +${T.shadeGrasp} Grasp` : ''}` : '',
    T.mercy ? '' : 'no Mercy', T.startOil !== T0.startOil ? `start with ${T.startOil} oil` : '', T.lampFloor !== T0.lampFloor ? 'lower refill floors' : '', `+${T.bonus} score at dawn`].filter(Boolean).join(', ');
}
// Score targets, shown on the title so score reads as the goal once dawn is routine.
function medalLine() {
  const best = store.best();
  const top = best.reduce((m, b) => Math.max(m, b.won ? b.score : 0), 0);
  const m = medalOf(top, top > 0);
  return h('p', { class: 'medals' }, MEDAL_NAMES.slice(1).map((n, i) => h('span', { class: 'medal m' + (i + 1) + (m > i ? ' got' : '') }, `${n} ${C.medals[i]}`)),
    h('small', {}, top ? ` best dawn ${top}` : ' score targets at dawn'));
}
function resume(save) {
  if (!isPlayableState(save)) { store.clearSave(); S = null; ui.screen = 'title'; render(); toast('That saved night could not be read, so it was set aside.', 3600); return; }
  try {
    S = save; ui.screen = 'game'; ui.overlay = null; ui.lock = false; ui.lastEvents = []; ui.lastTurn = ''; ui.hover = null; ui.selected = null; ui.swapping = null; ui.confirm = null;
    ui.bright = S.brightness; vis.t = S.steps / C.stepsPerRun; vis.region = S.region;
    audio.setRegion(S.region);
    render();
  } catch (e) {
    console.warn(e);
    store.clearSave(); S = null; ui.screen = 'title'; render(); toast('That saved night could not be read, so it was set aside.', 3600);
  }
}

function helpCanvas(draw) {
  const c = document.createElement('canvas'); const w = 150, hh = 84; const d = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * d; c.height = hh * d; c.style.width = w + 'px'; c.style.height = hh + 'px';
  const g = c.getContext('2d'); g.scale(d, d);
  g.fillStyle = '#0a0f1e'; g.fillRect(0, 0, w, hh);
  draw(g, w, hh); return c;
}
function helpPanel() {
  const cards = [
    ['Oil is everything', 'Oil is your health, your sight, your strength and your money. Reach 0 and the dark takes you. Every number on every button is in oil.', (g, w) => {
      g.fillStyle = '#2a2014'; g.fillRect(20, 34, w - 40, 14); g.fillStyle = '#ffb648'; g.fillRect(20, 34, (w - 40) * 0.6, 14);
      g.fillStyle = '#e9e4d4'; g.font = '12px Georgia'; g.fillText('14 / 24', w / 2 - 20, 66);
    }],
    ['Pick a light, then a path', `Dim burns ${C.burn[0]} oil every ${C.dimEvery} Dim steps, Steady ${C.burn[1]} a step, Bright ${C.burn[2]}. Steady shows the next row; Bright shows two, with details, and hits hardest in a standoff. Dim shows nothing, but it is the light that gathers foxfire and the best one to Slip in. Tap a path to see what each light would show from there. At ${C.gutter} oil or less the lantern gutters and Dim is free.`, (g, w, hh) => {
      [[30, 14], [75, 24], [120, 36]].forEach(([x, r]) => { g.globalCompositeOperation = 'lighter'; g.drawImage(sprites.lantern, x - r, hh / 2 - r, r * 2, r * 2); g.globalCompositeOperation = 'source-over'; });
      g.fillStyle = '#e9e4d4'; g.font = '10px system-ui'; ['Dim', 'Steady', 'Bright'].forEach((t, i) => g.fillText(t, 18 + i * 45, hh - 6));
    }],
    ['Flash, then creep', `Foxfire, the green glow, shows on the row ahead of you whatever your light. Step onto it at Dim to gather +${C.foxfireOil}. Walking blind onto a shade you have not seen is an ambush: it drains ${C.ambushMult} x its Grasp first.`, (g, w, hh) => {
      g.globalCompositeOperation = 'lighter'; g.drawImage(sprites.fox, 18, 10, 64, 64); g.globalCompositeOperation = 'source-over';
      drawGlyph(g, '?', 50, 42, 12); drawShade(g, 'gloamling', 112, 46, 48, {});
    }],
    ['Standoffs', 'A shade has Dread. Flare to burn it down, Shield against a Loom, or Slip away. A Waver is your opening: Flares hit harder and Slips succeed more often. Banishing a shade pays oil back.', (g, w, hh) => {
      drawShade(g, 'echo', 42, 50, 60, {}); g.font = '11px system-ui';
      [['Reach', '#e9e4d4'], ['Loom', '#ff8a7a'], ['Waver', '#8fe0a8']].forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, 88, 26 + i * 18); });
    }],
    ['Pacts, wells and the Threshold', `Spirits bend one rule each and ask for something back. Wells and waystones refill a low lantern the most. Once a night the fireflies will not let you go out. At the end the Long Dark waits: from the first waystone the HUD says how much oil it will ask ("Dawn needs N"). Outlast it for ${C.longDark.turns} turns or banish it.`, (g, w, hh) => {
      drawSpirit(g, 'fox', 40, 44, 40, { noMotes: true }); drawLandmark(g, 'waystone', 104, 46, 50, { lit: true });
    }],
  ];
  const single = settings.singleTap;
  const inRun = ui.screen === 'game' && S && S.phase !== 'won' && S.phase !== 'lost';
  return h('div', { class: 'panel help', role: 'dialog', 'aria-label': 'How to play' },
    h('div', { class: 'phead' }, h('h2', {}, inRun ? 'Menu' : 'How to Play'), closeX(() => { ui.overlay = null; render(); })),
    inRun ? h('div', { class: 'row-btns leave' },
      h('button', { class: 'choice', onclick: () => ui.leaveRun() }, h('span', { class: 'cl' }, 'Save and return to title')),
      h('button', { class: 'choice quiet', onclick: () => { ui.confirm = { title: 'Abandon this night?', text: `${S.name} turns back and the run ends here. It is recorded in Best Runs; no ghost is made of it.`, yesLabel: 'Abandon the run', noLabel: 'Keep walking', yes: () => ui.abandon() }; render(); } }, h('span', { class: 'cl' }, 'Abandon run'))) : null,
    inRun ? h('h3', { class: 'minor' }, 'How to Play') : null,
    h('div', { class: 'hcards' }, cards.map(([t, txt, d], i) => h('div', { class: 'hcard' }, helpCanvas(d), h('div', {}, h('h3', {}, `${i + 1}. ${t}`), h('p', {}, txt))))),
    h('p', { class: 'sub' }, `Score at dawn: oil left x2, pacts x15, discoveries x10, +50 for dawn, +25 if you banish the Long Dark, +10 per unused mercy, +${C.aloneBonus} if you never held a pact. Medals at ${C.medals.join(' / ')}. Each dawn unlocks a harder night (chosen on the title screen), worth more at dawn.`),
    h('p', { class: 'sub' }, 'Keys: 1 2 3 light, A S D or arrows pick a path, Enter walk; on any sheet the number keys pick the numbered choice; F Flare, S Shield, L Slip, M mute, H menu, J journal, Esc closes.'),
    h('div', { class: 'row-btns' },
      h('button', { class: 'choice small', onclick: () => { settings.singleTap = single === true ? false : true; store.setSettings(settings); render(); } }, h('span', { class: 'cl' }, 'Tap once to walk: ' + (single === true ? 'on' : single === false ? 'off' : 'auto'))),
      h('button', { class: 'choice small', onclick: () => { settings.speed = settings.speed === 2 ? 1 : 2; anim.speed = settings.speed; store.setSettings(settings); render(); } }, h('span', { class: 'cl' }, 'Animation speed: ' + (settings.speed === 2 ? '2x' : '1x')))),
    h('button', { class: 'choice primary', onclick: () => { ui.overlay = null; render(); } }, h('span', { class: 'cl' }, 'Back')));
}
function bestPanel() {
  const best = store.best();
  const lost = store.legacy().filter((r) => !r.atRest).slice().reverse();
  return h('div', { class: 'panel best', role: 'dialog', 'aria-label': 'Best runs' },
    h('div', { class: 'phead' }, h('h2', {}, 'Best Runs'), closeX(() => { ui.overlay = null; render(); })),
    best.length ? h('table', { class: 'score best' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Wanderer'), h('th', {}, 'Score'), h('th', {}, 'Night'))),
      h('tbody', {}, best.map((b, i) => h('tr', {}, h('td', {}, i + 1), h('td', {}, b.name, h('small', {}, ` ${[...b.pacts.map((p) => SPIRIT[p] ? SPIRIT[p].name : p), ...(b.ghost ? ['ghost'] : [])].join(', ')}`)), h('td', { class: 'p' }, b.score, medalOf(b.score, b.won) ? h('small', { class: 'medal m' + medalOf(b.score, b.won) + ' got' }, ' ' + MEDAL_NAMES[medalOf(b.score, b.won)]) : null),
        h('td', {}, h('small', {}, [b.date, b.mode === 'daily' ? "Tonight's Path" : b.mode, b.tier ? (C.tiers[b.tier] || C.tiers[0]).name : '', fateWords(b.fate), b.time ? `${Math.max(1, Math.round(b.time / 60))} min` : '', 'seed ' + b.seed].filter(Boolean).join(' · ')))))))
      : h('p', { class: 'sub' }, 'No runs yet. Walk a night first.'),
    h('h3', { class: 'minor' }, 'Wanderers still abroad'),
    lost.length ? h('ul', { class: 'lost' }, lost.map((r) => h('li', {}, h('b', {}, r.name), ` fell in ${REGIONS[Math.min(r.region, 4)].name} on ${r.date || 'some night'}: ${fateWords(r.fate)}.`))) : h('p', { class: 'sub' }, 'None. Everyone who walked has come home or been laid to rest.'),
    h('button', { class: 'choice primary', onclick: () => { ui.overlay = null; render(); } }, h('span', { class: 'cl' }, 'Back')));
}

function screenName() {
  if (ui.overlay === 'help') return 'help';
  if (ui.overlay === 'best') return 'best';
  if (ui.screen === 'title' || !S) return 'title';
  if (S.phase === 'taleResult') return 'tale';
  return S.phase;
}

// ---------------- frame loop ----------------
function wandererMapPos(state) {
  const G = geom();
  const L = mapLayout(state, state.region, G);
  const p = nodeXY(L, state.pos);
  return { x: p.x, y: p.y + 14 };
}

const DARK = [0.78, 0.64, 0.5]; // darkness outside the lantern's reach, by light
function bossOn() { return !!(S && ((S.phase === 'standoff' && S.standoff && S.standoff.boss) || S.phase === 'threshold')); }

// vis.busy: something on the canvas moved quickly in the last frame drawn (see pacing.js: when nothing
// does, a 120/144 Hz screen is drawn at every second refresh).
function frame(now) {
  requestAnimationFrame(frame);
  const still = !vis.busy && vis.walkP >= 1 && !anim.tweens.length && !anim.effects.length;
  if (!paceFrame(now, still, sizeCanvas)) return;
  if (perf.on) perf.begin(now);
  drawFrame(now);
  if (perf.on) perf.end(ctx);
}
// The ridges' parallax: a small sway while walking, and an offset by row that glides from the old row to the
// new one over the walk (it used to jump by up to 2.4 px the moment a step was taken).
function parallaxNow() {
  const walking = vis.walkP < 1;
  const row = walking && vis.rowFrom !== undefined && vis.rowRegion === S.region ? vis.rowFrom + (S.row - vis.rowFrom) * vis.walkP : S.row;
  return (walking ? Math.sin(vis.walkP * Math.PI) * 0.6 : 0) - (row + 1) * 0.15;
}

function drawFrame(now) {
  const dt = Math.min(0.1, (now - (vis.lastTime || now)) / 1000);
  vis.lastTime = now;
  stepAnim(now);
  const snap = anim.speed === 0;
  const k = (rate) => (snap ? 1 : Math.min(1, dt * rate));
  const time = now / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const G = geom();
  const inGame = ui.screen === 'game' && S;
  const won = inGame && S.phase === 'won';
  if (inGame && S.phase !== 'won' && S.phase !== 'lost' && !document.hidden) S.clock = (S.clock || 0) + dt * 1000;
  // dawn sequence: the panel waits while the sun rises and the lantern is put out
  const dawnP = won ? clamp((now - vis.dawnAt) / (2600 / Math.max(1, anim.speed || 1)), 0, 1) : 0;
  // targets: the sky holds at false dawn for the Threshold and is released on the win
  let tT = 0.32;
  if (inGame) tT = won ? 0.86 + 0.14 * (snap ? 1 : dawnP) : bossOn() ? Math.min(0.85, S.steps / C.stepsPerRun) : S.steps / C.stepsPerRun;
  if (vis.tOverride !== null) tT = vis.tOverride;
  vis.t += (tT - vis.t) * (vis.tOverride !== null ? 1 : k(won ? 6 : 2.2));
  const stageOn = inGame && STAGE_PHASES.has(S.phase) && !ui.lock;
  vis.stage += ((stageOn ? 1 : 0) - vis.stage) * k(5);
  const b = inGame ? (S.phase === 'map' ? ui.bright : S.brightness) : 1;
  const gut = inGame && guttering(S) && !won;
  let gr = GLOW[b] * (gut ? 0.72 + 0.06 * Math.sin(time * 13) : 1) * (1 + 0.8 * vis.flare + 0.25 * vis.pulse);
  if (inGame && S.phase === 'lost') gr = 40;
  if (won) gr = 260;
  vis.glowR += (gr - vis.glowR) * k(6);
  vis.busy = Math.abs(gr - vis.glowR) > 0.5 || Math.abs((stageOn ? 1 : 0) - vis.stage) > 0.004 || (won && dawnP < 1);
  const region = inGame ? Math.min(S.region, 4) : 0;

  drawBack(ctx, W, H, { t: vis.t, region, time, reduced: anim.reduced, sunUp: won ? dawnP : 0, moonTop: inGame ? (G.journal ? hudBottom() + 4 : lane.top - 30) : 0, moonPos: inGame ? null : { x: W - Math.min(70, W * 0.14), y: Math.min(64, H * 0.08) }, parallax: inGame ? parallaxNow() : 0, moving: inGame && vis.walkP < 1, dpr: DPR, live: LIVE_BACK });

  // wanderer position
  let wp;
  if (!inGame) wp = { x: W / 2, y: H * 0.7 };
  else if (S.phase === 'won' || S.phase === 'lost') wp = { x: G.colX + G.colW / 2, y: H * (H < 700 ? 0.34 : 0.36) };
  else {
    const mp = wandererMapPos(S);
    let mpos = mp;
    if (vis.walkP < 1 && vis.walkFrom) mpos = { x: vis.walkFrom.x + (mp.x - vis.walkFrom.x) * vis.walkP, y: vis.walkFrom.y + (mp.y - vis.walkFrom.y) * vis.walkP };
    const sp = S.phase === 'gate' ? { x: G.colX + G.colW / 2, y: gateY() } : stagePos(G);
    wp = { x: mpos.x + (sp.x - mpos.x) * vis.stage, y: mpos.y + (sp.y - mpos.y) * vis.stage };
  }

  // The wanderer's look this frame, and where its lantern hangs, worked out before anything that is lit by
  // the lantern (the map, the fireflies) is drawn. The swing and bounce of a step fade in and out with it
  // (walkEnv is 0 at both ends) instead of switching on and off, which made the lantern twitch.
  const walkEnv = vis.walkP < 1 ? Math.sin(Math.PI * clamp(vis.walkP, 0, 1)) : 0;
  const ws = inGame ? 1 + 0.25 * vis.stage : 1.35;
  const lit = !(won && dawnP > 0.7);
  const wOpt = { time, walkEnv, low: vis.low + (won ? 0.3 * dawnP : 0), gutter: gut, reduced: anim.reduced, swing: Math.sin(time * 10) * 0.2 * walkEnv, lit, glow: vis.glowR / GLOW[2] };
  vis.lanternAt = lanternPoint(wp.x, wp.y, ws, wOpt);

  // the Long Dark is a mass over the whole upper sky, behind everything else on stage
  if (inGame && (bossOn() || (vis.banish && vis.banish.id === 'longdark' && vis.banish.p < 1))) {
    const st = S.standoff;
    const frac = st && st.boss ? st.dread / Math.max(1, st.maxDread) : vis.banish && vis.banish.id === 'longdark' ? 1 - vis.banish.p : 1;
    longDarkMass(time, Math.max(vis.stage, 0.3), frac, G);
  }

  // map (fades out on stage)
  let L = null;
  if (inGame && S.phase !== 'won' && S.phase !== 'lost') {
    L = mapLayout(S, region, G);
    const sel = ui.selected || ui.hover;
    ctx.save();
    const bannerA = anim.effects.reduce((m, e) => (e.kind === 'banner' ? Math.max(m, Math.sin(Math.PI * Math.min(1, (anim.now - e.start) / e.dur * 1.05))) : m), 0);
    drawMap(ctx, S, L, { time, reachable: S.phase === 'map' && !ui.lock ? reachable(S) : [], selected: sel, alpha: (1 - vis.stage) * (1 - 0.75 * bannerA), lantern: vis.lanternAt, glow: vis.glowR, preview: previewFor() });
    ctx.restore();
  }

  // the stage: a foreground hill the wanderer and the subject stand on
  if (inGame && vis.stage > 0.02 && S.phase !== 'won' && S.phase !== 'lost') drawStageGround(G, time, vis.stage, region, S.phase === 'gate' ? gateY() : undefined);
  if (won || (inGame && S.phase === 'lost')) drawStageGround(G, time, 1, region, wp.y);

  // stage subject (behind vignette for shades: they are darkness)
  if (inGame && vis.stage > 0.02) drawSubject(G, time, vis.stage);

  // darkness: deeper at Dim, lifted by dawn
  const dawnEase = clamp((vis.t - 0.85) / 0.15, 0, 1);
  const lant = { x: wp.x + 13, y: wp.y - 20 };
  const darkA = inGame && S.phase === 'lost' ? 0.82 : inGame ? DARK[b] : 0.55;
  drawVignette(ctx, W, H, { lantern: lant, radius: vis.glowR * (H < 700 ? 0.9 : 1) * 1.15, time, reduced: anim.reduced, alpha: darkA * (1 - 0.75 * dawnEase), dpr: DPR, live: LIVE_VIG });

  // fireflies (they fade as the sun comes up)
  const flies = inGame ? (gut ? 40 : S.oil <= S.cap * 0.4 ? 28 : 18) : 22;
  ctx.globalAlpha = won ? 1 - dawnP : 1;
  drawFireflies(ctx, W, H, { time, count: flies, reduced: anim.reduced, converge: vis.converge, lantern: vis.lanternAt });
  ctx.globalAlpha = 1;

  // wanderer
  if (inGame && S.phase === 'ghost' && vis.stage > 0.05) drawWanderer(ctx, subjectPos(G).x, subjectPos(G).y + 34, 1.25, { time, ghost: true, lit: false, alpha: vis.stage * 0.8 });
  drawWanderer(ctx, wp.x, wp.y, ws, wOpt);
  if (lit) drawLanternGlow(ctx, vis.lanternAt.x, vis.lanternAt.y, vis.glowR * 0.7 * (gut ? 0.8 + 0.2 * Math.sin(time * 13) : 1) * (won ? 1 - dawnP : 1), inGame && S.phase === 'lost' ? 0.3 : 1);
  if (won && dawnP > 0.7 && dawnP < 1) { // the snuffed wick: a thread of smoke
    ctx.strokeStyle = `rgba(220,225,235,${0.5 * (1 - dawnP) / 0.3})`; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 12; i++) ctx.lineTo(vis.lanternAt.x + Math.sin(time * 3 + i * 0.7) * 3, vis.lanternAt.y - 6 - i * 3 - (dawnP - 0.7) * 30);
    ctx.stroke();
  }

  // spirits glow above darkness
  if (inGame && vis.stage > 0.02) drawSubjectLights(G, time, vis.stage);

  // effects
  const sp = subjectPos(G);
  vis.shadeAt = { x: sp.x, y: sp.y - 30 };
  for (const e of anim.effects) {
    const p = (anim.now - e.start) / e.dur;
    if (e.kind === 'float') { ctx.globalAlpha = 1 - p; ctx.fillStyle = e.color; ctx.font = 'bold 16px Georgia, serif'; ctx.textAlign = 'center'; shadowedText(e.text, e.x, e.y - p * 40, 6); ctx.globalAlpha = 1; }
    if (e.kind === 'shadeFloat') {
      const boss = S && S.standoff && S.standoff.boss;
      const x = boss ? G.colX + G.colW / 2 : vis.shadeAt.x, y = (boss ? H * 0.27 : vis.shadeAt.y) + (e.dy || 0);
      ctx.globalAlpha = 1 - p * p; ctx.fillStyle = e.color; ctx.font = 'bold 18px Georgia, serif'; ctx.textAlign = 'center'; shadowedText(e.text, x, y - p * 34, 8); ctx.globalAlpha = 1;
    }
    if (e.kind === 'drops') { // oil drops fly from the subject (or from around) into the lantern
      ctx.fillStyle = '#ffb648';
      for (let i = 0; i < e.n; i++) {
        const q = clamp(p * 1.4 - i * 0.05, 0, 1); if (q <= 0 || q >= 1) continue;
        const fx = e.from === 'subject' && vis.stage > 0.3 ? vis.shadeAt.x : vis.lanternAt.x + Math.cos(i * 1.9) * 70, fy = e.from === 'subject' && vis.stage > 0.3 ? vis.shadeAt.y + 20 : vis.lanternAt.y + Math.sin(i * 1.9) * 50;
        const x = fx + (vis.lanternAt.x - fx) * q, y = fy + (vis.lanternAt.y - fy) * q - Math.sin(q * Math.PI) * 40;
        ctx.globalAlpha = 1 - q * 0.5; ctx.beginPath(); ctx.arc(x, y, 3, 0, 6.29); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (e.kind === 'ring') { ctx.strokeStyle = e.color; ctx.globalAlpha = 1 - p; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(vis.lanternAt.x, vis.lanternAt.y, 10 + p * 80, 0, 6.29); ctx.stroke(); ctx.globalAlpha = 1; }
    if (e.kind === 'sparkle') { ctx.globalCompositeOperation = 'lighter'; for (let i = 0; i < 10; i++) { const a = i * 0.63 + p * 2; const r = 60 * (1 - p); ctx.globalAlpha = 1 - p; ctx.drawImage(sprites.fox, vis.lanternAt.x + Math.cos(a) * r - 8, vis.lanternAt.y + Math.sin(a) * r - 8, 16, 16); } ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    if (e.kind === 'banner') {
      const a = Math.sin(Math.PI * Math.min(1, p * 1.05));
      ctx.save(); ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.fillStyle = '#e9e4d4';
      ctx.font = '26px "Iowan Old Style", Palatino, Georgia, serif'; shadowedText(e.text, G.colX + G.colW / 2, H * 0.46, 12);
      ctx.font = 'italic 14px "Iowan Old Style", Palatino, Georgia, serif'; ctx.fillStyle = '#9aa3b8'; shadowedText(e.sub, G.colX + G.colW / 2, H * 0.46 + 24, 12);
      ctx.restore();
    }
    if (e.kind === 'flash') { ctx.fillStyle = `rgba(0,0,0,${(bossOn() ? 0.6 : 0.35) * (1 - p)})`; ctx.fillRect(0, 0, W, H); }
  }
  if (won) { ctx.fillStyle = `rgba(255,226,168,${0.14 * dawnEase})`; ctx.fillRect(0, 0, W, H); }
}

// Centred text with a soft black shadow, in the context's current font, fill and alpha. A canvas shadow
// is blurred anew on every draw, which is costly, so the shadow of each string is blurred once into a small
// bitmap and copied; the text itself is drawn over it as before. The order (shadow, then text, both at the
// current alpha) is the one fillText with shadowBlur uses.
// The bitmap is made in device pixels with no transform (the font size is multiplied by the pixel density),
// so the shadow's offset and blur mean the same in every browser. It is twice as wide as the text: the text
// is drawn in the left half and its shadow is offset into the right half, which is the part that is kept.
// Nothing is drawn outside the bitmap, so no browser can skip it as off-screen.
const shadowCache = new Map();
function shadowedText(text, x, y, blur) {
  text = String(text);
  if (LIVE) { ctx.shadowColor = '#000'; ctx.shadowBlur = blur; ctx.fillText(text, x, y); ctx.shadowBlur = 0; return; }
  const key = ctx.font + '|' + blur + '|' + DPR + '|' + text;
  let sh = shadowCache.get(key);
  if (!sh) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = ctx.font; g.textAlign = 'center';
    const m = g.measureText(text);
    const pad = Math.ceil(blur * 1.5 + 3);
    const left = Math.ceil(m.actualBoundingBoxLeft) + pad, right = Math.ceil(m.actualBoundingBoxRight) + pad;
    const up = Math.ceil(m.actualBoundingBoxAscent) + pad, down = Math.ceil(m.actualBoundingBoxDescent) + pad;
    const wD = Math.ceil((left + right) * DPR), hD = Math.ceil((up + down) * DPR);
    c.width = 2 * wD; c.height = hD;
    g.font = ctx.font.replace(/(\d+(?:\.\d+)?)px/, (_, n) => n * DPR + 'px'); g.textAlign = 'center'; g.fillStyle = '#000';
    g.shadowColor = '#000'; g.shadowBlur = blur; g.shadowOffsetX = wD; // device pixels: the transform is the identity
    g.fillText(text, left * DPR, up * DPR);
    sh = { c, wD, hD, left, up, w: wD / DPR, h: hD / DPR };
    if (shadowCache.size > 48) shadowCache.clear();
    shadowCache.set(key, sh);
  }
  ctx.drawImage(sh.c, sh.wD, 0, sh.wD, sh.hD, x - sh.left, y - sh.up, sh.w, sh.h);
  ctx.fillText(text, x, y);
}

// A foreground hill under the stage, dressed for the region; it rises in as the stage opens.
function drawStageGround(G, time, a, region, atY) {
  const gy = (atY !== undefined ? atY + 2 : groundY() + 2) + (1 - a) * 60;
  const tint = [[22, 30, 44], [18, 30, 38], [26, 26, 34], [30, 32, 42], [30, 34, 44]][region];
  ctx.save();
  ctx.globalAlpha = Math.min(1, a * 1.2);
  const g = ctx.createLinearGradient(0, gy - 30, 0, H);
  g.addColorStop(0, `rgb(${tint.map((c) => c + 18).join(',')})`); g.addColorStop(0.2, `rgb(${tint.map((c) => c + 6).join(',')})`); g.addColorStop(0.55, `rgb(${tint.join(',')})`); g.addColorStop(1, '#070a12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(-10, H + 10); ctx.lineTo(-10, gy + 18);
  for (let x = -10; x <= W + 10; x += 16) ctx.lineTo(x, gy + 6 + 10 * Math.sin(x / 90 + region) + 6 * Math.sin(x / 33 + region * 2) - (Math.abs(x - G.colX - G.colW / 2) < G.colW * 0.45 ? 8 : 0));
  ctx.lineTo(W + 10, H + 10); ctx.closePath(); ctx.fill();
  // grass / reeds / rubble / frost along the crest
  ctx.strokeStyle = `rgba(${tint.map((c) => c + 40).join(',')},0.8)`; ctx.lineWidth = 1;
  // one path for every blade (they never touch, so this looks the same as one stroke per blade)
  ctx.beginPath();
  for (let i = 0; i < W / 9; i++) {
    const x = i * 9 + ((i * 37) % 7), base = gy + 6 + 10 * Math.sin(x / 90 + region) + 6 * Math.sin(x / 33 + region * 2) - (Math.abs(x - G.colX - G.colW / 2) < G.colW * 0.45 ? 8 : 0);
    const hgt = region === 1 ? 9 + (i % 5) * 3 : region === 3 ? 3 : 4 + (i % 3) * 2;
    ctx.moveTo(x, base); ctx.lineTo(x + Math.sin(time * 1.3 + i) * (region === 3 ? 2 : 1), base - hgt);
  }
  ctx.stroke();
  if (region === 2) { ctx.fillStyle = 'rgba(70,70,84,0.9)'; for (const fx of [0.08, 0.92]) { const x = W * fx; ctx.fillRect(x - 6, gy - 30, 12, 40); ctx.fillRect(x - 9, gy - 34, 18, 5); } }
  ctx.restore();
}

function subjectInfo() {
  if (!S) return null;
  const E = S.encounter;
  switch (S.phase) {
    case 'standoff': return { kind: 'shade', id: S.standoff.shadeId };
    case 'spirit': return { kind: 'spirit', id: E.spiritId };
    case 'well': return { kind: 'landmark', id: 'well' };
    case 'shrine': return { kind: 'landmark', id: 'shrine' };
    case 'waystone': case 'ghost': return { kind: 'landmark', id: 'waystone' };
    case 'threshold': return { kind: 'landmark', id: 'threshold' };
    case 'tale': case 'taleResult': return { kind: 'tale' };
    case 'gate': return { kind: 'gate' };
    default: return null;
  }
}
function drawSubject(G, time, a) {
  const s = subjectInfo();
  const sp = subjectPos(G);
  if (vis.banish && vis.banish.p < 1 && vis.banish.id !== 'longdark') drawFragments(ctx, sp.x, sp.y, 130, vis.banish.p);
  if (!s) return;
  ctx.save(); ctx.globalAlpha = a;
  if (s.kind === 'shade') {
    const st = S.standoff;
    const seen = intentSight(S) > 0;
    const intent = currentIntent(st);
    if (!st.boss) {
      const dx = vis.lunge * -30;
      drawShade(ctx, st.shadeId, sp.x + dx + (anim.effects.some((e) => e.kind === 'hit') ? Math.sin(time * 80) * 4 : 0), sp.y + 6, 120, { time, great: st.great, loom: seen && intent === 'L', waver: seen && intent === 'W', reduced: anim.reduced, crack: `rgb(${skyColors(vis.t)[2].join(',')})`, alpha: a });
    }
  } else if (s.kind === 'landmark') drawLandmark(ctx, s.id, sp.x, sp.y + 34, s.id === 'threshold' ? 110 : 90, { time, lit: S.phase !== 'ghost' });
  else if (s.kind === 'tale') {
    drawTaleProp(ctx, S.encounter.taleId, sp.x, sp.y + 8, 76, { time, alpha: a });
  }
  ctx.restore();
}
function drawSubjectLights(G, time, a) {
  const s = subjectInfo();
  if (!s) return;
  const sp = subjectPos(G);
  if (s.kind === 'spirit') drawSpirit(ctx, s.id, sp.x, sp.y + 4, 78, { time, alpha: a, reduced: anim.reduced });
  if (s.kind === 'gate') S.encounter.offers.forEach((id, i) => drawSpirit(ctx, id, G.colX + G.colW * (0.2 + i * 0.3), gateY() - 70 - (i === 1 ? 14 : 0), 50, { time: time + i, alpha: a, reduced: anim.reduced }));
  if (s.kind === 'tale') {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) { const ang = time * 0.5 + i * 0.9; ctx.globalAlpha = a * (0.4 + 0.3 * Math.sin(time * 2 + i)); ctx.drawImage(hueSprite('#e9e4d4'), sp.x + Math.cos(ang) * 26 - 9, sp.y + Math.sin(ang * 1.3) * 18 - 9, 18, 18); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  if (S.phase === 'standoff' && S.standoff.boss) longDarkEyes(time, a, S.standoff, G);
}
// The Long Dark: near-opaque darkness over the upper sky. Its lower edge retreats as its Dread falls;
// it lunges down on a drain and cracks with light on a Flare.
function longDarkMass(time, a, frac, G) {
  const edge = H * (0.1 + 0.3 * clamp(frac, 0, 1)) + vis.darkLunge * H * 0.08;
  const g = ctx.createLinearGradient(0, 0, 0, edge + 60);
  g.addColorStop(0, `rgba(1,2,6,${0.97 * a})`); g.addColorStop(0.75, `rgba(2,3,9,${0.92 * a})`); g.addColorStop(1, 'rgba(2,3,9,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, edge);
  for (let x = W; x >= 0; x -= 12) ctx.lineTo(x, edge + 14 * Math.sin(x / 50 + time * 0.8) + 10 * Math.sin(x / 19 - time * 1.3) + 20 + vis.darkLunge * 20);
  ctx.closePath(); ctx.fill();
  // a cold rim along its lower edge, so the mass reads against the night sky
  ctx.strokeStyle = `rgba(150,165,205,${0.35 * a})`; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let x = W; x >= 0; x -= 12) ctx.lineTo(x, edge + 14 * Math.sin(x / 50 + time * 0.8) + 10 * Math.sin(x / 19 - time * 1.3) + 12 + vis.darkLunge * 20);
  ctx.stroke();
  if (vis.crack > 0.02) { // light breaking through after a Flare
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = `rgba(255,226,168,${0.7 * vis.crack})`; ctx.lineWidth = 2;
    const cx = G.colX + G.colW / 2;
    for (let k = 0; k < 5; k++) { ctx.beginPath(); let x = cx + (k - 2) * 40, y = edge + 20; ctx.moveTo(x, y); for (let j = 0; j < 5; j++) { x += Math.sin(k * 3 + j * 1.7) * 18; y -= edge / 6; ctx.lineTo(x, y); } ctx.stroke(); }
    ctx.restore();
  }
}
// ...and its eyes: a line of pale stars below the HUD that go out as the Dread falls.
function longDarkEyes(time, a, st, G) {
  const frac = st.dread / Math.max(1, st.maxDread);
  const y0 = H * 0.25 + vis.darkLunge * H * 0.06;
  const cx = G.colX + G.colW / 2;
  const n = 9, lit = Math.ceil(frac * n);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const x = cx + (i - (n - 1) / 2) * Math.min(34, G.colW / 11), y = y0 + Math.abs(i - (n - 1) / 2) * 3 + Math.sin(time + i) * 2;
    const on = i < lit;
    ctx.globalAlpha = a * (on ? 0.95 : 0.15);
    ctx.drawImage(hueSprite(on ? '#dfe8ff' : '#556070'), x - 12, y - 12, 24, 24);
    ctx.fillStyle = on ? '#f4f8ff' : '#556070'; ctx.beginPath(); ctx.arc(x, y, on ? 2.6 : 1.4, 0, 6.29); ctx.fill();
  }
  // two great eyes over the middle, narrowing on a Loom
  const intent = st.forcedIntent || st.cycle[st.i % st.cycle.length];
  const open = intent === 'L' ? 0.35 : intent === 'W' ? 1.2 : 0.7;
  for (const sx of [-1, 1]) {
    ctx.globalAlpha = a * 0.85;
    ctx.fillStyle = '#cfd8ee';
    ctx.beginPath(); ctx.ellipse(cx + sx * 38, y0 - 34, 16, 5 * open, sx * 0.08, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}

// ---------------- input ----------------
function onFirstGesture() { audio.init(); audio.setMuted(ui.muted); }
window.addEventListener('pointerdown', (e) => { onFirstGesture(); ui.pointer = e.pointerType || 'mouse'; document.body.dataset.pointer = ui.pointer; }, { capture: true });
window.addEventListener('keydown', (e) => {
  onFirstGesture();
  ui.pointer = 'key'; document.body.dataset.pointer = 'key';
  if (e.target && e.target.tagName === 'INPUT') { if (e.key === 'Enter') { const v = e.target.value.trim(); guardedStart(v || randomSeed(), 'random'); } return; }
  const k = e.key.toLowerCase();
  if (k === 'escape') { if (ui.confirm) { ui.confirm = null; render(); } else if (ui.overlay) { ui.overlay = null; render(); } else if (ui.swapping) { ui.swapping = null; render(); } else if (ui.journalOpen) { ui.journalOpen = false; render(); } return; }
  // number keys and Enter on dialogs and panels: the numbered choice / the primary button
  const panel = el.overlay.classList.contains('on') && el.overlay.querySelector('.panel:not(.titlep)');
  if (panel && !(S && S.phase === 'map' && !ui.overlay && !ui.swapping && !ui.confirm)) {
    keyHints(panel);
    // the end panel ignores keys for a moment, so a key held through the last turn cannot skip the result
    const graceOn = panel.classList.contains('end') && performance.now() - (ui.endShownAt || 0) < END_GRACE_MS;
    const b = graceOn ? null : /^[1-9]$/.test(k) ? panel.querySelector(`button[data-num="${k}"]`) : k === 'enter' && document.activeElement === document.body ? panel.querySelector('button.primary') : null;
    if (graceOn) { e.preventDefault(); return; }
    if (b) { b.click(); e.preventDefault(); return; }
  }
  if (k === 'm') { ui.toggleMute(); return; }
  if (k === 'h') { ui.overlay = ui.overlay === 'help' ? null : 'help'; render(); return; }
  if (!S || ui.screen !== 'game' || ui.overlay || ui.lock || ui.swapping || ui.confirm) return;
  if (k === 'j') { ui.journalOpen = !ui.journalOpen; render(); return; }
  if (S.phase === 'map') {
    if (k === '1' || k === '2' || k === '3') { if (canStepAt(S, +k - 1)) ui.setBright(+k - 1); return; }
    const opts = reachable(S).slice().sort((a, b) => (S.map.nodes[a].lane - S.map.nodes[b].lane));
    if (!opts.length) return;
    const idx = opts.indexOf(ui.selected);
    let pick = null;
    if (k === 'a' || k === 'arrowleft') pick = opts[Math.max(0, idx < 0 ? 0 : idx - 1)];
    if (k === 'd' || k === 'arrowright') pick = opts[Math.min(opts.length - 1, idx < 0 ? opts.length - 1 : idx + 1)];
    if (k === 's' || k === 'arrowup' || k === 'arrowdown') pick = opts[Math.floor(opts.length / 2)];
    if (pick) { ui.selected = pick; render(); e.preventDefault(); return; }
    if (k === 'enter' && ui.selected) { walk(ui.selected); e.preventDefault(); }
  } else if (STAGE_PHASES.has(S.phase)) {
    if (S.phase === 'standoff') {
      const map = { f: 'flare', s: 'shield', l: 'slip' };
      if (map[k]) { const a = legalActions(S).find((x) => x.act === map[k]); if (a) doAct({ type: 'standoff', act: map[k] }); return; }
    }
    if (/^[1-9]$/.test(k)) { const b = el.sheet.querySelector(`button[data-num="${k}"]`); if (b && !b.disabled) { b.click(); e.preventDefault(); } return; }
    if (k === 'enter' && (document.activeElement === document.body || !el.sheet.contains(document.activeElement))) { const b = el.sheet.querySelector('button.primary:not([disabled])'); if (b) { b.click(); e.preventDefault(); } }
  }
});
window.addEventListener('resize', resize);

// ---------------- test hooks ----------------
window.__game = {
  version: VERSION,
  state: () => (S ? JSON.parse(JSON.stringify(S)) : null),
  snapshot: () => (S ? snapshot(S) : null),
  legal: () => (S ? legalActions(S) : []),
  act: (a) => { const ev = doAct(a); if (anim.speed === 0) { settle(); ui.lock = false; render(); } return ev; },
  newRun: (seed, opts = {}) => { const s = startRun(String(seed || randomSeed()), opts.mode || 'random', opts); if (opts.skipIntro) { /* the gate is the intro; nothing else to skip */ } return snapshot(s); },
  autoplay(policy = 'casual', maxActions = 500) {
    const pol = POLICIES[policy] || POLICIES.casual;
    for (let i = 0; i < maxActions && S && S.phase !== 'won' && S.phase !== 'lost'; i++) {
      const a = pol(S, legalActions(S), {});
      if (!a) break;
      const c = { ...a }; delete c.preview;
      doAct(c);
      if (anim.speed === 0) { settle(); ui.lock = false; }
    }
    render();
    return S ? snapshot(S) : null;
  },
  step(policy = 'casual') {
    if (!S || S.phase === 'won' || S.phase === 'lost') return null;
    const a = (POLICIES[policy] || POLICIES.casual)(S, legalActions(S), {});
    const c = { ...a }; delete c.preview;
    doAct(c);
    if (anim.speed === 0) { settle(); ui.lock = false; render(); }
    return c;
  },
  // the action a policy would take now, without taking it (lets a playtest click the matching button)
  decide(policy = 'heuristic') {
    if (!S || S.phase === 'won' || S.phase === 'lost') return null;
    const a = (POLICIES[policy] || POLICIES.casual)(S, legalActions(S), {});
    const raw = { ...a }; delete raw.preview;
    const sp = raw.spirit || (S.phase === 'spirit' && S.encounter ? S.encounter.spiritId : null);
    return { ...raw, raw, spiritName: sp && SPIRIT[sp] ? SPIRIT[sp].name : null, releaseName: raw.release && SPIRIT[raw.release] ? SPIRIT[raw.release].name : null, boonName: raw.boon ? BOON[raw.boon].name : null };
  },
  visual: () => ({ endAge: ui.endShownAt ? Math.round(performance.now() - ui.endShownAt) : null, gateY: S && S.phase === 'gate' ? gateY() : undefined, glowR: vis.glowR, t: vis.t, stage: vis.stage, bright: ui.bright, lane: { ...lane } }),
  forecast: () => (S ? thresholdForecast(S) : null),
  leaveRun: () => ui.leaveRun(),
  abandon: () => ui.abandon(),
  hover: () => ui.hover,
  setSpeed: (x) => { anim.speed = x; if (x === 0) { settle(); ui.lock = false; ui.endHold = false; render(); } },
  setTime: (t) => { vis.tOverride = t === null || t === undefined ? null : t; },
  screen: () => screenName(),
  toTitle: () => ui.toTitle(),
  showOverlay: (n) => showOverlay(n),
  audio: () => ({ state: audio.state, master: audio.masterGain, muted: ui.muted, level: audio.level() }),
  storage: { clear: () => store.clear(), dump: () => store.dump() },
};

// ---------------- boot ----------------
initSprites();
resize();
requestAnimationFrame(frame);
