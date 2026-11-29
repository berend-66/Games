// node tests/browser.fullplay.cjs [phone|desktop|landscape] [seed=1234567] [difficulty=medium]
// One whole match through real input only: every Coral action (chosen by the Medium search, so the match is
// played sensibly) is carried out with taps or clicks on the canvas and the buttons, exactly as a player would:
// select, ghost, Move here / Board Skiff, the combat card, Seize/Harvest/Tower, the build chips, End Turn and its
// warning sheet. Violet is the real worker AI with its animations. Checks that each input produced exactly the
// intended state, and saves screenshots along the way to /tmp/shots/low-tide/full-<view>-*.png.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (!u.startsWith('/low-tide/')) { res.writeHead(404); res.end(); return; }
  let f = path.join(ROOT, u.slice('/low-tide/'.length) || 'index.html');
  if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  fs.readFile(f, (err, data) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
});
const VIEW = process.argv[2] || 'phone';
const SEED = +(process.argv[3] || 1234567);
const DIFF = process.argv[4] || 'medium';
const VIEWS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  landscape: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  desktop: { viewport: { width: 1280, height: 800 } },
};
const SHOTS = '/tmp/shots/low-tide';
let fails = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/low-tide/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext(VIEWS[VIEW]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const touch = !!VIEWS[VIEW].hasTouch;
  const shot = (name) => page.screenshot({ path: `${SHOTS}/full-${VIEW}-${name}.png` });
  const st = () => page.evaluate(() => __game.state());
  const idle = () => page.waitForFunction(() => !__game.busy() && !__game.view().animating, null, { timeout: 120000 });
  const press = async (hex) => {
    await page.waitForFunction(() => !__game.view().animating);
    const p = await page.evaluate((h) => __game.hexToPixel(h), hex);
    if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(90);
  };
  const visible = (sel) => page.isVisible(sel);
  const click = async (sel) => { await page.click(sel); await page.waitForTimeout(60); };

  await page.goto(base + 'index.html');
  await page.waitForFunction(() => window.__game && __game.screen() === 'title');
  await page.waitForTimeout(400);
  await shot('00-title');
  await page.goto(base + `index.html?seed=${SEED}&diff=${DIFF}`);
  await page.waitForFunction(() => __game.screen() === 'match');
  await page.evaluate(async () => { window.__ai = await import('./src/ai/search.js'); __game.strict = true; });
  await page.waitForTimeout(300);
  await shot('01-start');

  const select = async (u) => {
    const sel = async () => (await st()).selected;
    if (await sel() === u.id) return true;
    const s = await st();
    if (u.aboard) {
      const boat = s.units.find((x) => x.id === u.aboard);
      await press(boat.pos);
      if (await sel() !== u.id) await press(boat.pos); // a Skiff that can still move is picked first
      if (await sel() !== u.id && await visible(`#ctx [data-act="disembark"][data-arg="${u.id}"]`)) await click(`#ctx [data-act="disembark"][data-arg="${u.id}"]`);
    } else await press(u.pos);
    return (await sel()) === u.id;
  };

  // carry out one action by real input; returns true when the state is exactly the expected one
  const perform = async (a) => {
    const before = await st();
    const want = await page.evaluate((x) => { const R = __game.rules, s = __game.state(); delete s.screen; delete s.selected; delete s.aiThinking; return R.hashState(R.applyAction(s, x).state); }, a);
    const u = a.unit ? before.units.find((x) => x.id === a.unit) : null;
    let how = '';
    if (a.t === 'move') {
      if (!(await select(u))) how = 'select failed';
      else {
        await press(a.to);
        if (touch || (await st()).units.find((x) => x.id === a.unit).pos !== a.to) {
          const label = (await page.textContent('#ctx [data-act="movehere"]').catch(() => '')) || '';
          if (label) { await click('#ctx [data-act="movehere"]'); how = label.trim(); } else { await press(a.to); how = 'tap twice'; }
        } else how = 'click';
      }
    } else if (a.t === 'attack') {
      if (!(await select(u))) how = 'select failed';
      else {
        const t = before.units.find((x) => x.id === a.target);
        await press(t.pos);
        if (await visible('#sheet [data-s="ok"]')) { attackCards.push((await page.textContent('#sheet .combat')).replace(/\s+/g, ' ').trim()); await click('#sheet [data-s="ok"]'); how = 'combat card'; } else how = 'no combat card';
      }
    } else if (['seize', 'harvest', 'tower'].includes(a.t)) {
      if (!(await select(u))) how = 'select failed';
      else if (await visible(`#ctx [data-act="uact"][data-arg="${a.t}"]`)) { await click(`#ctx [data-act="uact"][data-arg="${a.t}"]`); how = a.t + ' button'; } else how = 'no ' + a.t + ' button';
    } else if (a.t === 'recruit' || a.t === 'build') {
      if ((await st()).selected) { await click('#ctx [data-act="deselect"]'); }
      if (!(await visible(`#ctx [data-act="chip"][data-arg="${a.kind}"]`))) await click('#ctx [data-act="build"]');
      await click(`#ctx [data-act="chip"][data-arg="${a.kind}"]`);
      await press(a.at); how = 'chip ' + a.kind;
    }
    await idle();
    const after = await page.evaluate(() => { const R = __game.rules, s = __game.state(); delete s.screen; delete s.selected; delete s.aiThinking; return R.hashState(s); });
    const ok = after === want;
    if (!ok) {
      uiMiss.push(`${JSON.stringify(a)} via ${how}`);
      await shot(`miss-${uiMiss.length}`);
      // get back on track through the scripted input path (if the action is still legal)
      if ((await st()).selected) await page.keyboard.press('Escape');
      if (await page.evaluate((x) => __game.rules.isLegal(__game.state(), x), a)) { await page.evaluate((x) => __game.input(x), a); await idle(); }
    }
    hows[how.split(' ')[0]] = (hows[how.split(' ')[0]] || 0) + 1;
    return ok;
  };

  const uiMiss = [], attackCards = [], hows = {};
  let actions = 0, turns = 0, warnSheets = 0, maxWait = 0;
  const shotsAt = new Set([3, 7, 12, 16, 20, 23]);
  const t0 = Date.now();
  while (turns < 30) {
    await idle();
    let s = await st();
    if (s.winner >= 0) break;
    if (s.turn !== 0) continue;
    // Coral's plan for this turn (the Medium search), then each action by hand
    const plan = await page.evaluate(() => __ai.chooseTurn(__game.state(), 'medium', { nodes: 8000 }).actions);
    for (const a of plan) {
      const legal = await page.evaluate((x) => __game.rules.isLegal(__game.state(), x), a);
      if (!legal) break;
      await perform(a); actions++;
    }
    if (shotsAt.has(s.round)) await shot(`r${String(s.round).padStart(2, '0')}`);
    // End Turn with the real button (and its warning sheet when it appears)
    if ((await st()).selected) await page.keyboard.press('Escape');
    await click('#ctx [data-act="end"]');
    if (await visible('#sheet [data-s="go"]')) { warnSheets++; await shot(`warn-${warnSheets}`); await click('#sheet [data-s="go"]'); }
    const tw = Date.now();
    await page.waitForFunction((r) => { const s = __game.state(); return s.winner >= 0 || (s.round > r && s.turn === 0 && !__game.busy()); }, s.round, { timeout: 120000 });
    maxWait = Math.max(maxWait, Date.now() - tw);
    turns++;
    s = await st();
    if (s.winner < 0 && s.round === 2) await shot('02-after-violet');
  }
  await page.waitForFunction(() => __game.screen() === 'end', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  const end = await st();
  await shot('99-end');
  console.log(`     ${VIEW}: seed ${SEED}, Coral (Medium plans, real input) vs Violet ${DIFF}: ${turns} turns, ${actions} actions, ${Math.round((Date.now() - t0) / 1000)} s, inputs ${JSON.stringify(hows)}`);
  if (attackCards.length) console.log(`     first combat card: "${attackCards[0]}"`);
  check(uiMiss.length === 0, `every action by real input produced the intended state (${uiMiss.length} misses${uiMiss.length ? ': ' + uiMiss.slice(0, 3).join('; ') : ''})`);
  check(end.winner >= 0 && (end.round === 24 || end.winReason === 'capital'), `match finished: winner ${['Coral', 'Violet', '', 'draw'][end.winner] ?? end.winner} by ${end.winReason} in round ${end.round}`);
  check(await visible('.end-big'), `end screen shown: "${(await page.textContent('.end-big').catch(() => '')).trim()} — ${(await page.textContent('.end-reason').catch(() => '')).trim()}"`);
  console.log(`     End Turn warning sheets: ${warnSheets}; slowest End Turn -> next Coral turn: ${maxWait} ms`);
  const gameErrors = await page.evaluate(() => __game.errors.slice());
  check(errors.length === 0 && gameErrors.length === 0, `no page or game errors ${JSON.stringify([...errors, ...gameErrors].slice(0, 3))}`);
  await browser.close(); server.close();
  console.log(fails ? `${fails} FAILED` : `full playthrough (${VIEW}) passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
