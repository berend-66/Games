// Playwright regressions for the review pass (UI findings). Usage: node tests/review.browser.test.js
// Serves the repository root with python3 -m http.server and opens /foxfire/. Screenshots: /tmp/shots/foxfire/review/
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { C } from '../src/rules/constants.js';
import { check, done } from './lib.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PORT = 8000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}/foxfire/`;
const SHOTS = '/tmp/shots/foxfire/review/';
mkdirSync(SHOTS, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await sleep(700);
  const browser = await chromium.launch();
  const errors = [];
  const page = async (opts) => {
    const c = await browser.newContext(opts);
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${opts.viewport.width}x${opts.viewport.height}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(BASE); await p.waitForFunction(() => !!window.__game);
    await p.evaluate(() => window.__game.storage.clear());
    return p;
  };
  const toPhase = (p, ph, pol = 'heuristic') => p.evaluate(([ph, pol]) => { for (let i = 0; i < 900; i++) { const s = window.__game.state(); if (!s || s.phase === ph || s.phase === 'won' || s.phase === 'lost') return s && s.phase; window.__game.step(pol); } return 'none'; }, [ph, pol]);

  // ---- desktop mouse: stale hover after a new run (the render used to throw)
  const d = await page({ viewport: { width: 1280, height: 800 } });
  await d.evaluate(() => { window.__game.setSpeed(0); window.__game.newRun('aaa'); });
  await d.click('.scard .choice >> nth=0');
  const first = d.locator('.nodebtn').first();
  await first.hover(); await first.click();
  await d.evaluate(() => { window.__game.toTitle(); window.__game.newRun('ddd'); });
  await d.click('#sheet .choice >> text=Walk alone');
  check('hover: no stale hover after walking or a new run', (await d.evaluate(() => window.__game.hover())) === null);
  check('hover: the preview shows the hint, not a stale node', /Pick a light/.test(await d.locator('#preview').innerText()));

  // ---- leaving a run, and the title confirmation
  await d.evaluate(() => { window.__game.toTitle(); window.__game.newRun('leave1'); window.__game.step('heuristic'); window.__game.step('heuristic'); });
  await d.click('#hud .tool >> nth=0');
  check('menu: "Save and return to title" is offered in a run', await d.locator('text=Save and return to title').isVisible());
  await d.click('text=Save and return to title');
  check('menu: back on the title with Resume offered', (await d.evaluate(() => window.__game.screen())) === 'title' && await d.locator('text=Resume').isVisible());
  await d.click("text=Tonight's Path");
  check('title: a new night asks before replacing the saved one', await d.locator('.panel.confirm').isVisible() && (await d.evaluate(() => window.__game.storage.dump().save.seed)) === 'leave1');
  await d.click('text=Keep the saved night');
  await d.click('text=Resume');
  check('resume continues the saved run', (await d.evaluate(() => window.__game.state().seed)) === 'leave1');
  await d.click('#hud .tool >> nth=0');
  await d.click('text=Abandon run');
  await d.click('text=Abandon the run');
  const ab = await d.evaluate(() => ({ s: window.__game.snapshot(), dump: window.__game.storage.dump() }));
  check('abandon ends the run, records it in Best Runs and makes no ghost', ab.s.lost && ab.dump.best.some((b) => b.fate === 'abandoned') && (ab.dump.legacy || []).length === 0 && !ab.dump.save, JSON.stringify(ab.dump.best));
  // overlays close on backdrop and with an X
  await d.evaluate(() => { window.__game.toTitle(); window.__game.showOverlay('help'); });
  check('help: a close button sits in the header', await d.locator('.panel.help .closex').isVisible());
  await d.mouse.click(5, 5);
  check('help: a tap on the backdrop closes it', (await d.evaluate(() => window.__game.screen())) === 'title');
  // Best Runs speaks words, not keys
  await d.evaluate(() => window.__game.showOverlay('best'));
  const bestTxt = await d.locator('.panel.best').innerText();
  check('Best Runs: fates in words (no internal keys)', /turned back/.test(bestTxt) && !/abandoned|dimStandoff|brightStandoff/.test(bestTxt), bestTxt.slice(0, 200));
  await d.keyboard.press('Escape');

  // ---- a damaged or old save is set aside, not resumed into an error loop
  await d.evaluate(() => { localStorage.setItem('foxfire.v1.save', JSON.stringify({ schema: 1, data: { phase: 'map', name: 'X', region: 0, oil: 5 } })); window.__game.toTitle(); });
  check('a broken save is not offered for Resume', !(await d.locator('text=Resume').count()));
  check('...and is cleared', (await d.evaluate(() => window.__game.storage.dump().save)) === null);

  // ---- keyboard: number keys pick sheet choices; focus lands on the sheet
  await d.evaluate(() => { window.__game.newRun('keys1'); });
  await d.keyboard.press('1');
  check('keyboard: "1" at the Dusk Gate binds the first spirit', (await d.evaluate(() => window.__game.state().pacts.length)) === 1);
  await toPhase(d, 'tale');
  if ((await d.evaluate(() => window.__game.state().phase)) === 'tale') {
    await d.evaluate(() => window.__game.act({ type: 'tale', choice: window.__game.legal()[0].choice }));
    const focused = await d.evaluate(() => document.activeElement && document.activeElement.tagName);
    check('keyboard: after an action focus is on a sheet button, not BODY', focused === 'BUTTON', focused);
    await d.keyboard.press('Enter');
    check('keyboard: Enter continues', (await d.evaluate(() => window.__game.state().phase)) !== 'taleResult');
  }

  // ---- UI text matches the rules (Wolf line, Long Dark notes, gauge low flag)
  await d.evaluate(() => { window.__game.newRun('wolfui'); window.__game.act({ type: 'pact', spirit: null }); });
  const hunt = await d.evaluate(() => { const g = window.__game; return g.state(); });
  check('setup: a run on the map', hunt.phase === 'map');

  // ---- dates are local, legacy ids unique
  const tz = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: 'Pacific/Pago_Pago' });
  const t = await tz.newPage(); t.on('pageerror', (e) => errors.push('tz: ' + e.message));
  await t.goto(BASE); await t.waitForFunction(() => !!window.__game);
  await t.evaluate(() => window.__game.storage.clear());
  const r = await t.evaluate(() => {
    window.__game.setSpeed(0);
    for (let k = 0; k < 2; k++) { window.__game.newRun('same-seed', { mode: 'random' }); window.__game.act({ type: 'pact', spirit: null }); window.__game.state(); }
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    return { local: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` };
  });
  for (let k = 0; k < 2; k++) {
    await t.evaluate(() => { window.__game.newRun('loss-twice', { mode: 'random', legacy: [] }); window.__game.autoplay('novice', 3000); });
  }
  const dump = await t.evaluate(() => window.__game.storage.dump());
  check('dates: Best Runs uses the local date (Pago Pago, UTC-11)', dump.best.every((b) => b.date === r.local), JSON.stringify(dump.best.map((b) => b.date)) + ' vs ' + r.local);
  const ids = (dump.legacy || []).map((x) => x.id);
  check('legacy: two losses on the same seed get different ids', ids.length < 2 || new Set(ids).size === ids.length, JSON.stringify(ids));

  // ---- phone: chips wrap, standoff buttons and gate fit, journal is solid with a close button
  const ph = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ph.evaluate(() => { window.__game.setSpeed(0); window.__game.newRun('chips', { mode: 'random' }); });
  const chipFit = await ph.evaluate(() => {
    const g = window.__game; g.act({ type: 'pact', spirit: g.state().encounter.offers[0] });
    return [...document.querySelectorAll('#hud .chip')].every((c) => { const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
  });
  check('phone: every HUD chip lies inside the screen', chipFit);
  await toPhase(ph, 'standoff');
  const sm = await page({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  await sm.evaluate(() => { window.__game.setSpeed(0); window.__game.newRun('sm-gate', { mode: 'random', firstRun: false }); });
  await sleep(700); // the sheet slides in
  const gateFit = await sm.evaluate(() => [...document.querySelectorAll('#sheet .choice.bind'), [...document.querySelectorAll('#sheet .choice')].find((b) => /Walk alone/.test(b.textContent))].map((b) => Math.round(b.getBoundingClientRect().bottom)));
  check('360x640: every Bind button and "Walk alone" at the Dusk Gate are on screen without scrolling', gateFit.length === 4 && gateFit.every((y) => y <= 640), JSON.stringify(gateFit));
  const regionTxt = await sm.locator('#hud .region').innerText();
  check('360 px: the region name is not cut off', (await sm.evaluate(() => { const r = document.querySelector('#hud .region'); return r.scrollWidth <= r.clientWidth + 1; })), regionTxt);
  await sm.screenshot({ path: SHOTS + 'sm-gate.png' });
  await sm.evaluate(() => window.__game.act({ type: 'pact', spirit: null }));
  const so = await toPhase(sm, 'standoff');
  if (so === 'standoff') {
    await sleep(200);
    const acts = await sm.evaluate(() => [...document.querySelectorAll('#sheet .act')].map((b) => Math.round(b.getBoundingClientRect().bottom)));
    check('360x640: every standoff action is on screen without scrolling', acts.length && acts.every((y) => y <= 640), JSON.stringify(acts));
    await sm.screenshot({ path: SHOTS + 'sm-standoff.png' });
  }
  await sm.evaluate(() => { for (let i = 0; i < 50 && window.__game.state().phase !== 'map'; i++) window.__game.step('heuristic'); });
  await sm.click('.chip.jbtn');
  const jr = await sm.evaluate(() => { const j = document.getElementById('journal'); const cs = getComputedStyle(j); const x = j.querySelector('.closex').getBoundingClientRect(); return { bg: cs.backgroundColor, closeTop: x.top, backdrop: getComputedStyle(document.getElementById('jback')).display }; });
  check('phone journal: solid background, close button at the top, dim backdrop', jr.bg === 'rgb(14, 20, 36)' && jr.closeTop < 80 && jr.backdrop === 'block', JSON.stringify(jr));
  await sm.screenshot({ path: SHOTS + 'sm-journal.png' });
  await sm.click('#jback', { position: { x: 5, y: 600 } }).catch(() => {});
  await sm.locator('.jhead .closex').click().catch(() => {});

  // ---- landscape phone: a rotate card
  const ls = await page({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  check('landscape phone: a "turn the phone upright" card shows', await ls.locator('#rotate').isVisible());

  // ---- the Threshold sheet with its forecast, and the Long Dark staging
  const th = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  let reached = null;
  for (let k = 0; k < 8 && !reached; k++) {
    await th.evaluate((sd) => { window.__game.setSpeed(0); window.__game.newRun(sd, { mode: 'random' }); }, 'thr' + k);
    const phz = await toPhase(th, 'threshold');
    if (phz === 'threshold') reached = 'thr' + k;
  }
  check('a run reaches the Threshold choice', !!reached);
  if (reached) {
    const txt = await th.locator('#sheet').innerText();
    check('Threshold sheet: a free choice of light with what each needs', (txt.match(/Face it at/g) || []).length === 3 && /Dread \d+/.test(txt));
    await th.screenshot({ path: SHOTS + 'ph-threshold.png' });
    const fc = await th.evaluate(() => window.__game.forecast());
    check('HUD: the forecast chip shows the same number as the forecast', (await th.locator('.chip.fc').innerText()).includes(String(fc.best)));
    await th.evaluate(() => { const g = window.__game; const a = g.legal().find((x) => x.choice === 'face'); g.act({ type: 'threshold', choice: 'face', brightness: a.brightness }); });
    await th.evaluate(() => window.__game.setSpeed(1));
    await sleep(1200);
    const v = await th.evaluate(() => window.__game.visual());
    check('Long Dark: the sky is held at false dawn during the fight', v.t <= 0.86, v.t.toFixed(2));
    await th.screenshot({ path: SHOTS + 'ph-longdark.png' });
    const notes = await th.evaluate(() => { const g = window.__game; return g.state().met.shades.includes('longdark'); });
    if (notes) {
      await th.click('.chip.jbtn'); await th.click('text=Field Notes');
      const nt = await th.locator('#journal').innerText();
      check('Field Notes quote the Long Dark from the constants', nt.includes(`Dread ${C.longDark.dread} - ${C.longDark.perPact}/pact`) && nt.includes(`Grasp ${C.longDark.grasp}`), nt.slice(0, 300));
    }
  }
  // ---- HUD text from the rules: the Wolf chip and the gauge's low flag (rendered from crafted states)
  const hud = await d.evaluate(async () => {
    const { renderHud } = await import('./src/ui/hud.js');
    const { newRun, applyAction } = await import('./src/rules/engine.js');
    const { recap } = await import('./src/rules/core.js');
    const out = {};
    const S = applyAction(newRun('hudtext'), { type: 'pact', spirit: null }).state;
    S.pacts = ['wolf']; recap(S);
    const box = document.createElement('div');
    const ui = { info() {}, openJournal() {}, openHelp() {}, toggleMute() {} };
    S.oil = Math.floor(S.cap / 2); renderHud(box, S, ui); out.atHalf = box.querySelector('.chip:not(.jbtn)').textContent;
    S.oil = Math.floor(S.cap / 2) + 1; renderHud(box, S, ui); out.above = box.querySelector('.chip:not(.jbtn)').textContent;
    S.pacts = []; S.ghostPact = { id: 'darkWise', fromName: 'X' }; recap(S); S.oil = 10; renderHud(box, S, ui); out.lowDarkWise = box.querySelector('.gauge').className;
    return out;
  });
  check('HUD: the Wolf chip says "hunting" at half capacity and "sated" above it', /hunting/.test(hud.atHalf) && /sated/.test(hud.above), JSON.stringify(hud));
  check('HUD: with Dark-Wise the gauge is flagged low while Dim is free', /\blow\b/.test(hud.lowDarkWise), hud.lowDarkWise);
  // ---- the end panel lists a ghost pact with the others
  const { newRun: nr, legalActions: la, applyAction: aa } = await import('../src/rules/engine.js');
  const { POLICIES } = await import('../src/rules/bots.js');
  const legacy = [{ id: 'g1|x', name: 'Maren Half-Wick', region: 0, fate: 'tale', date: '2026-01-01' }];
  let gs = null;
  for (let i = 0; i < 200 && !gs; i++) {
    let S = nr('gh' + i, { legacy });
    for (let k = 0; k < 400 && S.phase !== 'ghost' && S.phase !== 'won' && S.phase !== 'lost'; k++) { const a = { ...POLICIES.casual(S, la(S), {}) }; delete a.preview; S = aa(S, a).state; }
    if (S.phase === 'ghost') gs = 'gh' + i;
  }
  if (gs) {
    await d.evaluate(([sd, lg]) => { window.__game.setSpeed(0); window.__game.newRun(sd, { legacy: lg }); for (let i = 0; i < 400 && window.__game.state().phase !== 'ghost'; i++) window.__game.step('casual'); window.__game.act({ type: 'ghost', choice: 'accept' }); window.__game.abandon(); }, [gs, legacy]);
    const endTxt = await d.locator('.panel.end').innerText();
    check('end panel: the ghost pact is listed with the pacts', /\(ghost\)/.test(endTxt), endTxt.slice(-160));
  }
  check('no page errors in the review run', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
}
main().catch((e) => { console.log('FAIL review browser test crashed:', e.message); process.exitCode = 1; }).finally(() => { server.kill(); done(); });
