// Boot, screen state machine, frame loop and fixed-step accumulator.
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';
import { pose, toLocal } from '../core/blocks.js';
import { newRun, stepRun, placeOn, heightOf, bestHeightOf, duskFraction, ticksLeft } from '../core/sim.js';
import { FULL_WINDOW } from '../core/solver.js';
import { driveRoute } from '../core/runner.js';
import { jumpWindow, jumpIdxs } from '../core/solver.js';
import { generateTowerSteps, towerToJSON, towerFromJSON, towerToFullJSON } from '../core/generator.js';
import { handle as serviceHandle } from '../core/service.js';
import { sanitizeName, makeBlock, MESSAGES } from '../core/placement.js';
import { multiplier, medal, pendingPoints, isPlacedCheckpoint } from '../core/scoring.js';
import { encodeGhost, decodeGhost, sampleGhost } from '../core/ghost.js';
import { makeLocalStore, MemoryStore } from '../core/storage.js';
import { utcDateString, dailySeed, dailyId, seedId, seedFromText, FIRST_CLIMB } from '../core/daily.js';
import { advanceClock, frameDt } from '../core/frameclock.js';
import { makeView, CameraFeel } from './render.js';
import { makeInput } from './input.js';
import { AudioEngine } from './audio.js';
import { makeHud, fmtTime } from './hud.js';
import { showScreen, showOverlay, fillSummit, fillNight } from './screens.js';
import { makeBuildUI } from './build-ui.js';
import { installTestHooks } from './testhooks.js';
import { makePerfHud } from './perfhud.js';

const DT = 1 / CFG.tick.hz;
const TPB = CFG.tick.perBeat;
const $ = (id) => document.getElementById(id);
const stage = $('stage');

// ---------------------------------------------------------------- storage and settings
// Lasting notices live in their own line under the title status, which setStatus('') does not
// clear; the storage warning is also toasted once when the first run starts (review fix).
let storageWarned = false, storageToastDone = false;
const notices = new Map();
function setNotice(key, text) {
  if (text) notices.set(key, text); else notices.delete(key);
  const el = document.getElementById('titleNotice');
  if (el) el.textContent = Array.from(notices.values()).join(' ');
}
const STORAGE_MSG = 'Progress cannot be saved in this browser: records and added blocks last only until you close the page.';
function storageFailed() {
  if (storageWarned) return; storageWarned = true;
  setTimeout(() => setNotice('storage', STORAGE_MSG), 0);
}
let ls = null;
try { ls = window.localStorage; } catch (e) { ls = null; }
const store = ls ? makeLocalStore(ls, storageFailed) : (storageFailed(), MemoryStore());

// A coarse primary pointer means a phone or tablet: Low quality and the touch controls by default.
// Whether the touch controls show is decided by the last real input (input.js st.touchUI).
const isTouchDevice = matchMedia('(pointer: coarse)').matches;
const settings = {
  muted: false, quality: isTouchDevice ? 'low' : 'high', sensitivity: 1, invertY: false, reduceMotion: false,
  ghost: true, practice: false, signature: '', hintsSeen: false, autoLowDone: false,
};
function saveSettings() { store.putSettings({ ...settings }).catch(() => {}); }
// Stored settings and records are untrusted: wrong types or ranges fall back to defaults (review fix).
function cleanSettings(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object') return out;
  if (saved.quality === 'high' || saved.quality === 'low') out.quality = saved.quality;
  for (const k of ['muted', 'invertY', 'reduceMotion', 'ghost', 'practice', 'hintsSeen', 'autoLowDone', 'firstClimbDone']) if (typeof saved[k] === 'boolean') out[k] = saved[k];
  const sens = Number(saved.sensitivity);
  if (Number.isFinite(sens)) out.sensitivity = Math.min(2, Math.max(0.5, sens));
  if (typeof saved.signature === 'string') out.signature = sanitizeName(saved.signature) || '';
  return out;
}
const MAX_RECORD = 1e9;
const num = (v, max = MAX_RECORD) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max ? n : 0; };
function cleanRecord(r) {
  if (!r || typeof r !== 'object') return null;
  return { ...r, bestHeight: num(r.bestHeight, 1e4), bestScore: num(r.bestScore), bestTicks: Math.round(num(r.bestTicks)), bestTicksPlaced: Math.round(num(r.bestTicksPlaced, 1e4)) };
}
const getRecord = async (id) => cleanRecord(await store.get(id));

// ---------------------------------------------------------------- systems
const view = makeView(stage, isTouchDevice);
const audio = new AudioEngine();
const hud = makeHud();
const feel = new CameraFeel();
const camera = view.camera;
// ?perf=1 shows frame times and draw calls (src/shell/perfhud.js); off, it is never created.
const perfHud = new URLSearchParams(location.search).get('perf') === '1' ? makePerfHud(view) : null;

const S = {
  screen: 'title', overlay: null, tower: null, info: null, run: null,
  acc: 0, manual: false, held: null, yaw: 0, pitch: -0.08,
  prev: { x: 0, y: 0, z: 0 }, worldTick: 0, worldAlpha: 0, duskOverride: null,
  record: null, ghost: null, pendingRestart: false, winAt: 0, lastFrame: 0,
  fadeUntil: 0, fwSum: 0, fwN: 0, frameWindowStart: 0, hintsShown: new Set(), buildResult: null, buildTimer: 0, buildSeq: 0, loadToken: 0,
  buildBlock: null, signedBlock: null, titleTower: null, loadingJob: null, rotateDismissed: false, lastHeightMax: 0,
};

const input = makeInput(stage, {
  onRestart() { if (S.screen === 'play' && S.run && S.run.mode === 'play') S.pendingRestart = true; },
  onPause(code) {
    if (S.overlay === 'howto') closeHow();
    else if (S.screen === 'play') pause();
    else if (S.screen === 'pause' && code === 'KeyP') resume();
  },
  onMute() { toggleMute(); },
  onQuality() { if (S.screen !== 'build') toggleQuality(); },
  onGhost() { settings.ghost = !settings.ghost; saveSettings(); syncToggles(); hud.toast(settings.ghost ? 'GHOST ON' : 'GHOST OFF'); },
  onHelp() { if (S.screen === 'play') { pause(); } openHow(); },
  onLockChange(locked, was) {
    if (!locked && was && S.screen === 'play' && S.run && S.run.mode === 'play' && !S.manual) pause();
    syncTouchUI();
  },
  onTouchUI() { syncTouchUI(); },
});
const touchUI = () => input.st.touchUI;
function syncTouchUI() {
  const playing = S.screen === 'play';
  document.body.classList.toggle('touch-ui', touchUI());
  $('touch').classList.toggle('hidden', !(playing && touchUI()));
  $('clickToPlay').classList.toggle('hidden', !playing || input.st.locked || touchUI() || (S.run && S.run.mode !== 'play'));
  $('sensLabel').textContent = touchUI() ? 'Look sensitivity' : 'Mouse sensitivity';
}

// ---------------------------------------------------------------- towers
const memTowerJSON = new Map();
let worker = null, jobSeq = 0;
const jobs = new Map();
function getWorker() {
  if (worker === false) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./gen-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const j = jobs.get(e.data.job); if (!j) return;
      if (e.data.progress != null) j.onProgress(e.data.progress);
      if (e.data.done) { jobs.delete(e.data.job); j.resolve(e.data.json); }
      if ('result' in e.data) { jobs.delete(e.data.job); j.resolve(e.data.result); }
      if (e.data.error) { jobs.delete(e.data.job); j.reject(new Error(e.data.error)); }
    };
    worker.onerror = (e) => {
      console.warn('Generator worker failed; working on the main thread.', e.message || e);
      worker = false;
      for (const [k, j] of jobs) {
        jobs.delete(k);
        if (j.msg) runServiceHere(j.msg).then(j.resolve, j.reject);
        else generateSliced(j.seed, j.id, j.onProgress, j.sections).then(j.resolve, j.reject);
      }
    };
  } catch (e) { worker = false; return null; }
  return worker;
}
function generateSliced(seed, id, onProgress, sections) {
  return new Promise((resolve, reject) => {
    const it = generateTowerSteps(seed, id, sections ? { sections } : {});
    const slice = () => {
      const t0 = performance.now();
      try {
        while (performance.now() - t0 < 12) {
          const r = it.next();
          if (r.done) { resolve(towerToJSON(r.value)); return; }
          onProgress(r.value.progress);
        }
      } catch (e) { reject(e); return; }
      setTimeout(slice, 0);
    };
    slice();
  });
}
function generateJSON(seed, id, onProgress, sections) {
  const w = getWorker();
  if (!w) return generateSliced(seed, id, onProgress, sections);
  return new Promise((resolve, reject) => {
    const job = ++jobSeq;
    jobs.set(job, { resolve, reject, onProgress, seed, id, sections });
    w.postMessage({ seed, id, job, sections });
  });
}
// Placement work (re-validating stored blocks, build-mode checks, placing) runs in the worker too:
// it costs about 0.1 s per block and grew with every block added (review fix).
function runServiceHere(msg) {
  return new Promise((resolve, reject) => setTimeout(() => { try { resolve(serviceHandle(msg)); } catch (e) { reject(e); } }, 0));
}
function callService(msg) {
  const w = getWorker();
  if (!w) return runServiceHere(msg);
  return new Promise((resolve, reject) => {
    const job = ++jobSeq;
    jobs.set(job, { resolve, reject, msg });
    w.postMessage({ ...msg, job });
  });
}
const inflight = new Map();
async function baseTowerJSON(seed, id, onProgress, sections) {
  if (memTowerJSON.has(id)) return memTowerJSON.get(id);
  const cached = store.getTowerCache(id);
  if (cached) {
    try {
      const t = JSON.parse(cached);
      if (t.generatorVersion === CFG.tower.generatorVersion && t.seed === seed) { memTowerJSON.set(id, cached); return cached; }
    } catch (e) { /* regenerate */ }
  }
  if (!inflight.has(id)) {
    const listeners = new Set();
    const p = generateJSON(seed, id, (x) => { for (const l of listeners) l(x); }, sections);
    inflight.set(id, { p, listeners });
    p.then((json) => { memTowerJSON.set(id, json); store.putTowerCache(id, json); inflight.delete(id); }, () => inflight.delete(id));
  }
  const f = inflight.get(id);
  if (onProgress) f.listeners.add(onProgress);
  return f.p;
}
// Validated towers (with their placed blocks), keyed by tower id and the exact stored chain, so CLIMB
// AGAIN and the title do not re-validate an unchanged chain.
const validated = new Map();
async function loadTower(info, onProgress, onStage) {
  const json = await baseTowerJSON(info.seed, info.id, onProgress, info.sections);
  const stored = await store.list(info.id);
  if (!stored.length) { validated.delete(info.id); return towerFromJSON(json); }
  const key = json.length + ':' + JSON.stringify(stored);
  const hit = validated.get(info.id);
  if (hit && hit.key === key) return towerFromJSON(hit.json);
  if (onStage) onStage(stored.length);
  const res = await callService({ type: 'load', id: info.id, json, stored });
  let keep = stored;
  if (res.dropped.length) {
    console.warn(`One More Block: ${res.dropped.length} stored block(s) failed re-validation and were dropped`, res.dropped);
    setNotice('dropped', `${res.dropped.length} stored added block${res.dropped.length === 1 ? '' : 's'} on ${info.mode === 'daily' ? "today's tower" : info.mode === 'first' ? 'the first climb' : 'this tower'} could not be proven reachable and ${res.dropped.length === 1 ? 'was' : 'were'} removed.`);
    // Keep storage in step with the playable chain, or every later append would conflict forever.
    const t = await store.truncate(info.id, res.accepted, stored.length);
    if (t.ok) keep = stored.slice(0, res.accepted);
  }
  validated.set(info.id, { key: json.length + ':' + JSON.stringify(keep), json: res.json });
  return towerFromJSON(res.json);
}
function todayInfo() {
  const date = utcDateString(new Date());
  return { mode: 'daily', seed: dailySeed(date), id: dailyId(date), date };
}
const towerName = (info) => (info.mode === 'daily' ? "Today's tower" : info.mode === 'first' ? 'First climb' : 'Seed ' + info.seed);
function firstInfo() { return { ...FIRST_CLIMB, sections: FIRST_CLIMB.sections.slice() }; }
function seedInfo(seed) { seed = seed >>> 0; return { mode: 'seed', seed, id: seedId(seed) }; }
function randomSeed() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; }

function useTower(tower) {
  S.tower = tower;
  view.monoliths.setTower(tower);
  view.needle.setHeight(tower.blocks[tower.topId].y + 20);
}

// ---------------------------------------------------------------- settings toggles
function syncToggles() {
  const set = (id, on, txt) => { const b = $(id); b.setAttribute('aria-pressed', String(on)); if (txt) b.textContent = txt; };
  set('tglPractice', settings.practice, `PRACTICE: ${settings.practice ? 'ON' : 'OFF'}`);
  set('tglSound', !settings.muted, `SOUND: ${settings.muted ? 'OFF' : 'ON'}`); set('tglSound2', !settings.muted, settings.muted ? 'OFF' : 'ON');
  set('tglQuality', quality() === 'high', `QUALITY: ${quality().toUpperCase()}`);
  set('tglQuality2', quality() === 'high', quality().toUpperCase());
  set('tglInvert', settings.invertY, settings.invertY ? 'ON' : 'OFF');
  set('tglMotion', settings.reduceMotion, settings.reduceMotion ? 'ON' : 'OFF');
  set('tglGhost', settings.ghost, settings.ghost ? 'ON' : 'OFF');
  $('sens').value = settings.sensitivity; $('sensVal').textContent = `${Number(settings.sensitivity).toFixed(1)}x`;
  $('muteX').classList.toggle('hidden', !settings.muted); $('muteWaves').classList.toggle('hidden', settings.muted);
  input.st.sensitivity = settings.sensitivity; input.st.invertY = settings.invertY; feel.reduce = settings.reduceMotion;
}
function toggleMute() { settings.muted = !settings.muted; audio.setMuted(settings.muted); saveSettings(); syncToggles(); }
// autoLow: the frame-rate watcher (watchFrameRate) switched this session to Low. It is not saved,
// so settings.quality keeps the player's own choice. watchOff: the player picked a quality by hand
// after that, so the watcher leaves this session alone.
let autoLow = false, watchOff = false;
const quality = () => (autoLow ? 'low' : settings.quality);
function setQuality(q, why) {
  if (autoLow) watchOff = true;
  autoLow = false; settings.quality = q; view.setQuality(q); saveSettings(); syncToggles();
  if (why) hud.toast(why);
}
function toggleQuality() { setQuality(quality() === 'high' ? 'low' : 'high'); hud.toast(`QUALITY: ${settings.quality.toUpperCase()}`); }

// ---------------------------------------------------------------- screens
function setStatus(t) { $('titleStatus').textContent = t || ''; }
function setScreen(name) {
  S.screen = name;
  showScreen(['title', 'loading', 'pause', 'summit', 'night', 'signed'].includes(name) ? name : null);
  const playing = name === 'play';
  hud.show(playing || name === 'pause' || name === 'build' || name === 'signed');
  $('hud').classList.toggle('build', name === 'build');
  $('hud').classList.toggle('labels-only', name === 'signed');
  input.setMode(playing ? 'play' : name === 'build' ? 'build' : 'menu');
  syncTouchUI();
  if (name !== 'build') build.close();
  if (name === 'title') syncFirstClimb();
  updateRotate();
}
function openHow() {
  S.overlay = 'howto'; showOverlay('howto', true);
  $('howto').scrollTop = 0; $('howto').querySelector('.panel').scrollTop = 0;
  $('pause').classList.add('under');                   // the pause menu must not show through
}
function closeHow() { S.overlay = null; showOverlay('howto', false); $('pause').classList.remove('under'); }
// Pause only a live run: in the moment between landing on the top and the Summit screen (or after
// night) there is nothing to pause, and pausing there used to lose the Summit screen (review fix).
function pause() {
  if (S.screen !== 'play' || !S.run || S.run.mode !== 'play') return;
  setScreen('pause');
  const r = S.run;
  $('pauseInfo').textContent = `${towerName(S.info)} - ${r.tower.route.length - 1} jumps, ${r.tower.placedCount} added blocks.`;
  const lost = pendingPoints(r.score);
  $('pauseWarn').textContent = lost > 0 ? `Leaving the run loses +${Math.round(100 * r.score.pending).toLocaleString('en-US')} x${multiplier(r.score).toFixed(2)} = ${lost.toLocaleString('en-US')} unbanked points.` : '';
}
function resume() {
  if (S.screen !== 'pause') return;
  const run = S.run;
  if (run && run.mode === 'won') { setScreen('summit'); return; }
  if (run && run.mode === 'night') { setScreen('night'); return; }
  setScreen('play');
  input.requestLock();
  S.acc = 0; audio.resync();
}
// Turning a phone to portrait mid-run pauses the run under the prompt; turning back (or PLAY IN
// PORTRAIT) resumes it (review fix: the run used to keep ticking under the overlay).
function updateRotate() {
  const portrait = innerHeight > innerWidth * 1.1;
  const ask = isTouchDevice && portrait && !S.rotateDismissed;
  if (ask && S.screen === 'play' && S.run && S.run.mode === 'play') { pause(); S.rotatePaused = true; }
  if (!ask && S.rotatePaused) { S.rotatePaused = false; if (S.screen === 'pause') resume(); }
  if (S.screen !== 'pause') S.rotatePaused = false;
  showOverlay('rotate', ask && (S.screen === 'play' || S.screen === 'title' || (S.screen === 'pause' && S.rotatePaused)));
}
addEventListener('resize', updateRotate);

// First visit: the short first climb leads the menu, so a new player reaches the summit and the
// ONE MORE BLOCK build panel in their first session. After its first summit, today's tower leads.
function syncFirstClimb() {
  const first = !settings.firstClimbDone;
  $('btnFirst').classList.toggle('primary', first); $('btnDaily').classList.toggle('primary', !first);
  const menu = $('btnDaily').parentElement;
  if (first && menu.firstElementChild !== $('btnFirst')) menu.insertBefore($('btnFirst'), $('btnDaily'));
  if (!first && $('btnDaily').nextElementSibling !== $('btnFirst')) menu.insertBefore($('btnFirst'), $('btnDaily').nextElementSibling);
}
async function refreshTitle() {
  const info = todayInfo();
  const rec = await getRecord(info.id);
  const n = S.titleTower && S.titleTower.id === info.id ? S.titleTower.placedCount : (await store.list(info.id)).length;
  $('dailySub').textContent = `${info.date} - ${n} block${n === 1 ? '' : 's'} added`;
  syncFirstClimb();
  $('titleBests').textContent = rec && (rec.bestHeight || rec.bestScore) ? `Today: best height ${(rec.bestHeight || 0).toFixed(1)} m${rec.bestTicks ? ` - best time ${fmtTime(rec.bestTicks)}` : ''}${rec.bestScore ? ` - best score ${Math.round(rec.bestScore).toLocaleString('en-US')}` : ''}` : 'No climbs of today\'s tower yet.';
}

// Best height and best score are kept for every run end, including leaving or restarting (review fix).
async function saveProgress(run) {
  if (!run || run.practice) return { newHeight: false, newScore: false, rec: null };
  const tower = run.tower, height = Math.max(0, bestHeightOf(run)), score = run.score.banked;
  const old = (await getRecord(tower.id)) || {};
  const rec = { ...old };
  const newHeight = height > (old.bestHeight || 0) + 1e-6, newScore = score > (old.bestScore || 0);
  if (newHeight) rec.bestHeight = height;
  if (newScore) rec.bestScore = score;
  if (newHeight || newScore) await store.put(tower.id, rec);
  const glob = (await getRecord('_global')) || {};
  if (height > (glob.bestHeight || 0) || score > (glob.bestScore || 0)) {
    await store.put('_global', { ...glob, bestHeight: Math.max(glob.bestHeight || 0, height), bestScore: Math.max(glob.bestScore || 0, score) });
  }
  return { newHeight, newScore, rec, old };
}
function leaveRun() { const r = S.run; if (r && r.mode === 'play') saveProgress(r).catch(() => {}); }

function goTitle() {
  leaveRun();
  S.loadToken++;
  S.run = null;
  setScreen('title');
  audio.resetMusic();
  refreshTitle();
  const info = todayInfo();
  if (S.titleTower && S.titleTower.id === info.id) useTower(S.titleTower);
  else loadTitleTower();
}
async function loadTitleTower() {
  const info = todayInfo();
  try {
    setStatus("Raising today's tower...");
    const t = await loadTower(info);
    S.titleTower = t;
    if (S.screen === 'title') { useTower(t); refreshTitle(); }
    setStatus('');
  } catch (e) { console.error(e); setStatus('Could not raise the tower: ' + e.message); }
}

// ---------------------------------------------------------------- runs
async function startRun(info, practice) {
  audio.init(); audio.setMuted(settings.muted);
  leaveRun();
  S.info = info;
  const token = ++S.loadToken;
  setScreen('loading');
  $('loadBar').style.width = '0%'; $('loadPct').textContent = '0 %'; $('loadWhat').textContent = 'Proving every jump';
  let tower;
  try {
    tower = await loadTower(info, (p) => { if (token !== S.loadToken) return; $('loadBar').style.width = `${(p * 100).toFixed(0)}%`; $('loadPct').textContent = `${(p * 100).toFixed(0)} %`; },
      (n) => { if (token === S.loadToken) $('loadWhat').textContent = `Checking ${n} added block${n === 1 ? '' : 's'}`; });
  } catch (e) {
    if (token !== S.loadToken) return;
    console.error(e); setScreen('title'); setStatus('Could not raise the tower: ' + e.message); return;
  }
  if (token !== S.loadToken) return;                   // cancelled: the result is ignored
  $('loadBar').style.width = '100%'; $('loadPct').textContent = '100 %';
  if (info.mode === 'daily') S.titleTower = tower;
  beginRun(tower, practice);
}
function beginRun(tower, practice) {
  useTower(tower);
  S.run = newRun(tower, { practice });
  S.yaw = S.run.dir; S.pitch = -0.12;
  S.prev = { x: S.run.player.x, y: S.run.player.y, z: S.run.player.z };
  S.acc = 0; S.worldTick = 0; S.pendingRestart = false; S.winAt = 0; S.hintsShown = new Set(); S.aheadFrom = null;
  S.fwSum = 0; S.fwN = 0; S.frameWindowStart = performance.now() + 1000;   // the first second (warm-up) does not count
  audio.resetMusic();
  getRecord(tower.id).then((r) => { S.record = r; hud.setBest(r ? r.bestHeight || 0 : 0); });
  S.ghost = null;
  store.getGhost(tower.id).then((g) => { S.ghost = g ? decodeGhost(g) : null; });
  setScreen('play');
  if (storageWarned && !storageToastDone) { storageToastDone = true; hud.toast('PROGRESS CANNOT BE SAVED', 'bad'); }
  if (!settings.hintsSeen) hud.hint(touchUI() ? 'Left thumb moves, right thumb looks. Hold JUMP for height.' : 'Click to look. WASD to move. SPACE to jump - hold for height.', 9000);
  input.requestLock();
}

function moveInput() {
  if (S.held) return S.held;
  const m = input.move();
  const c = Math.cos(S.yaw), s = Math.sin(S.yaw);
  let mx = m.f * c - m.r * s, mz = m.f * s + m.r * c;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (len < 0.05) { mx = 0; mz = 0; }
  return { mx, mz, jump: m.jump, sprint: m.sprint };
}

function stepOnce() {
  const run = S.run;
  if (!run || run.mode !== 'play') return [];
  const m = moveInput();
  const inp = { mx: m.mx || 0, mz: m.mz || 0, jump: !!m.jump, sprint: !!m.sprint, restart: S.pendingRestart, yaw: S.yaw };
  S.pendingRestart = false;
  S.prev.x = run.player.x; S.prev.y = run.player.y; S.prev.z = run.player.z;
  const ev = stepRun(run, inp);
  S.worldTick = run.tick;
  handleEvents(ev);
  return ev;
}

// One flag per hint (not an increasing step), queued behind a hint that is still on screen (review fix).
function hintOnce(key, text) { if (!settings.hintsSeen && !S.hintsShown.has(key)) { S.hintsShown.add(key); hud.hint(text, 7000, true); } }

function handleEvents(events) {
  const run = S.run;
  for (const e of events) {
    switch (e.type) {
      case 'land': {
        const b = run.tower.blocks[e.block];
        view.monoliths.landFlash(e.block);
        feel.landed(e.impactVy || 0);
        if (b.role !== 'rest' && b.role !== 'start' && b.role !== 'summit') audio.landing(e.degree, e.onBeat, e.streak);
        if (e.onBeat && e.chainGain === 2) {
          hud.toast(e.streak >= 2 ? `ON BEAT x${e.streak}${e.streakPoints ? ' +' + e.streakPoints : ''}` : 'ON BEAT', 'beat', 'beat');
          hintOnce('beat', 'Jump on the tick: an on-beat jump plays a harmony, doubles your chain step and builds a beat streak.');
        }
        const ri = run.tower.route.indexOf(b.id);
        if (ri === 3) hintOnce('sprint', touchUI() ? 'Push the stick all the way to sprint for long gaps.' : 'SHIFT to sprint for long gaps.');
        if (b.restOf != null && ri > 0) { hintOnce('rest', 'Rest platforms bank your points and save your place. Skipping one keeps your multiplier.'); restPreview(b); }
        if (b.kind === 'still') { const nb = run.tower.blocks[b.next]; if (nb && nb.kind === 'slider') hintOnce('slider', 'Sliders move on the beat. Watch one from here, then go when it comes to you.'); }
        if (b.kind !== 'sinker') { const nb = run.tower.blocks[b.next]; if (nb && nb.kind === 'sinker') hintOnce('sinker', 'Sinkers start out of reach. Board one while it is down and it lifts you up.'); }
        if (b.kind === 'rotor') hintOnce('rotor', 'Rotors turn you with them - your view stays put. Cross when the plank points your way.');
        if (b.kind === 'breather') hintOnce('breather', 'Breathers shrink to a small core and regrow. Stay near the middle.');
        break;
      }
      case 'bank':
        if (e.points > 0) { hud.toast(`BANKED +${e.points.toLocaleString('en-US')}`, 'bank'); }
        audio.bank();
        break;
      case 'checkpoint':
        if (!events.some((x) => x.type === 'bank' && x.points > 0)) hud.toast('CHECKPOINT', 'bank');
        break;
      case 'fall':
        fade();
        hud.toast(e.reason === 'restart' ? (e.lost ? `RESTART - lost ${e.lost.toLocaleString('en-US')}` : 'BACK TO CHECKPOINT') : `FELL - lost ${e.lost.toLocaleString('en-US')}`, 'bad');
        audio.fall();
        S.yaw = run.dir; S.pitch = -0.12;
        S.prev.x = run.player.x; S.prev.y = run.player.y; S.prev.z = run.player.z;
        break;
      case 'win':
        audio.win();
        S.winAt = performance.now() + 900;
        finishRun('won');
        break;
      case 'night':
        audio.night();
        finishRun('night');
        break;
    }
  }
}

function fade() {
  const f = $('fade');
  f.style.opacity = 0.85;
  setTimeout(() => { f.style.opacity = 0; }, 250);
}

// A Rest decision, shown on the junction: what banking pays now and what skipping carries on into.
function restPreview(junction) {
  const run = S.run, t = run.tower;
  if (run.practice || run.score.pending <= 0) return;
  const ri = t.route.indexOf(junction.id);
  let n = 0, tight = Infinity;
  for (let k = ri + 1; k < t.route.length; k++) {
    const b = t.blocks[t.route[k]]; n++;
    if (b.sol && b.sol.w < tight) tight = b.sol.w;
    if (b.restOf != null || b.role === 'summit') break;
  }
  const tightTxt = tight >= FULL_WINDOW ? 'no timed jumps' : `tightest jump ${tight} ms`;
  hud.decision(`Bank +${pendingPoints(run.score).toLocaleString('en-US')} on the Rest - or carry x${multiplier(run.score).toFixed(2)} on (${n} blocks, ${tightTxt})`, 3500);
}

async function finishRun(how) {
  const run = S.run, tower = run.tower;
  const height = bestHeightOf(run);
  const prog = await saveProgress(run);
  const old = prog.old || {}, rec = prog.rec ? { ...prog.rec } : {};
  const newScore = prog.newScore, newHeight = prog.newHeight;
  let newTime = false;
  if (!run.practice && how === 'won') {
    // A best time belongs to the tower as it was: once blocks are added it is superseded (review fix).
    const sameTower = (old.bestTicksPlaced || 0) === tower.placedCount;
    if (!old.bestTicks || !sameTower || run.winTick < old.bestTicks) {
      rec.bestTicks = run.winTick; rec.bestTicksPlaced = tower.placedCount; newTime = true;
      await store.put(tower.id, rec);
      store.putGhost(tower.id, { ...encodeGhost(run.ghost), placed: tower.placedCount }).catch(() => {});
      const glob = (await getRecord('_global')) || {};
      await store.put('_global', { ...glob, bestTicks: Math.min(glob.bestTicks || Infinity, run.winTick) });
    }
  }
  settings.hintsSeen = true;
  if (how === 'won' && S.info && S.info.mode === 'first') settings.firstClimbDone = true;
  saveSettings();
  if (how === 'won') {
    const canPlace = !run.practice && tower.placedCount < CFG.placement.maxPlaced;
    fillSummit({
      banked: run.score.banked, timeBonus: run.score.timeBonus, ticks: run.winTick, parTicks: tower.parTicks, falls: run.falls,
      medal: run.practice ? null : medal(run.winTick, tower.parTicks), newScore, newTime, practice: run.practice,
      placed: tower.placedCount, canPlace,
      placeNote: run.practice ? 'Blocks cannot be placed in practice mode.' : tower.placedCount >= CFG.placement.maxPlaced ? MESSAGES.limit
        : S.info.mode === 'first' ? 'Add your signed block to the top of this tower. Then try today\'s full tower.' : '',
    });
    const wait = Math.max(0, S.winAt - performance.now());
    setTimeout(() => { if (S.run === run && (S.screen === 'play' || S.screen === 'pause')) setScreen('summit'); }, wait);
  } else {
    fillNight({ height, banked: run.score.banked, lost: pendingPoints(run.score), bestHeight: Math.max(height, old.bestHeight || 0), newHeight, newScore, falls: run.falls,
      streak: run.score.bestStreak });
    setTimeout(() => { if (S.run === run && (S.screen === 'play' || S.screen === 'pause')) setScreen('night'); }, 600);
  }
}

// ---------------------------------------------------------------- build mode
const build = makeBuildUI({
  onChange() { scheduleValidate(); },
  onName() { showBuildResult(); },
  onConfirm(name) { confirmBuild(name); },
  onCancel() { view.buildGhost.set(null); setScreen('summit'); },
  onSuggest(sug) { build.set({ gap: sug.gap, rise: sug.rise }); },
});
function openBuild() {
  if (!S.run || S.run.mode !== 'won') return false;
  if (S.run.practice || S.tower.placedCount >= CFG.placement.maxPlaced) return false;
  setScreen('build');
  const top = S.tower.blocks[S.tower.topId];
  S.yaw = Math.atan2(top.z, top.x);          // face away from the Needle: open air
  S.pitch = -0.25;
  S.buildResult = null;
  callService({ type: 'set', id: S.tower.id, json: towerToFullJSON(S.tower) }).catch(() => {});
  build.setDir(S.yaw);
  build.open(settings.signature);
  return true;
}
function scheduleValidate() {
  clearTimeout(S.buildTimer);
  S.buildSeq++;                                  // any result still on its way is stale now
  S.buildResult = null;
  build.setStatus('wait', 'Checking...', '', false);
  updateBuildGhost(null);
  S.buildTimer = setTimeout(() => { validateBuild(); }, 150);
}
function updateBuildGhost(valid) {
  const top = S.tower.blocks[S.tower.topId];
  const b = makeBlock(top, build.params);
  b.id = -1;
  S.buildBlock = b;
  view.buildGhost.set(b, valid);
}
// Validation runs in the worker; only the answer for the latest panel state is shown.
function validateBuild() {
  if (S.screen !== 'build') return Promise.resolve(null);
  build.setDir(S.yaw);
  const seq = ++S.buildSeq, params = { ...build.params };
  return callService({ type: 'validate', id: S.tower.id, placedCount: S.tower.placedCount, params, name: build.name, suggest: true }).then((r) => {
    if (seq !== S.buildSeq || S.screen !== 'build') return null;
    if (r.stale) { S.buildResult = null; build.setStatus('wait', 'Checking...', '', false); return null; }
    S.buildResult = { ...r, params };
    showBuildResult();
    return r;
  });
}
// Two lines: the solver's verdict, then what is still needed (the signature).
function showBuildResult() {
  const r = S.buildResult;
  if (!r || S.screen !== 'build') return;
  const blockOk = r.ok || r.code === 'name';
  updateBuildGhost(blockOk);
  const named = sanitizeName(build.name) !== null;
  if (blockOk) {
    const verdict = r.windowMs >= FULL_WINDOW ? 'Reachable - any time' : `Reachable - ${r.windowMs} ms window`;
    build.setStatus(named ? 'ok' : 'need', verdict, named ? '' : 'Add your signature to confirm (1 to 16 letters or digits).', named, null);
  } else build.setStatus('bad', r.message, '', false, r.suggestion || null);
}
async function confirmBuild(name) {
  if (typeof name === 'string') $('sigInput').value = name;
  if (S.screen !== 'build') return { ok: false, message: 'not in build mode' };
  const author = sanitizeName($('sigInput').value);
  if (author === null) { showBuildResult(); return { ok: false, message: MESSAGES.name }; }
  const tower = S.tower, seq = tower.placedCount + 1;
  build.setStatus('wait', 'Proving the tower with your block...', '', false);
  S.buildSeq++;
  let r;
  try {
    r = await callService({ type: 'place', id: tower.id, placedCount: tower.placedCount, params: { ...build.params, dir: S.yaw }, name: author, seq, placedAt: new Date().toISOString() });
  } catch (e) { console.error(e); build.setStatus('bad', 'Could not check the block: ' + e.message, '', false); return { ok: false, message: e.message }; }
  if (!r.ok) { S.buildResult = { ok: false, code: r.code, message: r.message, windowMs: 0 }; showBuildResult(); return { ok: false, message: r.message }; }
  settings.signature = author; saveSettings();
  const res = await store.append(tower.id, r.stored, seq);
  if (!res.ok) {
    // Someone else added a block first: reload the chain and ask the player to place again.
    const fresh = await loadTower(S.info);
    useTower(fresh); S.run.tower = fresh; S.tower = fresh;
    callService({ type: 'set', id: fresh.id, json: towerToFullJSON(fresh) }).catch(() => {});
    build.setStatus('bad', 'Someone added a block first - place yours again.', '', false);
    return { ok: false, message: 'conflict' };
  }
  const placed = towerFromJSON(r.json);
  const stored = await store.list(tower.id);
  const base = await baseTowerJSON(S.info.seed, S.info.id, null, S.info.sections);
  validated.set(tower.id, { key: base.length + ':' + JSON.stringify(stored), json: r.json });
  S.run.tower = placed; S.tower = placed;
  useTower(placed);
  view.buildGhost.set(null);
  if (S.info.mode === 'daily') S.titleTower = placed;
  const blk = placed.blocks[placed.topId];
  S.signedBlock = blk;
  audio.win();
  const cp = isPlacedCheckpoint(blk) ? ' It is a checkpoint block: climbers bank on it.' : '';
  $('signedText').textContent = `Your block is part of the tower. It is block ${seq} of this tower, signed "${author}".${cp}`;
  setScreen('signed');
  return { ok: true, seq, windowMs: r.windowMs };
}

// ---------------------------------------------------------------- per-frame view
const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const P1 = {};
const ghostSamples = [];
for (let k = 0; k < 13; k++) ghostSamples.push({ x: 0, y: 0, z: 0, yaw: 0 });
const ghostView = [];
function nearestPlacedLabels() {
  const out = [];
  if (!S.tower || S.tower.placedCount === 0) return out;
  const cand = [];
  camera.getWorldPosition(tmpV);
  const cx = tmpV.x, cy = tmpV.y, cz = tmpV.z;
  for (const b of S.tower.blocks) {
    if (b.role !== 'placed') continue;
    const p = pose(b, S.worldTick, {});          // its own object: a shared one gave every label the last pose (review fix)
    const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz);
    if (d < 14 || (S.screen === 'signed' && b === S.signedBlock)) cand.push([d, p, b]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  const w = stage.clientWidth, h = stage.clientHeight;
  for (const [, p, b] of cand.slice(0, 3)) {
    tmpV.set(p.x, p.y + 0.5, p.z).project(camera);
    if (tmpV.z > 1 || tmpV.z < -1) continue;
    out.push({ id: b.id, text: `one more block - ${b.author}`, x: (tmpV.x * 0.5 + 0.5) * w, y: (-tmpV.y * 0.5 + 0.5) * h });
  }
  // Blocks in a line can project almost onto one spot: keep labels at least one line apart.
  out.sort((a, b) => b.y - a.y);
  for (let i = 1; i < out.length; i++) for (let j = 0; j < i; j++) {
    if (Math.abs(out[i].x - out[j].x) < 170 && out[j].y - out[i].y < 20) out[i].y = out[j].y - 20;
  }
  return out;
}

function updateMarker(px, py, pz) {
  const run = S.run;
  const m = view.marker;
  if (!run || S.screen !== 'play' || run.player.g >= 0) { m.visible = false; return; }
  let best = -Infinity;
  for (const i of run.nearIdxs) {
    const p = pose(run.tower.blocks[i], run.tick, P1);
    if (p.y > py + 0.05) continue;
    const [lx, lz] = toLocal(p, px, pz);
    if (Math.abs(lx) <= p.hx && Math.abs(lz) <= p.hz && p.y > best) best = p.y;
  }
  if (best === -Infinity) { m.visible = false; return; }
  m.visible = true; m.position.set(px, best + 0.02, pz);
  const s = 1 + Math.min(1.5, (py - best) * 0.25); m.scale.set(s, 1, s);
}

function updateGhost(tf) {
  const g = S.ghost;
  if (!g || !settings.ghost || !S.run || S.screen !== 'play') { view.ghost.mesh.visible = false; return; }
  // The 13 trail samples reuse the same objects every frame (no garbage in the frame loop).
  const samples = ghostView;
  samples.length = 0;
  for (let k = 0; k < 13; k++) { const s = sampleGhost(g, tf - k * 6, ghostSamples[k]); if (!s) break; samples.push(s); }
  if (!samples.length) { view.ghost.mesh.visible = false; return; }
  view.ghost.set(samples, view.pixelRatio(), stage.clientHeight || innerHeight);
}

function placeCamera(dt, time) {
  const run = S.run;
  const alpha = S.worldAlpha;
  const tf = S.worldTick + alpha;
  if (S.screen === 'title' || S.screen === 'loading' || !run) {
    const a = time * (2 * Math.PI / 80);
    const topY = S.tower ? S.tower.blocks[S.tower.topId].y : 30;
    const R = 52;
    camera.position.set(Math.cos(a) * R, 10 + topY * 0.2, Math.sin(a) * R);
    camera.fov = 62; camera.updateProjectionMatrix();
    camera.lookAt(0, topY * 0.62, 0);
    // On wide screens the menu sits on the left, so turn the view to put the tower on the right.
    if (camera.aspect > 1.25) camera.rotateOnWorldAxis(UP, 0.32);
    return tf;
  }
  if (S.screen === 'build' || S.screen === 'summit' || S.screen === 'signed' || (run.mode === 'won' && S.screen !== 'play')) {
    const top = run.tower.blocks[S.screen === 'signed' && S.signedBlock ? run.tower.route[run.tower.route.indexOf(S.signedBlock.id) - 1] : (S.screen === 'build' ? run.tower.topId : run.player.g >= 0 ? run.player.g : run.tower.topId)];
    const p = pose(top, S.worldTick, P1);
    let x = p.x, y = p.y + CFG.player.eyeHeight, z = p.z;
    if (S.screen === 'signed' && S.signedBlock) {
      const sb = pose(S.signedBlock, S.worldTick, {});
      const dx = sb.x - p.x, dz = sb.z - p.z, d = Math.hypot(dx, dz) || 1;
      x = p.x - (dx / d) * 8; z = p.z - (dz / d) * 8; y = p.y + 4;
      camera.position.set(x, y, z);
      camera.fov = CFG.camera.fov; camera.updateProjectionMatrix();
      camera.lookAt(sb.x, sb.y, sb.z);
      return tf;
    }
    camera.position.set(x, y, z);
    camera.rotation.set(S.pitch, -S.yaw - Math.PI / 2, 0);
    camera.fov = CFG.camera.fov; camera.updateProjectionMatrix();
    return tf;
  }
  const s = run.player;
  const px = S.prev.x + (s.x - S.prev.x) * alpha, py = S.prev.y + (s.y - S.prev.y) * alpha, pz = S.prev.z + (s.z - S.prev.z) * alpha;
  const speed = Math.hypot(s.vx, s.vz);
  feel.update(dt, speed, s.g >= 0, S.screen === 'play' ? speed * dt : 0);
  const o = feel.offsets();
  const rx = -Math.sin(S.yaw), rz = Math.cos(S.yaw);
  camera.position.set(px + rx * o.x, py + CFG.player.eyeHeight + o.y, pz + rz * o.x);
  camera.rotation.set(S.pitch, -S.yaw - Math.PI / 2, 0);
  if (Math.abs(camera.fov - o.fov) > 0.01) { camera.fov = o.fov; camera.updateProjectionMatrix(); }
  updateMarker(px, py, pz);
  return tf;
}

function applyLook() {
  const l = input.takeLook();
  if (S.screen !== 'play' && S.screen !== 'build') return;
  S.yaw += l.dx;
  const lim = CFG.camera.pitchLimitDeg * Math.PI / 180;
  S.pitch = Math.max(-lim, Math.min(lim, S.pitch - l.dy));
  if (S.screen === 'build' && (l.dx || l.dy)) { build.setDir(S.yaw); if (l.dx) { scheduleValidate(); updateBuildGhost(null); } }
}

// The block the player should jump to next: the next route block after the one stood on (or last
// stood on), so its seams can pulse on the beat.
function aheadBlock() {
  const run = S.run;
  if (!run || S.screen !== 'play' || run.mode !== 'play') return -1;
  if (run.player.g >= 0) S.aheadFrom = run.player.g;
  else if (S.aheadFrom == null || !run.tower.blocks[S.aheadFrom]) S.aheadFrom = run.checkpointId;
  const from = S.aheadFrom;
  const b = run.tower.blocks[from];
  if (!b) return -1;
  if (b.role === 'rest') { const j = run.tower.blocks[b.junctionOf]; return j && j.next >= 0 ? j.next : -1; }
  return b.next >= 0 ? b.next : -1;
}
const NO_LABELS = [];
function renderFrame(dt, time) {
  const run = S.run;
  const tf = placeCamera(dt, time);
  const f = S.duskOverride != null ? S.duskOverride : run && !run.practice ? duskFraction(run) : S.screen === 'title' ? 0.12 : 0.1;
  view.setDusk(f);
  view.monoliths.update(S.worldTick, S.worldAlpha, dt, aheadBlock());
  view.buildGhost.update(S.worldTick, S.worldAlpha);
  updateGhost(tf);
  view.render(time, tf / TPB);
  if (run && (S.screen === 'play' || S.screen === 'pause' || S.screen === 'build')) hud.update(run, tf, performance.now());
  hud.labels(S.tower && S.tower.placedCount > 0 && (S.screen === 'play' || S.screen === 'build' || S.screen === 'signed') ? nearestPlacedLabels() : NO_LABELS);

  // audio
  // Only feed the scheduler while the world clock moves (not while paused or stepped by tests).
  const clockMoved = tf !== S.lastAudioTf;
  S.lastAudioTf = tf;
  if (audio.ready && clockMoved) {
    camera.getWorldPosition(tmpV);
    audio.update(tf, {
      level: run ? run.maxSection : 1, lastLight: run && !run.practice && duskFraction(run) >= CFG.scoring.lastLight,
      listener: { x: tmpV.x, y: tmpV.y, z: tmpV.z, yaw: S.yaw }, tower: S.screen === 'play' ? S.tower : null,
    });
  }
}

function frame(nowMs) {
  requestAnimationFrame(frame);
  const t0 = perfHud ? performance.now() : 0;
  const now = nowMs / 1000;
  const rawMs = S.lastFrame ? nowMs - S.lastFrame * 1000 : 1000 / 60;
  const dt = frameDt(S.lastFrame, now);
  S.lastFrame = now;
  applyLook();
  const run = S.run;
  const worldRuns = S.screen !== 'pause' && !document.hidden;
  if (S.screen === 'play' && run && run.mode === 'play') {
    // Each tick sees the keys as they were at the instant it stands for (core/frameclock.js).
    if (!S.manual) advanceClock(S, dt, nowMs, (tickMs) => { input.advanceTo(tickMs); stepOnce(); });
    else input.flush();
    S.worldTick = run.tick;
    S.worldAlpha = S.manual ? 1 : Math.min(1, S.acc / DT);
  } else if (worldRuns && !S.manual) {
    input.flush();
    advanceClock(S, dt, nowMs, () => { S.worldTick++; });
    S.worldAlpha = Math.min(1, S.acc / DT);
    if (run && run.mode !== 'play') run.tick = run.tick;        // the run's own clock stays frozen at its end
  }
  renderFrame(dt, now);
  watchFrameRate(nowMs, rawMs);
  if (perfHud) perfHud.frame(rawMs, performance.now() - t0, nowMs);
}

// Automatic quality fallback (while climbing on High, or on a Low it switched to itself). Every
// 1.5 s it looks at the frames of that window. A window is slow when the average frame time is over
// 21 ms (single frames clamped to 50 ms, so one hitch does not decide it), OR when more than 8% of
// its frames took over 1.5x the usual frame interval (the median: the display's refresh when frames
// are on time). The second rule catches a GPU at 50 to 58 fps on a 60 Hz screen: its average looks
// fine but it drops several frames a second, which is what reads as stutter.
// On a slow window it first lowers the render resolution, in steps sized to how slow the frames
// are (down to a pixel ratio of 1 on a dense screen, 0.75 on a 1x screen), and only then switches
// to Low, at no more pixels than High had come down to. The switch is for this session only (it
// is not saved): a laptop that was briefly on battery, or held at 30 fps by the browser's energy
// saver, starts on High again next time. After 20 s without a slow window the resolution steps back
// up again; if that step brings a slow window within 5 s, it stays down for the session.
// The fill rate of 2x DPR with MSAA is what most often runs a laptop GPU out of time; fewer pixels
// keep the same picture, only a little softer.
const WATCH_WINDOW_MS = 1500, WATCH_SLOW_MS = 21, WATCH_SETTLE_MS = 500, WATCH_LONG_FRAC = 0.08;
const WATCH_UP_MS = 20000, WATCH_UP_FAIL_MS = 5000;
const fwBuf = new Float32Array(1024), fwSort = new Float32Array(1024);     // frame intervals of the window
const watchState = { lastSlow: 0, lastUp: -Infinity, upBlocked: false };
function watchFrameRate(nowMs, rawMs) {
  const watching = (settings.quality === 'high' || autoLow) && !settings.autoLowDone && !watchOff;
  if (S.screen !== 'play' || !watching || S.manual || document.hidden) {
    S.fwSum = 0; S.fwN = 0; S.frameWindowStart = Math.max(S.frameWindowStart, nowMs);
    return;
  }
  if (nowMs < S.frameWindowStart) return;             // warm-up after a start or a resolution change
  if (S.fwN < fwBuf.length) fwBuf[S.fwN] = rawMs;
  S.fwSum += Math.min(rawMs, 50); S.fwN++;
  if (nowMs - S.frameWindowStart < WATCH_WINDOW_MS) return;
  const mean = S.fwSum / S.fwN, n = Math.min(S.fwN, fwBuf.length);
  for (let i = 0; i < n; i++) fwSort[i] = fwBuf[i];
  for (let i = n; i < fwSort.length; i++) fwSort[i] = Infinity;
  fwSort.sort();
  const median = fwSort[n >> 1];
  let long = 0;
  for (let i = 0; i < n; i++) if (fwBuf[i] > 1.5 * median) long++;
  S.fwSum = 0; S.fwN = 0; S.frameWindowStart = nowMs;
  if (mean > WATCH_SLOW_MS || long > WATCH_LONG_FRAC * n) {
    if (nowMs - watchState.lastUp < WATCH_UP_FAIL_MS) watchState.upBlocked = true;     // the last step up did not hold
    watchState.lastSlow = nowMs;
    if (view.scale > view.minScale() + 1e-3) {
      // pixel count roughly in proportion to the overshoot against 60 fps: scale by sqrt(16.7 / mean)
      view.setScale(view.scale * Math.max(0.7, Math.min(0.9, Math.sqrt((1000 / 60) / mean))));
      S.frameWindowStart = nowMs + WATCH_SETTLE_MS;
    } else if (!autoLow) {
      autoLow = true; view.setQuality('low', view.pixelRatio()); syncToggles();
      hud.toast('Switched to Low quality for a smoother climb');
      S.frameWindowStart = nowMs + WATCH_SETTLE_MS;
    }
    return;
  }
  if (!watchState.upBlocked && view.scale < 1 - 1e-3 && nowMs - watchState.lastSlow > WATCH_UP_MS && nowMs - watchState.lastUp > WATCH_UP_MS) {
    view.setScale(view.scale / 0.85); watchState.lastUp = nowMs;
    S.frameWindowStart = nowMs + WATCH_SETTLE_MS;
  }
}

// ---------------------------------------------------------------- buttons
function bind(id, fn) { $(id).addEventListener('click', (e) => { audio.init(); audio.setMuted(settings.muted); audio.ui(); fn(e); }); }
bind('btnDaily', () => startRun(todayInfo(), settings.practice));
bind('btnFirst', () => startRun(firstInfo(), false));
bind('btnRandom', () => startRun(seedInfo(randomSeed()), settings.practice));
bind('btnSeed', () => { const t = $('seedInput').value.trim(); if (t) startRun(seedInfo(seedFromText(t)), settings.practice); });
$('seedInput').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('btnSeed').click(); });
bind('btnHowTitle', openHow); bind('btnHowPause', openHow); bind('btnHowClose', closeHow);
bind('tglPractice', () => { settings.practice = !settings.practice; saveSettings(); syncToggles(); });
bind('tglSound', toggleMute); bind('tglSound2', toggleMute);
bind('tglQuality', toggleQuality); bind('tglQuality2', toggleQuality);
bind('tglInvert', () => { settings.invertY = !settings.invertY; saveSettings(); syncToggles(); });
bind('tglMotion', () => { settings.reduceMotion = !settings.reduceMotion; saveSettings(); syncToggles(); });
bind('tglGhost', () => { settings.ghost = !settings.ghost; saveSettings(); syncToggles(); });
$('sens').addEventListener('input', () => { settings.sensitivity = Number($('sens').value); saveSettings(); syncToggles(); });
bind('btnResume', resume);
bind('btnRestartCp', () => { S.pendingRestart = true; resume(); });
// A run turned into practice by KEEP CLIMBING restarts as what it was (review fix).
bind('btnRestartTower', () => { if (S.run) { const pr = S.run.wasPractice ?? S.run.practice; leaveRun(); beginRun(S.run.tower, pr); } });
bind('btnLoadCancel', () => { S.loadToken++; goTitle(); });
// Night fell: carry on from the last checkpoint as practice (no nightfall, records or placing).
bind('btnKeepClimbing', () => {
  const run = S.run; if (!run || run.mode !== 'night') return;
  run.wasPractice = run.practice; run.practice = true; run.mode = 'play';
  placeOn(run, run.checkpointId);
  audio.resetMusic();                                  // night faded the music out; practice keeps the beat (review fix)
  S.yaw = run.dir; S.pitch = -0.12; S.prev = { x: run.player.x, y: run.player.y, z: run.player.z }; S.acc = 0;
  setScreen('play'); input.requestLock();
  hud.toast('PRACTICE - KEEP CLIMBING', 'bank');
});
bind('btnTitlePause', goTitle); bind('btnTitleWin', goTitle); bind('btnTitleNight', goTitle); bind('btnTitleSigned', goTitle);
bind('btnPause', () => { if (S.screen === 'play') pause(); else if (S.screen === 'pause') resume(); });
bind('btnMute', toggleMute);
bind('tRestart', () => { if (S.screen === 'play') S.pendingRestart = true; });
bind('btnPlace', () => openBuild());
const again = () => { if (S.run) startRun(S.info, S.run.wasPractice ?? S.run.practice); };
bind('btnAgainWin', again); bind('btnAgainSigned', again); bind('btnRetry', again);
bind('btnNewTower', () => startRun(seedInfo(randomSeed()), S.run ? S.run.practice : settings.practice));
bind('btnRotateOk', () => { S.rotateDismissed = true; updateRotate(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (S.screen === 'play' && !S.manual) pause(); leaveRun(); } });
addEventListener('pagehide', leaveRun);

// ---------------------------------------------------------------- test hooks
function snapshot() {
  const run = S.run, t = S.tower;
  const p = run ? run.player : null;
  return {
    screen: S.overlay || S.screen, towerId: t ? t.id : null, seed: t ? t.seed : null,
    tick: run ? run.tick : S.worldTick, beat: (run ? run.tick : S.worldTick) / TPB,
    player: p ? { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, grounded: p.g >= 0, blockId: p.g } : null,
    yaw: S.yaw, pitch: S.pitch, height: run ? heightOf(run) : 0,
    score: run ? { banked: run.score.banked, pending: run.score.pending, chain: run.score.chain, mult: multiplier(run.score) } : null,
    checkpointId: run ? run.checkpointId : null, falls: run ? run.falls : 0, ticksLeft: run ? ticksLeft(run) : null,
    mode: run ? run.mode : null, practice: run ? run.practice : settings.practice, quality: quality(), muted: settings.muted,
    tower: t ? { blocks: t.blocks.length, routeLength: t.route.length, placed: t.placedCount, parTicks: t.parTicks, nightTicks: t.nightTicks, topId: t.topId, summitId: t.summitId } : null,
    drawCalls: view.drawCalls, audio: audio.ctx ? audio.ctx.state : 'none', touchUI: touchUI(),
    streak: run ? run.score.streak : 0, hint: $('hint').textContent, hintsShown: Array.from(S.hintsShown), ahead: aheadBlock(),
    infoMode: S.info ? S.info.mode : null, firstClimbDone: !!settings.firstClimbDone, audioNight: audio.nightMode,
  };
}
let resolveReady;
const ready = new Promise((r) => { resolveReady = r; });
installTestHooks({
  ready,
  snapshot,
  async start({ mode = 'daily', seed = 1, practice = false } = {}) {
    const info = mode === 'daily' ? todayInfo() : mode === 'first' ? firstInfo() : seedInfo(typeof seed === 'string' ? seedFromText(seed) : seed);
    await startRun(info, practice);
    return snapshot();
  },
  setManual(on) { S.manual = !!on; S.acc = 0; },
  setInput(o) {
    S.held = { mx: o.mx || 0, mz: o.mz || 0, jump: !!o.jump, sprint: !!o.sprint };
    if (typeof o.yaw === 'number') S.yaw = o.yaw;
    if (typeof o.pitch === 'number') S.pitch = o.pitch;
  },
  clearInput() { S.held = null; },
  step(n = 1) { const out = []; for (let i = 0; i < n; i++) out.push(...stepOnce()); S.worldAlpha = 1; return out; },
  teleport(id) { if (!S.run) return false; placeOn(S.run, id); S.prev = { x: S.run.player.x, y: S.run.player.y, z: S.run.player.z }; S.run.lastSupportY = S.run.player.y; return true; },
  botClimb({ toBlockId, maxTicks } = {}) {
    const run = S.run;
    if (!run || run.mode !== 'play') return { ok: false, reason: 'no live run' };
    const t0 = run.tick;
    const r = driveRoute(run, toBlockId == null ? run.tower.topId : toBlockId);
    S.prev = { x: run.player.x, y: run.player.y, z: run.player.z };
    S.worldTick = run.tick;
    handleEvents(r.events);
    return { ok: r.ok && (maxTicks == null || run.tick - t0 <= maxTicks), ticks: run.tick - t0, events: r.events.length, failedAt: r.failedAt, mode: run.mode };
  },
  tower() { return S.tower; },
  solve(a, b) { const t = S.tower; const r = jumpWindow(t.blocks, a, b, jumpIdxs(t.blocks, a, b)); return { w: r.w, policy: r.policy }; },
  build: {
    open() { return openBuild(); },
    // Both resolve to the worker's answer for the panel state they leave behind.
    async set(params) { if (typeof params.dir === 'number') S.yaw = params.dir; build.set(params); build.setDir(S.yaw); clearTimeout(S.buildTimer); return validateBuild(); },
    async validate() { clearTimeout(S.buildTimer); const r = await validateBuild(); return r && { ok: r.ok, code: r.code, message: r.message, windowMs: r.windowMs, suggestion: r.suggestion || null }; },
    confirm(name) { return confirmBuild(name); },
    status() { return $('buildStatus').textContent; },
    params() { return { ...build.params }; },
  },
  touchUI() { return touchUI(); },
  setDusk(f) { S.duskOverride = f; },
  setQuality(q) { setQuality(q); },
  render() { renderFrame(0, performance.now() / 1000); return view.drawCalls; },
  storage: { clear() { store.clear(); memTowerJSON.clear(); } },
  showScreen(name) { if (name === 'howto') openHow(); else if (name === 'nohowto') closeHow(); else setScreen(name); },
  drawCalls() { return view.drawCalls; },
  look(yaw, pitch) { S.yaw = yaw; if (pitch != null) S.pitch = pitch; },
});

// ---------------------------------------------------------------- boot
(async function boot() {
  try {
    const saved = await store.getSettings();
    Object.assign(settings, cleanSettings(saved));
  } catch (e) { /* defaults */ }
  audio.muted = settings.muted;
  view.setQuality(settings.quality);
  syncToggles();
  setScreen('title');
  refreshTitle();
  requestAnimationFrame(frame);
  resolveReady(true);
  loadTitleTower();
})();
