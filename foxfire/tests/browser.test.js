// Playwright smoke and screenshot run. Usage: node tests/browser.test.js
// Serves the repository root with python3 -m http.server and opens /foxfire/.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { newRun, legalActions, applyAction } from '../src/rules/engine.js';
import { POLICIES } from '../src/rules/bots.js';
import { check, done } from './lib.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PORT = 8000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}/foxfire/`;
const SHOTS = '/tmp/shots/foxfire/';
mkdirSync(SHOTS, { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function simulate(seed, policy, legacy, until) {
  let S = newRun(seed, { mode: 'random', legacy, firstRun: false });
  for (let k = 0; k < 3000 && S.phase !== 'won' && S.phase !== 'lost'; k++) {
    if (until && until(S)) return S;
    const a = { ...POLICIES[policy](S, legalActions(S), {}) }; delete a.preview;
    S = applyAction(S, a).state;
  }
  return S;
}

async function main() {
  await sleep(700);
  const browser = await chromium.launch();
  const errors = [], foreign = [], failed = [];
  const watch = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('request', (r) => { if (!r.url().startsWith(`http://127.0.0.1:${PORT}/`) && !r.url().startsWith('data:')) foreign.push(r.url()); });
    page.on('requestfailed', (r) => failed.push(r.url()));
    page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
  };
  const shot = async (page, name) => { await sleep(260); await page.screenshot({ path: SHOTS + name + '.png' }); };

  // ---------------- phone, touch ----------------
  const phone = await browser.newContext({ ...devices['iPhone 12'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const p = await phone.newPage();
  watch(p);
  await p.goto(BASE);
  await p.evaluate(() => window.__game.storage.clear());
  await p.reload();
  await p.waitForFunction(() => !!window.__game);
  check('title renders', (await p.evaluate(() => window.__game.screen())) === 'title' && (await p.locator('.logo').isVisible()));
  await shot(p, 'title');
  // audio: first tap starts the context; mute sets master gain 0
  await p.tap('.titlep .row-btns .choice:nth-child(3)'); // the sound toggle: first gesture + mute
  await sleep(300);
  const au = await p.evaluate(() => window.__game.audio());
  check('first tap starts the audio context', au.state === 'running', JSON.stringify(au));
  check('mute toggle sets master gain to 0', au.muted === true && au.master === 0, JSON.stringify(au));
  await p.tap('.titlep .row-btns .choice:nth-child(3)'); // unmute again
  check('unmute restores master gain', (await p.evaluate(() => window.__game.audio().master)) > 0.4);

  // a seeded run: first 10 actions by tapping real buttons
  await p.evaluate(() => window.__game.setSpeed(0));
  await p.evaluate(() => window.__game.newRun('browser-touch', { mode: 'random' }));
  await shot(p, 'gate');
  let taps = 0;
  for (let i = 0; i < 40 && taps < 10; i++) {
    const ph = await p.evaluate(() => window.__game.state().phase);
    if (await p.locator('.panel.swap').count()) { await p.tap('.panel.swap .scard .choice'); taps++; continue; }
    if (ph === 'gate') { await p.tap('.scard .choice >> nth=0'); taps++; }
    else if (ph === 'map') {
      await p.tap('#brightness .bright.b1');
      await p.locator('.nodebtn').first().tap();
      await p.waitForSelector('#preview .walk');
      await p.tap('#preview .walk'); taps++;
    } else if (ph === 'standoff') { await p.locator('.act').first().tap(); taps++; }
    else if (ph === 'won' || ph === 'lost') break;
    else { await p.locator('#sheet .choice:not([disabled])').first().tap(); taps++; }
  }
  const afterTaps = await p.evaluate(() => window.__game.snapshot());
  check('10 actions played by tapping real buttons', taps >= 10 && afterTaps.steps >= 2, JSON.stringify(afterTaps));
  // map at the three lights
  await p.evaluate(() => { for (let i = 0; i < 60 && window.__game.state().phase !== 'map'; i++) window.__game.step('casual'); });
  if ((await p.evaluate(() => window.__game.state().phase)) === 'map') {
    const radii = [];
    for (const b of [0, 1, 2]) {
      const btn = p.locator(`#brightness .bright.b${b}`);
      if (await btn.isEnabled()) await btn.tap();
      await sleep(350);
      radii.push(await p.evaluate(() => window.__game.visual().glowR));
      await shot(p, 'map-' + ['dim', 'steady', 'bright'][b]);
    }
    check('lantern glow radius differs by light (Dim < Steady < Bright)', radii[0] < radii[1] && radii[1] < radii[2], radii.map((x) => x.toFixed(0)).join('/'));
  }
  // horizontal scroll and button sizes at 390
  const sizes = await p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height > 0).map((b) => [b.className, Math.round(b.getBoundingClientRect().height)]));
  const small = sizes.filter(([, hgt]) => hgt < 44);
  check('every visible button is at least 44 px tall (phone, map)', small.length === 0, JSON.stringify(small.slice(0, 5)));
  const fin = await p.evaluate(() => window.__game.autoplay('casual', 800));
  check('autoplay reaches the end of the night', fin.won || fin.lost, JSON.stringify(fin));
  await sleep(300);
  const endVisible = await p.locator('.panel.end').isVisible();
  check('the win or lose screen appears', endVisible);
  await p.tap('.panel.end .choice.primary');
  check('"Walk again" starts a new run', (await p.evaluate(() => window.__game.state().phase)) === 'gate' && (await p.evaluate(() => window.__game.state().seed)) !== 'browser-touch');

  // ---------------- desktop ----------------
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const d = await desk.newPage();
  watch(d);
  await d.goto(BASE);
  await d.waitForFunction(() => !!window.__game);
  await d.evaluate(() => window.__game.storage.clear());
  await d.evaluate(() => window.__game.setSpeed(0));
  await d.evaluate(() => window.__game.newRun('browser-desk', { mode: 'random' }));
  await d.click('.scard .choice >> nth=0');
  await d.locator('.nodebtn').first().click(); // mouse: single click walks
  const dsnap = await d.evaluate(() => window.__game.snapshot());
  check('desktop: a mouse click on a path walks it', dsnap.steps === 1, JSON.stringify(dsnap));
  // screenshots of each kind of sheet, sky over time, and regions
  const want = new Set(['standoff', 'tale', 'waystone', 'well', 'shrine', 'spirit']);
  const seen = new Set();
  const regionsShot = new Set();
  for (let i = 0; i < 900; i++) {
    const s = await d.evaluate(() => { const S = window.__game.state(); return { phase: S.phase, region: S.region, row: S.row }; });
    if (s.phase === 'won' || s.phase === 'lost') break;
    if (want.has(s.phase) && !seen.has(s.phase)) { seen.add(s.phase); await shot(d, 'sheet-' + s.phase); }
    if (s.phase === 'map' && s.row >= 1 && !regionsShot.has(s.region)) { regionsShot.add(s.region); await shot(d, 'region-' + (s.region + 1)); }
    await d.evaluate(() => window.__game.step('expert'));
  }
  const dend = await d.evaluate(() => window.__game.snapshot());
  if (dend.won) await shot(d, 'win'); else await shot(d, 'lose-desktop');
  check('desktop: expert run reaches an end', dend.won || dend.lost, JSON.stringify(dend));
  check('desktop: saw standoff, tale and waystone sheets', ['standoff', 'tale', 'waystone'].every((x) => seen.has(x)), [...seen].join(','));
  // sky over time
  await d.evaluate(() => window.__game.newRun('sky-test', { mode: 'random' }));
  await d.evaluate(() => window.__game.step('casual'));
  for (const t of [0, 0.25, 0.5, 0.85, 1]) { await d.evaluate((x) => window.__game.setTime(x), t); await shot(d, 'sky-' + String(t).replace('.', '')); }
  await d.evaluate(() => window.__game.setTime(null));
  // a win if the first did not win
  if (!dend.won) {
    for (let k = 0; k < 20; k++) {
      await d.evaluate((sd) => window.__game.newRun(sd, { mode: 'random' }), 'win-' + k);
      const r = await d.evaluate(() => { while (window.__game.state().phase !== 'won' && window.__game.state().phase !== 'lost') window.__game.step('expert'); return window.__game.snapshot(); });
      if (r.won) { await shot(d, 'win'); break; }
    }
  }
  // help and best runs from the title
  await d.evaluate(() => window.__game.toTitle());
  await d.click('text=How to Play');
  check('How to Play opens', (await d.evaluate(() => window.__game.screen())) === 'help');
  await shot(d, 'help');
  await d.click('.panel.help .choice.primary');
  await d.click('text=Best Runs');
  check('Best Runs opens', (await d.evaluate(() => window.__game.screen())) === 'best');
  await shot(d, 'best-runs');
  await d.click('.panel.best .choice.primary');

  // ---------------- forced loss -> legacy -> ghost ----------------
  let lossSeed = null;
  for (let i = 0; i < 200 && !lossSeed; i++) { const S = simulate('loss' + i, 'novice', [], null); if (S.phase === 'lost') lossSeed = 'loss' + i; }
  await d.evaluate(() => window.__game.storage.clear());
  await d.evaluate((sd) => window.__game.newRun(sd, { mode: 'random', legacy: [] }), lossSeed);
  const lost = await d.evaluate(() => window.__game.autoplay('novice', 2000));
  check(`forced loss with seed ${lossSeed} and the novice bot`, lost.lost, JSON.stringify(lost));
  await shot(d, 'lose');
  const legacy = await d.evaluate(() => window.__game.storage.dump().legacy);
  check('a legacy record is stored for the lost wanderer', Array.isArray(legacy) && legacy.length === 1 && legacy[0].name === lost.name, JSON.stringify(legacy));
  let ghostSeed = null;
  for (let i = 0; i < 300 && !ghostSeed; i++) {
    const S = simulate('ghost' + i, 'casual', legacy, (st) => st.phase === 'ghost');
    if (S.phase === 'ghost') ghostSeed = 'ghost' + i;
  }
  await d.evaluate((sd) => window.__game.newRun(sd, { mode: 'random' }), ghostSeed);
  const gp = await d.evaluate(() => { for (let i = 0; i < 600; i++) { const ph = window.__game.state().phase; if (ph === 'ghost' || ph === 'won' || ph === 'lost') return ph; window.__game.step('casual'); } return 'none'; });
  check('a following run with that legacy shows the ghost sheet', gp === 'ghost' && (await d.locator('#sheet .ghostcard').isVisible()), gp + ' ' + ghostSeed);
  await shot(d, 'ghost');

  // ---------------- 360 px: no horizontal scroll ----------------
  const narrow = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const n = await narrow.newPage();
  watch(n);
  await n.goto(BASE);
  await n.waitForFunction(() => !!window.__game);
  await n.evaluate(() => window.__game.setSpeed(0));
  const scrolls = [];
  scrolls.push(await n.evaluate(() => document.documentElement.scrollWidth));
  await n.evaluate(() => window.__game.newRun('narrow', { mode: 'random' }));
  scrolls.push(await n.evaluate(() => document.documentElement.scrollWidth));
  for (let i = 0; i < 80; i++) {
    const ph = await n.evaluate(() => window.__game.state().phase);
    if (ph === 'standoff') { scrolls.push(await n.evaluate(() => document.documentElement.scrollWidth)); await shot(n, 'narrow-standoff'); break; }
    await n.evaluate(() => window.__game.step('casual'));
  }
  check('no horizontal scroll at 360 px', scrolls.every((w) => w <= 360), scrolls.join(','));
  const nsizes = await n.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height > 0).map((b) => [b.className, Math.round(b.getBoundingClientRect().height)]));
  const nsmall = nsizes.filter(([, hgt]) => hgt < 44);
  check('every visible button is at least 44 px tall (360 px, standoff)', nsmall.length === 0, JSON.stringify(nsmall.slice(0, 5)));

  check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  check('no failed requests', failed.length === 0, failed.slice(0, 5).join(' | '));
  check('zero requests to other origins', foreign.length === 0, foreign.slice(0, 5).join(' | '));
  await browser.close();
}

main().catch((e) => { console.log('FAIL browser test crashed:', e.message); process.exitCode = 1; }).finally(() => { server.kill(); done(); });
