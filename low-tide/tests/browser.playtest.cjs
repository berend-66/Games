// node tests/browser.playtest.cjs — real-browser playtest with Playwright (DESIGN check 7, parts of 5 and 6).
// Starts its own static server for this folder at http://127.0.0.1:<port>/low-tide/.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/plain' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (!u.startsWith('/low-tide/')) { res.writeHead(404); res.end(); return; }
  let f = path.join(ROOT, u.slice('/low-tide/'.length) || 'index.html');
  if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  fs.readFile(f, (err, data) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
});

let fails = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/low-tide/`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const consoleErrors = [], badRequests = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => badRequests.push('failed ' + r.url()));
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) badRequests.push('cross-origin ' + r.url()); });
  page.on('response', (r) => { if (r.status() >= 400) badRequests.push(r.status() + ' ' + r.url()); });

  await page.goto(base + 'index.html');
  await page.waitForFunction(() => window.__game && __game.screen() === 'title');
  check(true, 'title screen shown');
  await page.click('[data-go="random"]');
  // first run: the game offers the tutorial before the first match
  await page.waitForFunction(() => ['offer', 'match'].includes(__game.screen()));
  check(await page.evaluate(() => __game.screen()) === 'offer', 'first run: the tutorial is offered before the first match');
  await page.click('[data-o="skip"]');
  await page.waitForFunction(() => __game.screen() === 'match');
  check(true, 'title -> match via real click');

  // move one unit with real canvas taps
  const st = await page.evaluate(() => __game.state());
  const runner = st.units.find((u) => u.owner === 0 && u.type === 'runner');
  const moves = await page.evaluate((id) => __game.legal().filter((a) => a.t === 'move' && a.unit === id), runner.id);
  const dest = moves[0].to;
  // waits for the phone auto-zoom to settle first
  const tap = async (hex) => { await page.waitForFunction(() => !__game.view().animating); const xy = await page.evaluate((h) => __game.hexToPixel(h), hex); await page.touchscreen.tap(xy.x, xy.y); await page.waitForTimeout(150); };
  await tap(runner.pos);
  check((await page.evaluate(() => __game.state().selected)) === runner.id, 'tap selects the runner');
  await tap(dest);
  await tap(dest);
  await page.waitForFunction(() => !__game.state().aiThinking, null, { timeout: 5000 });
  await page.waitForTimeout(900);
  const moved = (await page.evaluate(() => __game.state())).units.find((u) => u.id === runner.id);
  check(moved.pos === dest, `runner moved by two canvas taps (${runner.pos} -> ${moved.pos}, wanted ${dest})`);
  check(await page.evaluate(() => __game.undo()), 'undo works');
  check((await page.evaluate(() => __game.state())).units.find((u) => u.id === runner.id).pos === runner.pos, 'undo restored position');

  // one real AI turn through the worker on Hard, measuring main-thread blocking
  await page.evaluate(() => { window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch (e) { window.__long = null; } });
  await page.evaluate(() => __game.newGame({ seed: 777, difficulty: 'hard' }));
  await page.waitForTimeout(300);
  await page.evaluate(() => __game.setSpeed(0));
  for (let k = 0; k < 3; k++) await page.evaluate(() => __game.endTurn());
  const ai = await page.evaluate(() => __game.lastAI());
  const longest = await page.evaluate(() => (window.__long && window.__long.length ? Math.max(...window.__long) : 0));
  check(ai && ai.wall <= 2800, `Hard AI reply in worker: ${ai && ai.wall} ms, depth ${ai && ai.depth}, ${ai && ai.nodes} evals`);
  console.log('     longest main-thread long task during play:', Math.round(longest), 'ms (includes rendering/animation work, not only AI)');

  // a full match via autoplay reaches the end screen
  await page.evaluate(() => __game.newGame({ seed: 4242, difficulty: 'easy' }));
  const fin = await page.evaluate(() => __game.autoplay({ policy: 'easy', nodeBudget: 3000 }));
  await page.waitForFunction(() => __game.screen() === 'end', null, { timeout: 5000 });
  check(fin.winner >= 0, `autoplay finished: winner ${fin.winner} by ${fin.winReason} in round ${fin.round}`);
  check(await page.isVisible('.end-big'), 'end screen visible');
  await page.screenshot({ path: '/tmp/shots/low-tide/playtest-end.png' });
  await page.click('[data-e="rematch"]');
  await page.waitForTimeout(300);
  const re = await page.evaluate(() => __game.state());
  check(re.screen === 'match' && re.round === 1 && re.seed === fin.seed, 'Rematch restarts the same map');

  // tutorial through its step hook
  await page.evaluate(() => { __game.setSpeed(1); __game.newGame({ mode: 'tutorial' }); });
  await page.waitForTimeout(300);
  let guard = 0, sawDrown = false;
  while (guard++ < 30) {
    const id = await page.evaluate(() => __game.tutorial.id());
    if (!id || id === 'done') break;
    if (id === 'drowned') sawDrown = !(await page.evaluate(() => __game.state())).units.some((u) => u.id === 4);
    await page.evaluate(() => __game.tutorial.step());
  }
  const tut = await page.evaluate(() => __game.state());
  check(sawDrown, 'tutorial: Violet Runner drowned at the round-4 tide');
  check(tut.units.some((u) => u.id === 1 && u.owner === 0), 'tutorial: Coral Warden on the tower survived');
  check(await page.evaluate(() => __game.screen()) === 'end' && await page.isVisible('text=Part 1 done'), 'tutorial part 1 reaches its end panel');
  // part 2 (High Water) from that panel, through its step hook
  await page.click('[data-t="part2"]'); await page.waitForTimeout(300);
  guard = 0;
  while (guard++ < 30) {
    const id = await page.evaluate(() => __game.tutorial.id());
    if (!id || id === 'done') break;
    await page.evaluate(() => __game.tutorial.step());
  }
  const tut2 = await page.evaluate(() => __game.state());
  check(tut2.scenario === 'highwater' && tut2.winner === 0 && tut2.winReason === 'capital', 'tutorial part 2 ends with Coral taking the capital');
  check(await page.evaluate(() => __game.screen()) === 'end' && await page.isVisible('text=You are ready'), 'tutorial part 2 reaches the "You are ready" panel');

  // menu and how-to
  await page.evaluate(() => __game.newGame({ seed: 5, difficulty: 'easy' }));
  await page.click('#tb-menu');
  check(await page.isVisible('text=Restart same map'), 'menu opens');
  await page.click('[data-m="howto"]');
  check(await page.isVisible('text=How to play'), 'how-to opens from the menu');
  await page.click('[data-back]');
  await page.click('[data-m="quit"]');
  check(await page.evaluate(() => __game.screen()) === 'title', 'quit to title');

  check(consoleErrors.length === 0, 'no console errors/warnings' + (consoleErrors.length ? ': ' + consoleErrors.slice(0, 5).join(' | ') : ''));
  check(badRequests.length === 0, 'no failed or cross-origin requests' + (badRequests.length ? ': ' + badRequests.slice(0, 5).join(' | ') : ''));
  const errs = await page.evaluate(() => __game.errors);
  check(errs.length === 0, '__game.errors empty' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await browser.close();
  server.close();
  console.log(fails ? `${fails} FAILED` : 'browser playtest passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
