// Playwright smoke test and screenshots.
//   (from the repository root)  python3 -m http.server 8123
//   node one-more-block/tests/playtest.js [baseUrl]
// Screenshots go to /tmp/shots/one-more-block/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { generateTower } from '../src/core/generator.js';

// A short fingerprint of a tower's layout (every block's kind and position to 1e-9 m).
const towerHash = (t) => { let h = 2166136261; const str = t.blocks.map((b) => `${b.kind}:${b.x.toFixed(9)},${b.y.toFixed(9)},${b.z.toFixed(9)}`).join('|');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16); };

const BASE = process.argv[2] || 'http://localhost:8123/one-more-block/index.html';
const OUT = '/tmp/shots/one-more-block';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, detail = '') => { console.log(ok ? 'PASS' : 'FAIL', name, detail); if (!ok) fails++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [], external = [], failed = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => failed.push(r.url()));
page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(r.url()); });
const G = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { await page.waitForTimeout(400); const t0 = Date.now(); await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 120000 }); console.log('shot', name, Date.now() - t0, 'ms'); };

await page.goto(BASE);
await G(() => window.__game.ready);
await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 120000 });
await page.waitForTimeout(1500);
await shot('01-title');
await G(() => window.__game.showScreen('howto'));
await shot('02-howto');
await G(() => window.__game.showScreen('nohowto'));

// --- a run on seed 1 ---
const snap0 = await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
check('run starts on seed 1', snap0.screen === 'play' && snap0.mode === 'play', JSON.stringify(snap0.tower));
// The same seed must give the same tower in the browser (generated in the worker) as in Node. Only
// Chromium is available here, so this compares V8 with V8; run it under Firefox/WebKit before a backend.
const hashNode = towerHash(generateTower(1));
const hashPage = await G(`(${towerHash.toString()})(window.__game.tower())`);
check('seed 1 gives the same tower in the browser worker as in Node', hashNode === hashPage, `${hashNode} vs ${hashPage}`);
await G(() => window.__game.setManual(true));
await G(() => { const g = window.__game; g.setDusk(0.1); const t = g.tower(); const a = t.blocks[t.route[0]], b = t.blocks[t.route[1]]; g.look(Math.atan2(b.z - a.z, b.x - a.x), -0.18); });
await shot('03-start-dusk10');
// walk forward for a second, then jump
const moved = await G(() => {
  const g = window.__game; const s0 = g.snapshot();
  g.setInput({ mx: Math.cos(s0.yaw), mz: Math.sin(s0.yaw), jump: false, sprint: false, yaw: s0.yaw });
  g.step(40); g.setInput({ mx: Math.cos(s0.yaw), mz: Math.sin(s0.yaw), jump: true, yaw: s0.yaw }); const ev = g.step(20); g.clearInput();
  const s1 = g.snapshot();
  return { d: Math.hypot(s1.player.x - s0.player.x, s1.player.z - s0.player.z), jumped: ev.some((e) => e.type === 'jump') };
});
check('manual input moves and jumps the player', moved.d > 1 && moved.jumped, JSON.stringify(moved));
await G(() => { const g = window.__game; g.clearInput(); g.step(200); });
const dc = await G(() => window.__game.render());
check('draw calls during play <= 8', dc <= 8, String(dc));

// mid tower, looking up the tower
await G(() => { const g = window.__game; const t = g.tower(); const id = t.route[18]; g.teleport(id); g.step(1); const b = t.blocks[id], n = t.blocks[t.route[19]]; g.look(Math.atan2(n.z - b.z, n.x - b.x) + 0.5, 0.35); g.setDusk(0.5); });
await shot('04-mid-dusk50');
// a junction and its rest platform
await G(() => { const g = window.__game; const t = g.tower(); const r = t.blocks[t.rests[1]], j = t.blocks[r.junctionOf]; const pv = t.blocks[t.route[t.route.indexOf(j.id) - 1]]; g.teleport(pv.id); g.step(1); g.look(Math.atan2(r.z - pv.z, r.x - pv.x), -0.2); g.setDusk(0.3); });
await shot('05-junction-rest');
// near the summit, night coming
await G(() => { const g = window.__game; const t = g.tower(); const id = t.route[t.route.length - 4]; g.teleport(id); g.step(1); const b = t.blocks[id], n = t.blocks[t.topId]; g.look(Math.atan2(n.z - b.z, n.x - b.x), 0.25); g.setDusk(0.95); });
await shot('06-near-summit-dusk95');
await G(() => window.__game.setDusk(null));

// --- the proven runner through the real loop ---
const fresh = await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
await G(() => window.__game.setManual(true));
const climb = await G(() => window.__game.botClimb({}));
const sWon = await G(() => window.__game.snapshot());
check('botClimb reaches the summit through stepRun', climb.ok && sWon.mode === 'won', JSON.stringify(climb));
check('bot time equals the proven par', climb.ticks === fresh.tower.parTicks, `${climb.ticks} vs ${fresh.tower.parTicks}`);
await page.waitForFunction(() => window.__game.snapshot().screen === 'summit', null, { timeout: 60000, polling: 500 });
await shot('07-summit');

// --- build mode ---
const opened = await G(() => window.__game.build.open());
check('build mode opens after a win', opened === true);
const refused = await G(() => window.__game.build.set({ gap: 4.75, rise: 0.6, kind: 'still' }));
check('out-of-range block is refused with the range message', !refused.ok && refused.message === 'Out of range - keep the gap 1 to 4.5 m and the rise 0.3 to 1.2 m.', refused.message);
const far = await G(() => window.__game.build.set({ gap: 4.5, rise: 1.2, kind: 'still', size: 0.8 }));
check('a refused block offers the nearest valid spot', !far.ok && far.suggestion && far.suggestion.gap < 4.5, JSON.stringify(far.suggestion));
await page.waitForTimeout(300);
await shot('08-build-refused');
await page.click('#btnSuggest');
const afterSug = await G(async () => { await new Promise((r) => setTimeout(r, 50)); return window.__game.build.validate(); });
check('taking the suggestion gives a reachable block', afterSug.code === 'name' || afterSug.ok, afterSug.message);
const fresh0 = await G(() => window.__game.build.set({ gap: 2, rise: 0.6, kind: 'still', size: 1.0 }));
const status0 = await page.textContent('#buildStatus'), need0 = await page.textContent('#buildNeed');
check('a valid block without a signature reads as reachable, with the signature asked separately', /^Reachable/.test(status0) && /signature/.test(need0) && fresh0.code === 'name', `${status0} | ${need0}`);
await G(() => window.__game.build.set({ kind: 'slider', P: 4, A: 2.5, axis: 'across' }));
await page.waitForTimeout(300);
const footer = await G(() => { const b = document.querySelector('#build .bbody').getBoundingClientRect(), a = document.querySelector('#build .actions').getBoundingClientRect(); return { bodyBottom: b.bottom, actionsTop: a.top, sigVisible: document.getElementById('sigInput').getBoundingClientRect().bottom <= innerHeight }; });
check('the build footer never covers the rows and the signature field is on screen', footer.bodyBottom <= footer.actionsTop + 0.5 && footer.sigVisible, JSON.stringify(footer));
await shot('08b-build-slider');
const valid = await G(() => window.__game.build.set({ gap: 2, rise: 0.6, kind: 'sinker', size: 1.0, P: 4, o: 1, D: 1.2 }));
await page.evaluate(() => { document.getElementById('sigInput').value = 'Tester'; });
const v2 = await G(() => window.__game.build.validate());
check('a sensible block validates', v2.ok, v2.message);
await shot('09-build-valid');
const conf = await G(() => window.__game.build.confirm('Tester'));
check('confirm stores the block', conf.ok && conf.seq === 1, JSON.stringify(conf));
await page.waitForTimeout(600);
await shot('10-signed');
void valid;

// --- reload: the block persists and is still climbable ---
await page.reload();
await G(() => window.__game.ready);
const s2 = await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
check('after reload the tower carries the placed block', s2.tower.placed === 1, JSON.stringify(s2.tower));
await G(() => window.__game.setManual(true));
// ghost of the first (best-time) climb plus the landing marker while airborne: still <= 8 draw calls
await page.waitForTimeout(500);
const dcAir = await G(() => { const g = window.__game; const t = g.tower(); const a = t.blocks[t.route[0]], b = t.blocks[t.route[1]]; const yaw = Math.atan2(b.z - a.z, b.x - a.x);
  g.look(yaw + 0.25, -0.1); g.setInput({ mx: 0, mz: 0, jump: true, yaw }); g.step(30); const dc = g.render(); g.clearInput(); return dc; });
check('draw calls with ghost and landing marker <= 8', dcAir <= 8, String(dcAir));
await shot('10b-ghost-airborne');
await G(() => { const g = window.__game; g.teleport(g.tower().route[0]); });
const climb2 = await G(() => window.__game.botClimb({}));
const s3 = await G(() => window.__game.snapshot());
check('botClimb still reaches the new top', climb2.ok && s3.mode === 'won' && s3.player.blockId === s3.tower.topId, JSON.stringify(climb2));
await page.waitForFunction(() => window.__game.snapshot().screen === 'summit', null, { timeout: 60000, polling: 500 });
// look at the placed block with its label
await G(() => { const g = window.__game; const t = g.tower(); const top = t.blocks[t.topId]; g.showScreen('play'); });

// --- nightfall ---
await G(() => window.__game.start({ mode: 'seed', seed: 2 }));
await G(() => window.__game.setManual(true));
const night = await G(() => { const g = window.__game; const n = g.snapshot().tower.nightTicks; let ev = []; for (let i = 0; i < n; i += 2000) ev = ev.concat(g.step(Math.min(2000, n - i)).filter((e) => e.type === 'night')); return { ev: ev.length, s: g.snapshot() }; });
check('night falls at the limit', night.ev === 1 && night.s.mode === 'night');
await page.waitForFunction(() => window.__game.snapshot().screen === 'night', null, { timeout: 60000, polling: 500 });
await shot('11-night');

// --- low quality ---
await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
await G(() => { const g = window.__game; g.setManual(true); g.setQuality('low'); const t = g.tower(); g.teleport(t.route[10]); g.step(1); const b = t.blocks[t.route[10]], n = t.blocks[t.route[11]]; g.look(Math.atan2(n.z - b.z, n.x - b.x), 0.0); g.setDusk(0.4); });
await shot('12-low-quality');
const lowSnap = await G(() => window.__game.snapshot());
check('quality toggles to low', lowSnap.quality === 'low');
await G(() => window.__game.setQuality('high'));

// --- a real button-driven start with audio running, then the bot climbs part way with music ---
await G(() => { const g = window.__game; g.showScreen('title'); });
await page.fill('#seedInput', 'dunes at dusk');
await page.click('#btnSeed');
await page.waitForFunction(() => window.__game.snapshot().screen === 'play', null, { timeout: 120000, polling: 500 });
await G(() => window.__game.setManual(true));
const partial = await G(() => { const g = window.__game; const t = g.tower(); return g.botClimb({ toBlockId: t.route[14] }); });
await G(() => window.__game.setManual(false));
await page.waitForTimeout(3000);
const sa = await G(() => window.__game.snapshot());
check('button start runs with an audio context and the bot climbs part way', partial.ok && sa.audio === 'running' && sa.score.pending > 5 && sa.mode === 'play', `${JSON.stringify(partial)} audio=${sa.audio} pending=${sa.score.pending.toFixed(1)}`);
await shot('16-audio-run');

// --- review fixes: pausing right after the win, records on quitting, hint order ---
await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
await G(() => window.__game.setManual(true));
await G(() => window.__game.botClimb({}));
await page.keyboard.press('KeyP');
await page.waitForTimeout(2000);
const afterWinP = await G(() => window.__game.snapshot());
check('P right after landing on the top does not lose the Summit screen', afterWinP.screen === 'summit' && afterWinP.mode === 'won', afterWinP.screen);
await G(() => window.__game.storage.clear());
await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
await G(() => window.__game.setManual(true));
await G(() => window.__game.botClimb({ toBlockId: window.__game.tower().route[9] }));
const hQuit = (await G(() => window.__game.snapshot())).height;
await page.keyboard.press('Escape');
await page.click('#btnTitlePause');
await page.waitForTimeout(500);
const rec = await G(() => JSON.parse(localStorage.getItem('omb.v1.record.seed-1') || 'null'));
check('leaving a run records its best height', rec && Math.abs(rec.bestHeight - hQuit) < 0.01, JSON.stringify(rec));
// hints: one flag each, so an early on-beat hint no longer hides the sprint / Rest hints
await G(() => { localStorage.removeItem('omb.v1.settings'); });
await page.reload(); await G(() => window.__game.ready);
await G(() => window.__game.start({ mode: 'seed', seed: 1 }));
await G(() => window.__game.setManual(true));
await G(() => { const g = window.__game, t = g.tower(); return g.botClimb({ toBlockId: t.blocks[t.rests[0]].junctionOf }); });
const hintsSeen = await G(() => window.__game.snapshot().hintsShown);
check('every first-run hint fires once, whatever came first', hintsSeen.includes('sprint') && hintsSeen.includes('rest'), JSON.stringify(hintsSeen));
// keep climbing after night
await G(() => window.__game.start({ mode: 'seed', seed: 2 }));
await G(() => window.__game.setManual(true));
await G(() => { const g = window.__game; g.step(g.snapshot().tower.nightTicks); });
await page.waitForFunction(() => window.__game.snapshot().screen === 'night', null, { timeout: 60000, polling: 300 });
await page.click('#btnKeepClimbing');
const kc = await G(() => window.__game.snapshot());
check('KEEP CLIMBING continues the run as practice from the checkpoint', kc.screen === 'play' && kc.mode === 'play' && kc.practice && kc.player.grounded, JSON.stringify({ s: kc.screen, m: kc.mode, p: kc.practice }));

check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
check('no failed requests', failed.length === 0, failed.slice(0, 5).join(' | '));
check('no external requests', external.length === 0, external.slice(0, 5).join(' | '));

// --- phone ---
const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
pp.on('pageerror', (e) => errors.push('phone pageerror: ' + e.message));
await pp.goto(BASE);
await pp.evaluate(() => window.__game.ready);
await pp.evaluate(() => window.__game.start({ mode: 'seed', seed: 1 }));
await pp.evaluate(() => { const g = window.__game; g.setManual(true); g.step(5); });
await pp.waitForTimeout(500);
await pp.screenshot({ path: `${OUT}/13-phone-landscape.png` }); console.log('shot 13-phone-landscape');
const ps = await pp.evaluate(() => window.__game.snapshot());
check('touch devices default to low quality', ps.quality === 'low');
await pp.setViewportSize({ width: 390, height: 844 });
await pp.waitForTimeout(500);
await pp.screenshot({ path: `${OUT}/14-phone-portrait.png` }); console.log('shot 14-phone-portrait');
await pp.evaluate(() => document.getElementById('btnRotateOk').click());
await pp.waitForTimeout(400);
await pp.screenshot({ path: `${OUT}/15-phone-portrait-play.png` }); console.log('shot 15-phone-portrait-play');
// synthetic touches: push the left stick forward, then press JUMP
await pp.setViewportSize({ width: 844, height: 390 });
const touchRes = await pp.evaluate(async () => {
  // Stepped by hand (setManual) so the result does not depend on how fast this machine renders.
  const g = window.__game; g.setManual(true);
  const el = document.getElementById('touch');
  const mk = (id, x, y, target) => new Touch({ identifier: id, target, clientX: x, clientY: y });
  const fire = (type, touches, target) => target.dispatchEvent(new TouchEvent(type, { changedTouches: touches, touches, bubbles: true, cancelable: true }));
  const s0 = g.snapshot();
  const t = g.tower(); const b = t.blocks[t.route[1]];
  g.look(Math.atan2(b.z - s0.player.z, b.x - s0.player.x), -0.1);
  fire('touchstart', [mk(1, 150, 250, el)], el);
  fire('touchmove', [mk(1, 150, 200, el)], el);
  g.step(60);                                   // half a second with the stick pushed forward
  const s1 = g.snapshot();
  const jb = document.getElementById('jumpBtn');
  fire('touchstart', [mk(2, 780, 330, jb)], jb);
  await new Promise((r) => setTimeout(r, 300));  // the next frame applies the JUMP press
  g.step(12);
  const s2 = g.snapshot();
  fire('touchend', [mk(2, 780, 330, jb)], jb);
  fire('touchend', [mk(1, 150, 200, el)], el);
  return { moved: Math.hypot(s1.player.x - s0.player.x, s1.player.z - s0.player.z), tick: s1.tick - s0.tick, airborneOrUp: !s2.player.grounded || s2.player.y > s1.player.y + 0.05 || s2.player.blockId !== s1.player.blockId };
});
check('touch stick moves the player and the JUMP button jumps', touchRes.moved > 0.3 && touchRes.airborneOrUp, JSON.stringify(touchRes));
// review fix: on a phone the HUD pause and mute buttons and the restart button take real taps
const tapAt = async (id) => { const c = await pp.evaluate((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, id); await pp.touchscreen.tap(c[0], c[1]); await pp.waitForTimeout(250); };
await pp.evaluate(() => window.__game.setManual(true));
const pm0 = await pp.evaluate(() => window.__game.snapshot());
await tapAt('btnMute');
const pm1 = await pp.evaluate(() => window.__game.snapshot());
check('tapping the HUD mute button mutes', pm1.muted !== pm0.muted, `${pm0.muted} -> ${pm1.muted}`);
await tapAt('tRestart');
await pp.evaluate(() => window.__game.step(2));
const pr = await pp.evaluate(() => window.__game.snapshot());
check('tapping restart-from-checkpoint restarts', pr.falls === pm1.falls + 1, `${pm1.falls} -> ${pr.falls}`);
await tapAt('btnPause');
const pz = await pp.evaluate(() => window.__game.snapshot());
check('tapping the HUD pause button pauses', pz.screen === 'pause', pz.screen);
await pp.screenshot({ path: `${OUT}/17-phone-pause.png` }); console.log('shot 17-phone-pause');
const tl = await pp.evaluate(() => { window.__game.showScreen('title'); const t = document.getElementById('title'), h = t.querySelector('h1').getBoundingClientRect(); return { top: h.top, over: t.scrollHeight - t.clientHeight }; });
check('the title fits a landscape phone (logo not clipped)', tl.top >= 0, JSON.stringify(tl));
await pp.screenshot({ path: `${OUT}/18-phone-title.png` }); console.log('shot 18-phone-title');
await pp.evaluate(async () => { const g = window.__game; await g.start({ mode: 'seed', seed: 1 }); g.setManual(true); g.botClimb({}); });
await pp.waitForFunction(() => window.__game.snapshot().screen === 'summit', null, { timeout: 60000, polling: 300 });
await pp.evaluate(() => window.__game.build.open());
await pp.evaluate(() => window.__game.build.set({ kind: 'slider', gap: 2, rise: 0.6 }));
await pp.waitForTimeout(300);
const pb = await pp.evaluate(() => { const b = document.getElementById('build').getBoundingClientRect(), body = document.querySelector('#build .bbody').getBoundingClientRect(), a = document.querySelector('#build .actions').getBoundingClientRect();
  return { panel: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], bodyH: Math.round(body.height), overlap: body.bottom - a.top }; });
check('landscape phone build panel is a side column with a visible, uncovered body', pb.panel[2] <= 360 && pb.bodyH >= 100 && pb.overlap <= 0.5, JSON.stringify(pb));
await pp.screenshot({ path: `${OUT}/19-phone-build.png` }); console.log('shot 19-phone-build');
check('no errors on the phone', !errors.some((e) => e.startsWith('phone')), errors.join(' | '));
// review fix: a touchscreen laptop with a mouse still gets mouse look
const hyb = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
const hp = await hyb.newPage();
await hp.addInitScript(() => { window.__locks = 0; const o = HTMLCanvasElement.prototype.requestPointerLock; HTMLCanvasElement.prototype.requestPointerLock = function () { window.__locks++; return o ? o.call(this) : undefined; }; });
await hp.goto(BASE);
await hp.evaluate(() => window.__game.ready);
await hp.evaluate(() => window.__game.start({ mode: 'seed', seed: 1 }));
await hp.mouse.move(600, 300); await hp.mouse.move(650, 320);
const l0 = await hp.evaluate(() => window.__locks);
await hp.mouse.click(640, 360); await hp.waitForTimeout(300);
const hs = await hp.evaluate(() => ({ locks: window.__locks, touchUI: window.__game.touchUI(), touchHidden: document.getElementById('touch').classList.contains('hidden') }));
check('with touch support and a mouse, a click requests pointer lock and the touch overlay hides', hs.locks > l0 && !hs.touchUI && hs.touchHidden, JSON.stringify(hs));
await hyb.close();

await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
