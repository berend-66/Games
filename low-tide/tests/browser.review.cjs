// node tests/browser.review.cjs — Playwright regression tests for the review findings (real clicks and taps).
// Restart / quit while Violet thinks or moves, tutorial dismissals, the phone context bar, autosave and resume,
// input during own animations, skip taps vs double-tap zoom, daily bookkeeping, and a chaos run that interleaves
// menu, undo, Space, resizes and skips with a real Medium match. Starts its own static server.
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
const ONLY = process.argv[2] || '';
let fails = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const SHOTS = '/tmp/shots/low-tide';

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/low-tide/`;
  const browser = await chromium.launch();
  const pageErrors = [];
  const newPage = async (phone = true) => {
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
    // these regressions predate the first-match tips; browser.fixes.cjs tests the tips themselves
    await ctx.addInitScript(() => { try { localStorage.setItem('lowtide.coachDone', 'true'); } catch { /* ignore */ } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
    return page;
  };
  const st = (page) => page.evaluate(() => __game.state());
  const endEnabled = (page) => page.evaluate(() => { const b = document.querySelector('#ctx [data-act="end"]'); return !!b && !b.disabled; });
  // waits for the phone auto-zoom to settle, so the tap lands where the hex is drawn
  const tapHex = async (page, hex) => { await page.waitForFunction(() => !__game.view().animating); const xy = await page.evaluate((h) => __game.hexToPixel(h), hex); await page.touchscreen.tap(xy.x, xy.y); };
  const run = (name) => !ONLY || ONLY.split(',').includes(name);

  // ---- 1. restart / quit while Violet is thinking or moving
  if (run('restart')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=777&diff=hard');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => localStorage.clear());
    // (A) restart during thinking
    await page.click('#ctx [data-act="end"]');
    await page.waitForFunction(() => __game.state().aiThinking, null, { timeout: 5000 });
    await page.click('#tb-menu'); await page.click('[data-m="restart"]');
    await page.waitForTimeout(5000);
    let s = await st(page);
    const errs = await page.evaluate(() => __game.errors.slice());
    check(s.round === 1 && s.turn === 0 && s.shells[0] === 10 && (await endEnabled(page)) && errs.length === 0, `restart while Hard thinks: round ${s.round} turn ${s.turn} shells ${s.shells} end enabled ${await endEnabled(page)} errors ${JSON.stringify(errs)}`);
    // (B) restart during playback on Easy
    await page.evaluate(() => __game.newGame({ seed: 454966082, difficulty: 'easy' }));
    await page.click('#ctx [data-act="end"]');
    await page.waitForFunction(() => !__game.state().aiThinking && __game.state().turn === 1, null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(150);
    await page.click('#tb-menu'); await page.click('[data-m="restart"]');
    await page.waitForTimeout(5000);
    s = await st(page);
    const ctx = await page.evaluate(() => document.getElementById('ctx').innerText.replace(/\s+/g, ' '));
    check(s.round === 1 && s.turn === 0 && (await endEnabled(page)) && !/Violet is/.test(ctx), `restart during playback: round ${s.round} turn ${s.turn}, ctx "${ctx}"`);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => __game.state().turn === 0 && __game.state().round === 2 && !__game.busy(), null, { timeout: 15000 }).catch(() => {});
    s = await st(page);
    check(s.round === 2 && s.turn === 0, `Space ends the turn of the restarted match (now round ${s.round})`);
    // (C) quit to title while thinking: no exception
    await page.evaluate(() => __game.newGame({ seed: 777, difficulty: 'hard' }));
    const before = pageErrors.length;
    await page.click('#ctx [data-act="end"]');
    await page.waitForFunction(() => __game.state().aiThinking, null, { timeout: 5000 });
    await page.click('#tb-menu'); await page.click('[data-m="quit"]');
    await page.waitForTimeout(4000);
    check(pageErrors.length === before && (await page.evaluate(() => __game.screen())) === 'title', 'quit to title while thinking: no exception, title shown' + (pageErrors.length > before ? ': ' + pageErrors.slice(before).join(' | ') : ''));
    // (D) new random map during playback
    await page.evaluate(() => __game.newGame({ seed: 31337, difficulty: 'easy' }));
    await page.click('#ctx [data-act="end"]');
    await page.waitForTimeout(900);
    await page.click('#tb-menu'); await page.click('[data-m="random"]');
    await page.waitForTimeout(4500);
    s = await st(page);
    check(s.round === 1 && s.turn === 0 && (await endEnabled(page)) && (await page.evaluate(() => __game.errors.length)) === 0, 'new random map during playback leaves a clean round 1');
    await page.context().close();
  }

  // ---- 2. tutorial: closing the drown warning some other way does not soft-lock; deselect taps are ignored
  if (run('tutorial')) {
    for (const how of ['escape', 'offboard']) {
      const page = await newPage(how === 'offboard');
      await page.goto(base + 'index.html');
      await page.waitForFunction(() => window.__game && __game.screen() === 'title');
      await page.evaluate(() => { __game.newGame({ mode: 'tutorial' }); });
      await page.waitForTimeout(200);
      // beat 2 check: tapping a hex out of reach keeps the Runner selected
      await page.evaluate(() => __game.tutorial.step());
      const sel0 = (await st(page)).selected;
      if (how === 'offboard') { const T = await page.evaluate(() => __game.rules.makeGrid(4).index(-1, 0)); await tapHex(page, T); }
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      check((await st(page)).selected === sel0 && sel0 === 2, `tutorial move beat: ${how === 'offboard' ? 'a tap out of reach' : 'Esc'} keeps the Runner selected`);
      for (let g = 0; g < 40; g++) { const id = await page.evaluate(() => __game.tutorial.id()); if (id === 'back') break; await page.evaluate(() => __game.tutorial.step()); }
      check((await page.evaluate(() => __game.tutorial.id())) === 'back' && await page.isVisible('#sheet [data-s="back"]'), 'tutorial reaches the warning sheet');
      if (how === 'escape') await page.keyboard.press('Escape');
      else { await page.touchscreen.tap(20, 300); } // open sea outside the board
      await page.waitForTimeout(300);
      const id = await page.evaluate(() => __game.tutorial.id());
      check(id === 'undo', `tutorial: closing the sheet by ${how} counts as Go back (step now ${id})`);
      await page.click('#ctx [data-act="undo"]');
      await page.waitForTimeout(400);
      check((await page.evaluate(() => __game.tutorial.id())) === 'end4', 'tutorial continues after Undo');
      if (how === 'offboard') await page.screenshot({ path: `${SHOTS}/review-tut-end4.png` });
      await page.context().close();
    }
    // reopen path: sheet hidden while the beat still expects Go back -> End Turn shows it again
    const page = await newPage();
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => window.__game && __game.screen() === 'title');
    await page.evaluate(() => __game.newGame({ mode: 'tutorial' }));
    for (let g = 0; g < 40; g++) { const id = await page.evaluate(() => __game.tutorial.id()); if (id === 'back') break; await page.evaluate(() => __game.tutorial.step()); }
    await page.evaluate(() => { document.getElementById('sheet').classList.add('hidden'); });
    await page.click('#ctx [data-act="end"]');
    await page.waitForTimeout(200);
    check(await page.isVisible('#sheet [data-s="back"]'), 'tutorial: End Turn reopens the warning sheet');
    await page.screenshot({ path: `${SHOTS}/review-tut-warning.png` });
    await page.context().close();
  }

  // ---- 3. phone context bar: End Turn and Undo stay after a move
  if (run('phonebar')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=454966082&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    const s = await st(page);
    const r = s.units.find((u) => u.owner === 0 && u.type === 'runner');
    const mv = (await page.evaluate((id) => __game.legal().filter((a) => a.t === 'move' && a.unit === id), r.id)).pop();
    await tapHex(page, r.pos); await page.waitForTimeout(150);
    check(await page.isVisible('#ctx [data-act="end"]') && await page.isVisible('#ctx [data-act="undo"]'), 'unit selected: End Turn and Undo visible on phone');
    await tapHex(page, mv.to); await page.waitForTimeout(150);
    check(await page.isVisible('#ctx [data-act="movehere"]'), 'ghost placed: a "Move here" button is offered');
    await page.click('#ctx [data-act="movehere"]'); await page.waitForTimeout(900);
    check((await st(page)).units.find((u) => u.id === r.id).pos === mv.to, 'Move here commits the move');
    check(await page.isVisible('#ctx [data-act="end"]') && await page.isEnabled('#ctx [data-act="undo"]'), 'after the move: End Turn and Undo still on screen');
    await page.screenshot({ path: `${SHOTS}/review-phone-after-move.png` });
    // input during the own move animation is applied, not dropped
    await page.click('#ctx [data-act="undo"]'); await page.waitForTimeout(300);
    const far = (await page.evaluate((id) => __game.legal().filter((a) => a.t === 'move' && a.unit === id), r.id)).map((a) => a.to);
    const s2 = await st(page);
    const towerSpot = await page.evaluate(({ id, far }) => { const R = __game.rules; const s = __game.state(); for (const h of far) { const t = R.applyAction(s, { t: 'move', unit: id, to: h }).state; if (R.isLegal(t, { t: 'tower', unit: id })) { const p = R.pathTo(s, id, h); if (p.length >= 3) return h; } } return -1; }, { id: r.id, far });
    if (towerSpot >= 0) {
      await tapHex(page, r.pos); await page.waitForTimeout(120);
      await tapHex(page, towerSpot); await page.waitForTimeout(80);
      const towerCls = await page.evaluate(() => { const b = document.querySelector('#ctx [data-arg="tower"]'); return b ? b.className : 'none'; });
      check(/\bsec\b/.test(towerCls) && !/coral/.test(towerCls), `"Move + Tower" is a secondary button (${towerCls})`);
      await tapHex(page, towerSpot);
      await page.waitForTimeout(60);
      await page.evaluate(() => document.querySelector('#ctx [data-act="uact"][data-arg="tower"]')?.click());
      await page.waitForTimeout(1200);
      const s3 = await st(page);
      check(Object.values(s3.buildings).some((b) => b.type === 'tower' && b.owner === 0) && s3.shells[0] === s2.shells[0] - 5 + 0, `Raise Tower tapped during the move animation is applied (shells ${s2.shells[0]} -> ${s3.shells[0]})`);
    } else check(true, 'no tower test spot on this map (skipped)');
    await page.context().close();
  }

  // ---- 4. autosave, resume, difficulty and daily bookkeeping
  if (run('save')) {
    const page = await newPage();
    await page.goto(base + 'index.html');
    await page.evaluate(() => localStorage.clear());
    await page.goto(base + 'index.html?seed=454966082&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => __game.setSpeed(0));
    for (let k = 0; k < 3; k++) await page.evaluate(() => __game.endTurn());
    const s0 = await st(page);
    await page.reload();
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.waitForTimeout(300);
    const s1 = await st(page);
    check(s1.round === s0.round && s1.turn === 0 && JSON.stringify(s1.units) === JSON.stringify(s0.units), `reload resumes the match (round ${s0.round} -> ${s1.round})`);
    const diffKey = await page.evaluate(() => localStorage.getItem('lowtide.difficulty'));
    check(diffKey === null, `URL difficulty is not written to the remembered default (${diffKey})`);
    await page.click('#tb-menu'); await page.click('[data-m="quit"]');
    await page.waitForTimeout(200);
    check(await page.isVisible('[data-go="continue"]'), 'title offers Continue for the saved match');
    await page.screenshot({ path: `${SHOTS}/review-title-continue.png` });
    await page.click('[data-go="continue"]');
    await page.waitForTimeout(300);
    check((await st(page)).round === s0.round, 'Continue restores the round');
    // daily=1 with a seed that is not today's daily is a normal random match (after confirming that the saved
    // match of another seed may end)
    await page.goto(base + 'index.html?seed=5&diff=easy&daily=1');
    await page.waitForFunction(() => window.__game && __game.screen() === 'confirm');
    await page.click('[data-c="fresh"]');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    check((await st(page)).mode === 'random', 'a stale daily link is played as a random map');
    await page.context().close();
  }

  // ---- 5. skip taps do not zoom; Space skips playback
  if (run('skip')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=5&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.click('#ctx [data-act="end"]');
    const t0 = Date.now();
    for (let k = 0; k < 40 && (await page.evaluate(() => __game.busy())); k++) { await page.touchscreen.tap(195, 420); await page.waitForTimeout(120); }
    const dt = Date.now() - t0;
    const v = await page.evaluate(() => __game.view());
    check(v.zoom === 1, `tapping to skip Violet's turn leaves the zoom at 1 (zoom ${v.zoom}, turn took ${dt} ms)`);
    await page.context().close();
  }

  // ---- 6. chaos: a Medium match with real End Turn clicks, menu open/resume, undo, Space, Z, resizes
  if (run('chaos')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=2024&diff=medium');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => { __game.strict = true; window.__ai = null; });
    await page.evaluate(async () => { window.__ai = await import('./src/ai/search.js'); });
    let rnd = 12345; const R = () => (rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let rounds = 0, bad = 0;
    const deadline = Date.now() + 150000;
    while (Date.now() < deadline) {
      const s = await st(page);
      if (s.winner >= 0 || s.screen === 'end') break;
      // invariant: End Turn enabled only on Coral's idle turn
      // read the button and the state in one go (separate reads race with Violet's turn)
      const inv = await page.evaluate(() => { const b = document.querySelector('#ctx [data-act="end"]'); return { en: !!b && !b.disabled, turn: __game.state().turn, over: __game.state().winner >= 0 }; });
      const busy = await page.evaluate(() => __game.busy());
      if (inv.en && inv.turn !== 0 && !inv.over) { bad++; console.log('     invariant: End Turn enabled on Violet turn'); }
      if (s.turn === 0 && !busy) {
        // play a couple of Easy-AI actions through real taps/buttons, sometimes undo
        const plan = await page.evaluate(() => __ai.chooseTurn(__game.state(), 'easy', { nodes: 2000 }).actions.slice(0, 3));
        for (const a of plan) {
          if (!(await page.evaluate((x) => __game.rules.isLegal(__game.state(), x), a))) break;
          await page.evaluate((x) => { __game.input(x); }, a); // real path: animation + queued input
          if (R() < 0.25) await page.keyboard.press('z');
          if (R() < 0.3) await page.waitForTimeout(300);
        }
        if (R() < 0.3) { await page.click('#tb-menu'); await page.waitForTimeout(80); await page.click('[data-m="resume"]'); }
        if (R() < 0.2) await page.setViewportSize({ width: R() < 0.5 ? 390 : 844, height: R() < 0.5 ? 844 : 390 });
        await page.keyboard.press('Space');
        await page.waitForTimeout(80);
        if (await page.isVisible('#sheet [data-s="go"]')) await page.click('#sheet [data-s="go"]');
        rounds++;
      } else {
        const x = R();
        if (x < 0.3) await page.keyboard.press('Space');
        else if (x < 0.5) await page.keyboard.press('z');
        else if (x < 0.6) { await page.click('#tb-menu'); await page.waitForTimeout(60); await page.click('[data-m="resume"]'); }
        await page.waitForTimeout(200);
      }
    }
    // busy must clear within a few seconds of the last action
    await page.waitForFunction(() => !__game.busy(), null, { timeout: 15000 }).catch(() => {});
    const s = await st(page);
    const errs = await page.evaluate(() => __game.errors.slice());
    check(bad === 0 && errs.length === 0 && !(await page.evaluate(() => __game.busy())), `chaos run: ${rounds} human turns to round ${s.round}${s.winner >= 0 ? ' (ended)' : ''}, invariant breaks ${bad}, errors ${JSON.stringify(errs.slice(0, 3))}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${SHOTS}/review-chaos-end.png` });
    await page.context().close();
  }

  check(pageErrors.length === 0, 'no page errors' + (pageErrors.length ? ': ' + pageErrors.slice(0, 4).join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fails ? `${fails} FAILED` : 'review browser tests passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
