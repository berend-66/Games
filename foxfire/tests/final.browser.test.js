// Playwright regressions for the final pass (UI side of the second-round findings).
// Usage: node tests/final.browser.test.js   (serves the repository root; screenshots: /tmp/shots/foxfire/final/)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { check, done } from './lib.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PORT = 8000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}/foxfire/`;
const SHOTS = '/tmp/shots/foxfire/final/';
mkdirSync(SHOTS, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wrap = (d) => JSON.stringify({ schema: 1, data: d });

async function main() {
  await sleep(700);
  const browser = await chromium.launch();
  const errors = [];
  const open = async (w, h, seed = null, opts = {}) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 });
    if (seed) await c.addInitScript((kv) => { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); for (const k in kv) localStorage.setItem('foxfire.v1.' + k, kv[k]); sessionStorage.setItem('seeded', '1'); } }, seed);
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${w}x${h}${opts.label ? ' ' + opts.label : ''}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${w}x${h}: ${m.text()}`); });
    await p.goto(BASE); await p.waitForFunction(() => !!window.__game);
    if (!seed) { await p.evaluate(() => window.__game.storage.clear()); }
    return p;
  };
  const toPhase = (p, ph, pol = 'heuristic', max = 900) => p.evaluate(([ph, pol, max]) => { for (let i = 0; i < max; i++) { const s = window.__game.state(); if (!s || s.phase === ph || s.phase === 'won' || s.phase === 'lost') return s && s.phase; window.__game.step(pol); } return 'none'; }, [ph, pol, max]);

  // 1. the HUD forecast during the Long Dark fight is solved from the fight itself
  {
    const p = await open(390, 844);
    let fights = 0, wrong = [], shot = false;
    for (const seed of ['ld1', 'ld2', 'ld3', 'ld4', 'ld5', 'ld6']) {
      await p.evaluate((s) => { window.__game.setSpeed(0); window.__game.newRun(s, { firstRun: false, legacy: [] }); }, seed);
      const ph = await toPhase(p, 'threshold');
      if (ph !== 'threshold') continue;
      await p.evaluate(() => { const a = window.__game.legal().find((x) => x.choice === 'face'); window.__game.act(a); });
      fights++;
      for (let t = 0; t < 16; t++) {
        const r = await p.evaluate(() => {
          const s = window.__game.state();
          if (!s || s.phase !== 'standoff') return null;
          const win = window.__game.legal().some((a) => /banished/.test(a.preview.text));
          const chip = document.querySelector('.chip.fc');
          return { win, text: chip ? chip.innerText : '', short: chip ? chip.classList.contains('short') : false, marker: !!document.querySelector('.gauge .need'), oil: s.oil, dread: s.standoff.dread };
        });
        if (!r) break;
        if (r.win && (r.short || !/banish/i.test(r.text))) wrong.push(JSON.stringify(r));
        if (r.marker) wrong.push('arrival marker shown mid-fight');
        if (!shot && r.win) { await p.evaluate(() => window.__game.setSpeed(1)); await sleep(500); await p.screenshot({ path: SHOTS + 'ld-midfight-chip.png' }); await p.evaluate(() => window.__game.setSpeed(0)); shot = true; }
        await p.evaluate(() => window.__game.step('heuristic'));
      }
    }
    check(`Long Dark: in ${fights} fights the chip says "banish" whenever a Flare banishes, never "short", and the arrival marker is hidden`, fights >= 3 && wrong.length === 0, wrong.slice(0, 3).join(' | '));
    await p.context().close();
  }

  // 2. storage of the wrong shape never breaks a screen
  {
    const cases = {
      'best garbage': { best: wrap('garbage') }, 'best nulls': { best: wrap([null, 5, { score: 'x' }]) }, 'legacy object': { legacy: wrap({ x: 1 }) },
      'legacy nulls': { legacy: wrap([null, { name: 'x' }]) }, 'notes {}': { notes: wrap({}) }, 'notes string': { notes: wrap('zz') }, 'settings string': { settings: wrap('str') },
      'save oil 1e9': { save: wrap({ v: 2, version: '1.2.0', oil: 1e9, phase: 'map' }) },
    };
    for (const [name, kv] of Object.entries(cases)) {
      const before = errors.length;
      const p = await open(390, 844, kv, { label: name });
      await sleep(300);
      const resume = await p.locator('#overlay button', { hasText: 'Resume' }).count();
      await p.click('text=Best Runs'); await sleep(150);
      const bestOk = await p.locator('.panel.best').isVisible();
      await p.keyboard.press('Escape');
      const end = await p.evaluate(() => { window.__game.setSpeed(0); window.__game.newRun('stor', { firstRun: false }); return window.__game.autoplay('heuristic', 900); });
      await sleep(200);
      const panel = await p.locator('.panel.end').isVisible();
      check(`storage "${name}": title, Best Runs, standoffs and the end panel all work`, bestOk && panel && (end.won || end.lost) && errors.length === before && resume === 0, errors.slice(before).join(' | '));
      await p.context().close();
    }
  }

  // 3. coach marks never cover a tall sheet's heading on a short phone; the standoff coach knows the Moth
  {
    const p = await open(360, 640);
    const over = async (phase) => {
      await p.evaluate(() => { window.__game.setSpeed(0); });
      const ph = await toPhase(p, phase);
      if (ph !== phase) return null;
      await p.evaluate(() => window.__game.setSpeed(1)); await sleep(700);
      return p.evaluate(() => {
        const c = document.querySelector('#coach.on'); const hd = document.querySelector('#sheet .sh-head h2');
        if (!c || !hd) return { coach: !!c };
        return { coach: true, cb: c.getBoundingClientRect().bottom, ht: hd.getBoundingClientRect().top };
      });
    };
    await p.evaluate(() => { window.__game.storage.clear(); window.__game.newRun('coach-w', { firstRun: false }); });
    const w = await over('waystone');
    await p.screenshot({ path: SHOTS + 'coach-waystone-360.png' });
    check('360x640 waystone: the coach mark ends above the sheet heading', !!w && w.coach && w.cb <= w.ht, JSON.stringify(w));
    await p.evaluate(() => { window.__game.toTitle(); window.__game.newRun('coach-t', { firstRun: false }); });
    const t = await over('threshold');
    await p.screenshot({ path: SHOTS + 'coach-threshold-360.png' });
    check('360x640 Threshold: the coach mark ends above the sheet heading', !!t && t.coach && t.cb <= t.ht, JSON.stringify(t));
    // Long Dark: no generic standoff coach (it would mention Slip)
    await p.evaluate(() => { const a = window.__game.legal().find((x) => x.choice === 'face'); window.__game.act(a); });
    await sleep(400);
    const ldCoach = await p.evaluate(() => { const c = document.querySelector('#coach.on'); return c ? c.innerText : ''; });
    check('Long Dark: the generic standoff coach does not appear', !/Slip away/.test(ldCoach), ldCoach);
    // Moth: the standoff coach drops the Slip clause
    await p.evaluate(() => { window.__game.storage.clear(); window.__game.setSpeed(0); window.__game.toTitle(); window.__game.newRun('moth-coach', { firstRun: false }); });
    const offers = await p.evaluate(() => window.__game.state().encounter.offers);
    if (offers.includes('moth')) await p.evaluate(() => window.__game.act({ type: 'pact', spirit: 'moth' }));
    const mothRun = offers.includes('moth');
    if (mothRun) {
      await toPhase(p, 'standoff', 'casual');
      await p.evaluate(() => window.__game.setSpeed(1)); await sleep(500);
      const txt = await p.evaluate(() => { const c = document.querySelector('#coach.on'); return c ? c.innerText : ''; });
      check('Moth: the standoff coach does not offer a Slip', /Flare/.test(txt) && !/Slip/.test(txt), txt);
    }
    await p.context().close();
  }

  // 4. standoff at 360x640 with a pact action and a Waver: every action fits without scrolling
  {
    const p = await open(360, 640);
    let checked = 0, bad = [];
    for (const seed of ['so1', 'so2', 'so3', 'so4', 'so5', 'so6', 'so7', 'so8']) {
      await p.evaluate((s) => { window.__game.setSpeed(0); window.__game.toTitle(); window.__game.newRun(s, { firstRun: false }); window.__game.act({ type: 'pact', spirit: window.__game.state().encounter.offers[0] }); }, seed);
      for (let k = 0; k < 6; k++) {
        const ph = await toPhase(p, 'standoff', 'casual', 300);
        if (ph !== 'standoff') break;
        await p.evaluate(() => window.__game.setSpeed(1)); await sleep(450);
        const r = await p.evaluate(() => {
          const sh = document.querySelector('#sheet'); const sb = sh.getBoundingClientRect().bottom;
          const acts = [...document.querySelectorAll('#sheet .act')];
          const below = acts.filter((b) => b.getBoundingClientRect().bottom > sb + 1).map((b) => b.innerText.split('\n')[0]);
          const intent = document.querySelector('.intent'); const ih = intent ? intent.getBoundingClientRect().height : 0;
          return { n: acts.length, below, ih };
        });
        if (r.n >= 5) { checked++; if (r.below.length || r.ih > 46) bad.push(JSON.stringify(r)); if (checked === 1) await p.screenshot({ path: SHOTS + 'standoff-360-5acts.png' }); }
        await p.evaluate(() => { window.__game.setSpeed(0); window.__game.step('casual'); });
      }
    }
    check(`360x640: in ${checked} standoffs with 5+ actions every button is visible and the intent is one line`, checked >= 2 && bad.length === 0, bad.slice(0, 2).join(' | '));
    await p.context().close();
  }

  // 5. the end panel ignores keys for a moment
  {
    const p = await open(390, 844);
    await p.evaluate(() => { window.__game.setSpeed(1); window.__game.newRun('mash', { firstRun: false }); });
    await p.evaluate(() => window.__game.abandon());
    const seed0 = await p.evaluate(() => window.__game.state().seed);
    // press "1" every 70 ms while the panel is younger than 650 ms (timed on the page's own clock)
    let presses = 0;
    while ((await p.evaluate(() => window.__game.visual().endAge)) < 650) { await p.keyboard.press('1'); presses++; await sleep(70); }
    const still = await p.evaluate(() => ({ seed: window.__game.state().seed, phase: window.__game.state().phase, panel: !!document.querySelector('.panel.end') }));
    check(`end panel: ${presses} number keys mashed in its first 650 ms do not start a new run`, presses >= 2 && still.seed === seed0 && still.phase === 'lost' && still.panel, JSON.stringify(still));
    await sleep(500);
    await p.keyboard.press('1');
    const after = await p.evaluate(() => ({ seed: window.__game.state() && window.__game.state().seed, phase: window.__game.state() && window.__game.state().phase }));
    check('end panel: after the grace a number key works', after.seed !== seed0 && after.phase === 'gate', JSON.stringify(after));
    await p.context().close();
  }

  // 6. long seeds are cut, and long text wraps
  {
    const p = await open(390, 844);
    await p.reload(); await p.waitForFunction(() => !!window.__game);
    await p.fill('#seedIn', 'x'.repeat(300));
    await p.click('text=Wander');
    const seed = await p.evaluate(() => window.__game.state().seed);
    check('seed: a 300-character seed is cut to 32', seed.length === 32, seed.length);
    await p.evaluate(() => window.__game.abandon());
    await sleep(1800);
    const endFits = await p.evaluate(() => { const pn = document.querySelector('.panel.end'); return pn && pn.scrollWidth <= pn.clientWidth + 1; });
    await p.screenshot({ path: SHOTS + 'longseed-end.png' });
    check('seed: the end panel does not overflow sideways', endFits);
    await p.evaluate(() => { window.__game.toTitle(); window.__game.showOverlay('best'); });
    const bestFits = await p.evaluate(() => { const pn = document.querySelector('.panel.best'); return pn && pn.scrollWidth <= pn.clientWidth + 1; });
    await p.screenshot({ path: SHOTS + 'longseed-best.png' });
    check('seed: Best Runs does not overflow sideways at 390 px', bestFits);
    await p.context().close();
  }

  // 7. toasts: none stale on the title, none over a coach mark
  {
    const p = await open(390, 844);
    await p.evaluate(() => { window.__game.newRun('toast1', { firstRun: true }); });
    await sleep(900);
    await p.evaluate(() => window.__game.act({ type: 'pact', spirit: 'owl' }));
    await sleep(2300); // the region banner, then the light coach mark
    const both = await p.evaluate(() => ({ coach: !!document.querySelector('#coach.on'), toast: document.querySelector('#toast').classList.contains('on') }));
    check('first map: the discovery toast waits while the coach mark shows', both.coach && !both.toast, JSON.stringify(both));
    await p.screenshot({ path: SHOTS + 'first-map-coach.png' });
    await p.click('.coachbtn'); await sleep(500);
    const shown = await p.evaluate(() => ({ on: document.querySelector('#toast').classList.contains('on'), t: document.querySelector('#toast').innerText }));
    check('first map: after "Got it" the waiting toast shows', shown.on && /Owl/.test(shown.t), JSON.stringify(shown));
    await p.evaluate(() => window.__game.leaveRun());
    const t = await p.evaluate(() => document.querySelector('#toast').textContent);
    check('title: no stale toast text after leaving a run', t === '', t);
    await p.context().close();
  }

  // 8. first night: plain cards, no walking alone, wanderer above the sheet, and a standoff in region 1
  {
    const p = await open(390, 844);
    await p.reload(); await p.waitForFunction(() => !!window.__game);
    await p.click("text=Tonight's Path"); await sleep(900);
    const g = await p.evaluate(() => ({ first: window.__game.state().firstRun, tags: document.querySelectorAll('.stag').length, alone: /Walk alone/.test(document.querySelector('#sheet').innerText), plain: document.querySelectorAll('.splain').length, top: document.querySelector('#sheet').getBoundingClientRect().top }));
    await p.screenshot({ path: SHOTS + 'first-gate.png' });
    check('first night gate: three plain-language cards tagged for a first night, no Walk alone', g.first && g.tags === 3 && g.plain === 3 && !g.alone, JSON.stringify(g));
    const wy = await p.evaluate(() => window.__game.visual());
    check('first night gate: the wanderer stands above the sheet', wy.gateY !== undefined && wy.gateY < g.top, JSON.stringify({ gateY: wy.gateY, top: g.top }));
    await p.evaluate(() => { window.__game.setSpeed(0); window.__game.act({ type: 'pact', spirit: 'toad' }); });
    let saw = false;
    for (let i = 0; i < 60; i++) { const s = await p.evaluate(() => window.__game.state()); if (s.region > 0) break; if (s.phase === 'standoff') { saw = true; break; } await p.evaluate(() => window.__game.step('casual')); }
    check('first night: a standoff comes in region 1', saw);
    await p.evaluate(() => window.__game.setSpeed(1)); await sleep(700);
    const coachTxt = await p.evaluate(() => { const c = document.querySelector('#coach.on'); return c ? c.innerText : ''; });
    check('first night: the standoff coach mark fires at that standoff', /Read its intent/.test(coachTxt), coachTxt);
    await p.screenshot({ path: SHOTS + 'first-standoff.png' });
    await p.context().close();
  }

  // 9. the light preview on the map and the line after a step
  {
    const p = await open(390, 844);
    await p.evaluate(() => { window.__game.setSpeed(0); window.__game.newRun('pvw', { firstRun: false }); window.__game.act({ type: 'pact', spirit: window.__game.state().encounter.offers[0] }); });
    await p.evaluate(() => window.__game.setSpeed(1));
    await sleep(1900);
    const cb = p.locator('.coachbtn'); if (await cb.count()) await cb.click();
    await p.locator('.nodebtn').first().tap(); await sleep(300);
    const lc = await p.evaluate(() => [...document.querySelectorAll('.lcmp .lc')].map((x) => x.innerText));
    check('map: a tapped path shows what Dim, Steady and Bright would show from there', lc.length === 3 && /Steady/.test(lc[1]), JSON.stringify(lc));
    await p.screenshot({ path: SHOTS + 'light-preview.png' });
    await p.locator('.walk').click(); await sleep(1200);
    const ph = await p.evaluate(() => window.__game.state().phase);
    if (ph !== 'map') await p.evaluate(() => { window.__game.setSpeed(0); for (let i = 0; i < 8 && window.__game.state().phase !== 'map'; i++) window.__game.step('casual'); window.__game.setSpeed(1); });
    const shownLine = await p.evaluate(() => document.querySelector('#preview').innerText);
    check('map: after a step a line says what the light showed (or the hint shows)', /showed|Pick a light/.test(shownLine), shownLine);
    await p.context().close();
  }

  // 10. music level after the first gesture
  {
    const p = await open(390, 844);
    await p.reload(); await p.waitForFunction(() => !!window.__game);
    await p.mouse.click(200, 700);
    let peak = 0;
    for (let i = 0; i < 30; i++) { await sleep(150); peak = Math.max(peak, await p.evaluate(() => window.__game.audio().level)); }
    check(`audio: the music reaches the speakers at a peak RMS of ${peak.toFixed(3)} (floor 0.04)`, peak > 0.04);
    await p.context().close();
  }

  // 11. very small screens
  {
    const p = await open(320, 568);
    await p.evaluate(() => { window.__game.newRun('small', { firstRun: false }); window.__game.setSpeed(0); window.__game.act({ type: 'pact', spirit: window.__game.state().encounter.offers[0] }); });
    await sleep(300);
    const hud = await p.evaluate(() => { const r = document.querySelector('.gauge .region'); const n = document.querySelector('.oilnum').getBoundingClientRect(); const bar = document.querySelector('.gauge .bar').getBoundingClientRect(); return { regionShown: r && getComputedStyle(r).display !== 'none', barRight: bar.right, numLeft: n.left }; });
    check('320 px: the region label is hidden in the gauge and the bar ends before the oil number', !hud.regionShown && hud.barRight <= hud.numLeft, JSON.stringify(hud));
    await p.screenshot({ path: SHOTS + 'hud-320.png' });
    await p.context().close();
    const q = await open(320, 480);
    await q.evaluate(() => { window.__game.newRun('small2', { firstRun: true }); window.__game.setSpeed(0); window.__game.act({ type: 'pact', spirit: 'owl' }); });
    await sleep(300);
    const gap = await q.evaluate(() => { const ys = [...new Set([...document.querySelectorAll('.nodebtn')].map((b) => Math.round(b.getBoundingClientRect().top)))]; return { coach: !!document.querySelector('#coach.on'), lane: window.__game.visual().lane }; });
    await q.screenshot({ path: SHOTS + 'map-320x480-coach.png' });
    const onTop = await q.evaluate(() => { const r = document.querySelector('.coachbtn').getBoundingClientRect(); const hit = (x, y) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('.coachbtn')); }; return [hit(r.left + 8, r.top + 8), hit(r.right - 8, r.bottom - 8), hit((r.left + r.right) / 2, (r.top + r.bottom) / 2)].every(Boolean); });
    check('320x480: the coach mark over the map takes taps (no path button above it)', onTop);
    await q.click('.coachbtn'); await sleep(200);
    const without = await q.evaluate(() => window.__game.visual().lane);
    check('320x480: the coach mark lies over the map instead of squeezing it', gap.coach && gap.lane.top === without.top, JSON.stringify({ ...gap, without }));
    await q.context().close();
  }

  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
}

main().catch((e) => { console.log('FAIL crashed', e.message); process.exitCode = 1; }).finally(() => { server.kill(); done(); });
