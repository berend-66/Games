// node tests/ui.smoke.cjs [seed=2024] [difficulty=medium] — Playwright smoke test: one full match through the UI.
// Coral (the "human") is driven through window.__game.act(), choosing its moves with the Easy AI imported into
// the page; every Violet reply comes from the real game flow (End Turn button / __game.endTurn -> worker AI ->
// animated playback at speed 0). Checks after every turn: round/turn bookkeeping, no land unit on a flooded hex,
// whole-turn undo restores the exact state, __game.errors stays empty. Ends on the end screen, then Rematch.
// Starts its own static server for this folder at http://127.0.0.1:<port>/low-tide/. Screenshots: /tmp/shots/low-tide/.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SEED = +(process.argv[2] || 2024), DIFF = process.argv[3] || 'medium';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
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
  fs.mkdirSync('/tmp/shots/low-tide', { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/low-tide/`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const consoleErrors = [], badRequests = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => badRequests.push('failed ' + r.url()));
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) badRequests.push('cross-origin ' + r.url()); });

  await page.goto(base + 'index.html');
  await page.waitForFunction(() => window.__game && __game.screen() === 'title');
  await page.click('[data-go="random"]');
  // first run: the game offers the tutorial before the first match
  await page.waitForFunction(() => ['offer', 'match'].includes(__game.screen()));
  check(await page.evaluate(() => __game.screen()) === 'offer', 'first run: the tutorial is offered before the first match');
  await page.click('[data-o="skip"]');
  await page.waitForFunction(() => __game.screen() === 'match');
  check(true, 'title -> match by a real click');
  await page.evaluate(({ seed, diff }) => __game.newGame({ seed, difficulty: diff }), { seed: SEED, diff: DIFF });
  await page.evaluate(() => __game.setSpeed(0));
  await page.evaluate(async () => { window.__ai = await import('./src/ai/search.js'); });

  const t0 = Date.now();
  let turns = 0, undoOk = 0, undoBad = 0, invBad = 0, bookBad = 0, buttonEnds = 0, humanActs = 0, maxReply = 0;
  while (turns < 30) {
    const st = await page.evaluate(() => __game.state());
    if (st.winner >= 0 || st.screen === 'end') break;
    // Coral's turn: the Easy AI picks a plan; every action goes through __game.act (the controller's undo stack)
    const r = await page.evaluate(() => {
      const R = __game.rules, s0 = __game.state();
      const plan = __ai.chooseTurn(s0, 'easy', { nodes: 3000 });
      const before = JSON.stringify(R.hashState(s0));
      let n = 0;
      for (const a of plan.actions) { __game.act(a); n++; }
      // whole-turn undo restores the start of the turn exactly, then the plan is replayed
      let undone = 0; while (__game.undo()) undone++;
      const back = JSON.stringify(R.hashState(__game.state()));
      for (const a of plan.actions) __game.act(a);
      return { n, undone, undoOk: back === before };
    });
    humanActs += r.n;
    if (r.undoOk && r.undone === r.n) undoOk++; else undoBad++;
    // end the turn: every third turn by clicking the real End Turn button, otherwise through the hook
    const before = await page.evaluate(() => __game.state());
    const tw = Date.now();
    if (turns % 3 === 1 && await page.isEnabled('[data-act="end"]')) {
      await page.click('[data-act="end"]');
      // a drowning warning sheet may appear: confirm it
      await page.waitForTimeout(50);
      if (await page.isVisible('#sheet [data-s="go"]')) await page.click('#sheet [data-s="go"]');
      await page.waitForFunction(() => { const s = __game.state(); return s.winner >= 0 || (s.turn === 0 && !s.aiThinking); }, null, { timeout: 30000 });
      await page.waitForTimeout(30);
      buttonEnds++;
    } else await page.evaluate(() => __game.endTurn({ force: true }));
    maxReply = Math.max(maxReply, Date.now() - tw);
    const after = await page.evaluate(() => __game.state());
    if (after.winner < 0 && !(after.round === before.round + 1 && after.turn === 0)) { bookBad++; console.log('     bookkeeping', before.round, '->', after.round, after.turn); }
    const inv = await page.evaluate(() => {
      const R = __game.rules, s = __game.state(), lvl = R.level(s);
      return s.units.filter((u) => u.type !== 'skiff' && !u.aboard && !R.landOk(s, u.pos, lvl)).length;
    });
    if (inv) invBad++;
    turns++;
    if (turns === 6) await page.screenshot({ path: '/tmp/shots/low-tide/smoke-midgame.png' });
  }
  const fin = await page.evaluate(() => __game.state());
  check(fin.winner >= 0, `match finished: winner ${['Coral', 'Violet', '', 'draw'][fin.winner === 2 ? 3 : fin.winner]} by ${fin.winReason} in round ${fin.round} after ${turns} Coral turns (${humanActs} Coral actions, ${buttonEnds} ended by the real button), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check(bookBad === 0, `round/turn advanced correctly after every End Turn (${bookBad} bad)`);
  check(invBad === 0, `no land unit on a flooded hex after any turn (${invBad} bad)`);
  check(undoBad === 0, `whole-turn undo restored the exact turn-start state on ${undoOk} turns (${undoBad} bad)`);
  console.log(`     slowest End Turn -> next Coral turn: ${maxReply} ms (difficulty ${DIFF}, AI in the worker)`);
  await page.waitForFunction(() => __game.screen() === 'end', null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => __game.screen()) === 'end' && await page.isVisible('.end-big'), 'end screen shown');
  const word = (await page.textContent('.end-big')).trim(), reason = (await page.textContent('.end-reason')).trim();
  const want = fin.winner === 0 ? 'WIN' : fin.winner === 1 ? 'LOSS' : 'DRAW';
  check(word.toUpperCase().includes(want), `end screen says ${word} (${reason}); expected ${want}`);
  await page.screenshot({ path: '/tmp/shots/low-tide/smoke-end.png' });
  await page.click('[data-e="rematch"]');
  await page.waitForTimeout(300);
  const re = await page.evaluate(() => __game.state());
  check(re.screen === 'match' && re.round === 1 && re.seed === SEED && re.winner === -1, 'Rematch starts the same map at round 1');
  check(consoleErrors.length === 0, 'no console errors/warnings' + (consoleErrors.length ? ': ' + consoleErrors.slice(0, 5).join(' | ') : ''));
  check(badRequests.length === 0, 'no failed or cross-origin requests' + (badRequests.length ? ': ' + badRequests.slice(0, 5).join(' | ') : ''));
  const errs = await page.evaluate(() => __game.errors);
  check(errs.length === 0, '__game.errors empty' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await browser.close();
  server.close();
  console.log(fails ? `${fails} FAILED` : 'ui smoke test passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
