// Browser regression checks for the third review round (each one reproduced a reported bug first).
//   (from the repository root)  python3 -m http.server 8123
//   node one-more-block/tests/regress-browser.js [baseUrl]
// Screenshots go to /tmp/shots/one-more-block/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8123/one-more-block/index.html';
const OUT = '/tmp/shots/one-more-block';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, detail = '') => { console.log(ok ? 'PASS' : 'FAIL', name, detail); if (!ok) fails++; };
const errors = [];
const browser = await chromium.launch();

// Counts oscillators so a test can tell whether the soundtrack is being scheduled, and lets the
// test see pointer-lock changes.
const INIT = () => {
  window.__osc = 0; window.__lockEvents = []; window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) { const o = AC.prototype.createOscillator; AC.prototype.createOscillator = function () { window.__osc++; return o.call(this); }; }
  document.addEventListener('pointerlockchange', () => window.__lockEvents.push(!!document.pointerLockElement));
};
async function open(opts = {}, init = null, preset = null) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(INIT);
  if (init) await page.addInitScript(init);
  if (preset) await page.addInitScript(preset);
  await page.goto(BASE);
  await page.evaluate(() => window.__game.ready);
  return { ctx, page, G: (fn, arg) => page.evaluate(fn, arg) };
}
const waitScreen = (page, name, timeout = 120000) => page.waitForFunction((n) => window.__game.snapshot().screen === n, name, { timeout, polling: 200 });

// ---------------------------------------------------------------- 1. quality change keeps the canvas and the lock
{
  const { ctx, page, G } = await open({}, null, () => { localStorage.setItem('omb.v1.settings', JSON.stringify({ autoLowDone: true, hintsSeen: true, firstClimbDone: true })); });
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  await page.fill('#seedInput', '1'); await page.click('#btnSeed');
  await waitScreen(page, 'play');
  await page.mouse.click(640, 360); await page.waitForTimeout(500);
  const c0 = await G(() => ({ canvases: document.querySelectorAll('#stage canvas').length, locked: !!document.pointerLockElement, s: window.__game.snapshot() }));
  await page.keyboard.press('KeyQ'); await page.waitForTimeout(800);
  const c1 = await G(() => ({ canvases: document.querySelectorAll('#stage canvas').length, locked: !!document.pointerLockElement, s: window.__game.snapshot() }));
  check('Q during locked play leaves the screen on play, the lock held and one canvas',
    c0.locked && c1.s.screen === 'play' && c1.locked && c1.canvases === 1 && c1.s.quality !== c0.s.quality,
    `before ${c0.s.screen}/${c0.locked}/${c0.s.quality} after ${c1.s.screen}/${c1.locked}/${c1.s.quality} canvases ${c1.canvases}`);
  // 20 toggles from the pause menu: no "too many WebGL contexts" and still one canvas
  await page.keyboard.press('Escape'); await waitScreen(page, 'pause');
  for (let i = 0; i < 20; i++) await page.click('#tglQuality2');
  const c2 = await G(() => document.querySelectorAll('#stage canvas').length);
  check('20 quality toggles keep a single canvas and no context warnings', c2 === 1 && !errors.some((e) => /WebGL/.test(e)), `canvases ${c2}`);
  await ctx.close();
}
// The automatic Low fallback: software WebGL here renders far slower than 28 ms a frame, so a fresh
// profile switches itself to Low a few seconds into the first run, as on a slow real machine.
{
  const { ctx, page, G } = await open({}, null, () => { localStorage.setItem('omb.v1.settings', JSON.stringify({ hintsSeen: true, firstClimbDone: true })); });
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  await page.fill('#seedInput', '1'); await page.click('#btnSeed');
  await waitScreen(page, 'play');
  await page.mouse.click(640, 360);
  await page.waitForFunction(() => window.__game.snapshot().quality === 'low', null, { timeout: 120000, polling: 200 });
  await page.waitForTimeout(500);
  const s = await G(() => ({ s: window.__game.snapshot(), locked: !!document.pointerLockElement, toasts: window.__toasts }));
  check('the automatic switch to Low keeps the run playing and the lock held', s.s.screen === 'play' && s.locked, `${s.s.screen} locked=${s.locked} toasts=${JSON.stringify(s.toasts)}`);
  await ctx.close();
}

// ---------------------------------------------------------------- 2. labels, 3. restart tower, 4. keep climbing audio
{
  const { ctx, page, G } = await open();
  await G(() => window.__game.storage.clear());
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  const names = ['Lab0', 'Lab1', 'Lab2'];
  for (const name of names) {
    await G(() => window.__game.start({ mode: 'seed', seed: 'adv-label' }));
    await G(() => { window.__game.setManual(true); return window.__game.botClimb({}); });
    await waitScreen(page, 'summit', 60000);
    await G(() => window.__game.build.open());
    const v = await G(() => window.__game.build.set({ gap: 2, rise: 0.6, kind: 'still', size: 1.0 }));
    if (!(v.ok || v.code === 'name')) { check('setup: block validates', false, v.message); break; }
    const c = await G((n) => window.__game.build.confirm(n), name);
    if (!c.ok) { check('setup: block confirms', false, JSON.stringify(c)); break; }
    await waitScreen(page, 'signed', 30000);
  }
  await page.waitForTimeout(400);
  const lab = await G(() => { window.__game.render(); return Array.from(document.querySelectorAll('#labels .sig')).filter((d) => d.style.display !== 'none').map((d) => ({ t: d.textContent, x: Math.round(parseFloat(d.style.left)), y: Math.round(parseFloat(d.style.top)) })); });
  const pos = new Set(lab.map((l) => `${l.x},${l.y}`));
  check('Signed screen: labels of several added blocks sit at distinct places', lab.length >= 2 && pos.size === lab.length, JSON.stringify(lab));
  // the signed block's label: the label nearest the screen centre names the new author
  const centre = lab.slice().sort((a, b) => Math.hypot(a.x - 640, a.y - 360) - Math.hypot(b.x - 640, b.y - 360))[0];
  check('Signed screen: the label over the new block names its author', centre && centre.t.endsWith('Lab2'), JSON.stringify(centre));
  await page.screenshot({ path: `${OUT}/r-01-signed-labels.png` });
  // in play on the summit, looking back down at the three added blocks
  await G(() => window.__game.start({ mode: 'seed', seed: 'adv-label' }));
  await G(() => { const g = window.__game; g.setManual(true); const t = g.tower(); const top = t.blocks[t.topId]; const prev = t.blocks[t.route[t.route.length - 4]];
    g.teleport(prev.id); g.step(1); const b = t.blocks[t.route[t.route.length - 2]]; g.look(Math.atan2(b.z - prev.z, b.x - prev.x), 0.15); void top; g.render(); });
  await page.waitForTimeout(300);
  const lab2 = await G(() => { window.__game.render(); return Array.from(document.querySelectorAll('#labels .sig')).filter((d) => d.style.display !== 'none').map((d) => ({ t: d.textContent, x: Math.round(parseFloat(d.style.left)), y: Math.round(parseFloat(d.style.top)) })); });
  const pos2 = new Set(lab2.map((l) => `${l.x},${l.y}`));
  check('Play: labels of several added blocks in view sit at distinct places', lab2.length >= 2 && pos2.size === lab2.length, JSON.stringify(lab2));
  await page.screenshot({ path: `${OUT}/r-02-play-labels.png` });

  // night, KEEP CLIMBING, then RESTART TOWER: a normal run again. Software WebGL renders about one
  // frame a second here, so the music scheduler is fed by hand: 12 x (30 ticks, render, 250 ms).
  const feed = () => G(async () => { const g = window.__game; const o0 = window.__osc;
    for (let i = 0; i < 12; i++) { g.step(30); g.render(); await new Promise((r) => setTimeout(r, 250)); } return window.__osc - o0; });
  await G(() => window.__game.showScreen('title'));
  await page.fill('#seedInput', '2'); await page.click('#btnSeed');      // a real click starts the audio
  await waitScreen(page, 'play');
  await G(() => window.__game.setManual(true));
  const before = await feed();
  await G(() => { const g = window.__game; g.step(g.snapshot().tower.nightTicks); });
  await waitScreen(page, 'night', 60000);
  const during = await feed().catch(() => -1);
  await page.click('#btnKeepClimbing');
  await G(() => window.__game.setManual(true));
  const after = await feed();
  const kc = await G(() => window.__game.snapshot());
  check('after KEEP CLIMBING the soundtrack is scheduled again', kc.screen === 'play' && kc.practice && !kc.audioNight && after >= Math.max(3, before * 0.5),
    `oscillators per 12 feeds: before night ${before}, at night ${during}, after KEEP CLIMBING ${after}; audio ${kc.audio}, nightMode ${kc.audioNight}`);
  await page.keyboard.press('Escape'); await waitScreen(page, 'pause');
  await page.click('#btnRestartTower');
  const rt = await G(() => window.__game.snapshot());
  check('RESTART TOWER after KEEP CLIMBING starts a normal (non-practice) run', rt.screen === 'play' && rt.practice === false && rt.tick < 600 && rt.falls === 0, JSON.stringify({ s: rt.screen, p: rt.practice, t: rt.tick, falls: rt.falls }));
  await ctx.close();
}

// ---------------------------------------------------------------- 5. stored settings and records are validated
{
  const { ctx, page, G } = await open({}, null, () => {
    localStorage.setItem('omb.v1.settings', JSON.stringify({ quality: 'banana', muted: 'yes', practice: 1, sensitivity: 99, signature: '<b>x</b>' }));
    const d = new Date(); const ds = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    localStorage.setItem('omb.v1.record.daily-' + ds, JSON.stringify({ bestHeight: 'tall', bestScore: 1e308, bestTicks: 1 }));
  });
  await page.waitForTimeout(800);
  const t = await G(() => ({ p: document.getElementById('tglPractice').textContent, s: document.getElementById('tglSound').textContent, q: document.getElementById('tglQuality').textContent,
    sens: document.getElementById('sens').value, bests: document.getElementById('titleBests').textContent }));
  check('garbage settings fall back to defaults', t.p === 'PRACTICE: OFF' && t.s === 'SOUND: ON' && /QUALITY: (HIGH|LOW)$/.test(t.q) && Number(t.sens) === 2, JSON.stringify(t));
  check('garbage records neither throw nor print huge numbers', !errors.some((e) => /toFixed/.test(e)) && t.bests.length < 120, t.bests);
  await ctx.close();
}

// ---------------------------------------------------------------- 6. storage failure stays visible
{
  const { ctx, page, G } = await open({}, () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const n = await G(() => ({ notice: document.getElementById('titleNotice').textContent, status: document.getElementById('titleStatus').textContent }));
  check('with storage blocked the title keeps a "cannot be saved" notice after the tower loads', /cannot be saved/.test(n.notice), JSON.stringify(n));
  await page.screenshot({ path: `${OUT}/r-03-no-storage-title.png` });
  await page.click('#btnFirst');
  await waitScreen(page, 'play');
  const toasts = await G(() => window.__toasts);
  check('...and the first run toasts it', toasts.some((x) => /CANNOT BE SAVED/.test(x)), JSON.stringify(toasts));
  await ctx.close();
}

// ---------------------------------------------------------------- 7. phone: rotate pauses, summit fits, first climb reaches the build panel
{
  const { ctx, page, G } = await open({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await G(() => window.__game.storage.clear());
  await page.reload(); await G(() => window.__game.ready);
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  const lead = await G(() => ({ first: document.querySelector('#title .menu').firstElementChild.id, primary: document.getElementById('btnFirst').classList.contains('primary') }));
  check('first visit: FIRST CLIMB leads the title menu', lead.first === 'btnFirst' && lead.primary, JSON.stringify(lead));
  await page.screenshot({ path: `${OUT}/r-04-phone-title-first.png` });
  await page.tap('#btnFirst');
  await waitScreen(page, 'play');
  await page.waitForTimeout(600);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const t0 = await G(() => window.__game.snapshot());
  await page.waitForTimeout(1500);
  const t1 = await G(() => ({ s: window.__game.snapshot(), rotate: !document.getElementById('rotate').classList.contains('hidden') }));
  check('portrait on a phone mid-run pauses the run under the rotate prompt', t1.rotate && t1.s.screen === 'pause' && t1.s.tick === t0.tick, `rotate ${t1.rotate} screen ${t1.s.screen} ticks ${t0.tick} -> ${t1.s.tick}`);
  await page.screenshot({ path: `${OUT}/r-05-phone-portrait-paused.png` });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  const t2 = await G(() => ({ s: window.__game.snapshot().screen, rotate: !document.getElementById('rotate').classList.contains('hidden') }));
  check('rotating back to landscape resumes the run', t2.s === 'play' && !t2.rotate, JSON.stringify(t2));
  const fc = await G(() => { const g = window.__game; g.setManual(true); const r = g.botClimb({}); return { r, s: g.snapshot() }; });
  check('the first climb is a 12-jump tower the bot summits', fc.r.ok && fc.s.mode === 'won' && fc.s.tower.routeLength === 13, JSON.stringify({ r: fc.r, route: fc.s.tower.routeLength }));
  await waitScreen(page, 'summit', 60000);
  await page.waitForTimeout(400);
  const sm = await G(() => { const p = document.querySelector('#summit .panel').getBoundingClientRect(); const bs = Array.from(document.querySelectorAll('#summit button')).map((b) => b.getBoundingClientRect().bottom);
    return { bottom: Math.round(p.bottom), maxBtn: Math.round(Math.max(...bs)), vh: innerHeight, placeDisabled: document.getElementById('btnPlace').disabled, scroll: document.querySelector('#summit .panel').scrollHeight - document.querySelector('#summit .panel').clientHeight }; });
  check('landscape phone Summit: every button is on screen without scrolling', sm.maxBtn <= sm.vh && sm.scroll <= 1, JSON.stringify(sm));
  check('first climb summit offers PLACE ONE MORE BLOCK', !sm.placeDisabled);
  await page.screenshot({ path: `${OUT}/r-06-phone-summit.png` });
  await page.tap('#btnPlace');
  await page.waitForTimeout(500);
  const b = await G(() => window.__game.snapshot().screen);
  check('tapping PLACE ONE MORE BLOCK on the first climb opens the build panel', b === 'build', b);
  await page.screenshot({ path: `${OUT}/r-07-phone-build-first.png` });
  await G(() => window.__game.showScreen('title'));
  await page.waitForTimeout(300);
  const lead2 = await G(() => ({ first: document.querySelector('#title .menu').firstElementChild.id, dailyPrimary: document.getElementById('btnDaily').classList.contains('primary') }));
  check('after the first summit, today\'s tower leads the title', lead2.first === 'btnDaily' && lead2.dailyPrimary, JSON.stringify(lead2));
  await page.screenshot({ path: `${OUT}/r-08-phone-title-after.png` });
  await ctx.close();
}

// ---------------------------------------------------------------- 8. the beat is visible: ring size, next-block pulse
{
  const { ctx, page, G } = await open();
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
  await G(() => window.__game.start({ mode: 'first' }));
  const r = await G(() => { const g = window.__game; g.setManual(true); g.step(1); g.render(); const ring = document.querySelector('#cross .ring'); const cs = getComputedStyle(ring);
    return { w: ring.offsetWidth, border: parseFloat(cs.borderTopWidth), ahead: g.snapshot().ahead, next: g.tower().route[1] }; });
  check('beat ring is at least 40 px with a 2 px or thicker stroke', r.w >= 40 && r.border >= 2, JSON.stringify(r));
  check('the block ahead is the next route block (its seams pulse on the beat)', r.ahead === r.next, JSON.stringify(r));
  await page.screenshot({ path: `${OUT}/r-09-first-view.png` });
  await ctx.close();
}

check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
