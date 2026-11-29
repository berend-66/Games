// Playwright smoke test: plays whole runs through the page, one decision at a time, via window.__game.
// After every decision it checks that the page shows what the rules state says (screen, HUD oil, an
// actionable sheet), then plays a winning and a losing seed to their end screens and restarts.
// Usage: node tests/smoke.test.js   (serves the repository root with python3 -m http.server)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { playInstrumented } from './harness.js';
import { check, done } from './lib.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PORT = 8000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}/foxfire/`;
const SHOTS = '/tmp/shots/foxfire/';
mkdirSync(SHOTS, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// find one seed the heuristic bot wins and one it loses (pure Node, same rules as the page)
let winSeed = null, loseSeed = null;
for (let i = 0; i < 200 && (!winSeed || !loseSeed); i++) {
  const r = playInstrumented('smoke' + i, 'heuristic', {});
  if (r.won && !winSeed) winSeed = 'smoke' + i;
  if (!r.won && !loseSeed) loseSeed = 'smoke' + i;
}

async function playThrough(page, seed, expectWon) {
  await page.evaluate((sd) => window.__game.newRun(sd, { mode: 'random', legacy: [] }), seed);
  let steps = 0, mismatches = [], phases = new Set();
  for (; steps < 400; steps++) {
    const v = await page.evaluate(() => {
      const S = window.__game.state();
      const oilEl = document.querySelector('.oilnum');
      const sheet = document.querySelector('#sheet');
      const actionable = [...document.querySelectorAll('#sheet button:not([disabled]), .nodebtn, #brightness button:not([disabled])')].filter((b) => b.offsetParent).length;
      return { phase: S.phase, oil: S.oil, screen: window.__game.screen(), hudOil: oilEl ? +oilEl.textContent : null, sheet: !!(sheet && sheet.offsetParent && sheet.textContent.trim()), actionable };
    });
    if (v.phase === 'won' || v.phase === 'lost') break;
    phases.add(v.phase);
    const want = v.phase === 'taleResult' ? 'tale' : v.phase;
    if (v.screen !== want) mismatches.push(`step ${steps}: screen ${v.screen} for phase ${v.phase}`);
    if (v.hudOil !== v.oil) mismatches.push(`step ${steps}: HUD shows ${v.hudOil}, state has ${v.oil}`);
    if (v.phase !== 'map' && !v.sheet) mismatches.push(`step ${steps}: no sheet in phase ${v.phase}`);
    if (!v.actionable) mismatches.push(`step ${steps}: nothing to press in phase ${v.phase}`);
    await page.evaluate(() => window.__game.step('heuristic'));
  }
  const end = await page.evaluate(() => window.__game.snapshot());
  await sleep(300);
  const endPanel = await page.locator('.panel.end').isVisible();
  const endText = endPanel ? await page.locator('.panel.end').innerText() : '';
  await page.screenshot({ path: SHOTS + `smoke-${expectWon ? 'win' : 'lose'}.png` });
  return { steps, mismatches, phases, end, endPanel, endText };
}

async function main() {
  await sleep(700);
  check('found a seed the heuristic bot wins and one it loses', !!winSeed && !!loseSeed, `${winSeed} / ${loseSeed}`);
  const browser = await chromium.launch();
  const errors = [];
  for (const [label, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
    const ctx = await browser.newContext({ viewport, hasTouch: label === 'phone' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
    page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => !!window.__game);
    await page.evaluate(() => { window.__game.storage.clear(); window.__game.setSpeed(0); });
    for (const [seed, won] of [[winSeed, true], [loseSeed, false]]) {
      const r = await playThrough(page, seed, won);
      check(`${label}: seed ${seed} played to the end through the page in ${r.steps} decisions`, won ? r.end.won : r.end.lost, JSON.stringify(r.end));
      check(`${label}: the page matched the rules state after every decision`, r.mismatches.length === 0, r.mismatches.slice(0, 4).join(' | '));
      check(`${label}: the run passed through map, standoff, tale and waystone`, ['map', 'standoff', 'tale', 'waystone'].every((p) => r.phases.has(p)), [...r.phases].join(','));
      check(`${label}: the ${won ? 'dawn' : 'dark'} screen shows with the score`, r.endPanel && /score/i.test(r.endText) && (won ? /morning|dawn/i.test(r.endText) : /did not see morning/i.test(r.endText)), r.endText.slice(0, 120));
    }
    await page.click('.panel.end .choice.primary');
    const s = await page.evaluate(() => ({ phase: window.__game.state().phase, seed: window.__game.state().seed }));
    check(`${label}: "Walk again" starts a fresh run`, s.phase === 'gate' && s.seed !== loseSeed, JSON.stringify(s));
    await ctx.close();
  }
  check('no console or page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
}
main().catch((e) => { console.log('FAIL smoke test crashed:', e.message); process.exitCode = 1; }).finally(() => { server.kill(); done(); });
