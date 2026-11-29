// node tests/browser.fixes.cjs [part] — Playwright regression tests for the third review round: autosave and
// daily survival, corrupt storage, skip taps vs double-tap zoom, the end-screen race, the result bar after
// Resume, the landscape ticker, the top bar on narrow phones, first-run guidance, phone auto-zoom, the Skiff UI,
// tutorial part 2 (High Water) and the aiMove hook. Starts its own static server.
// Parts: daily, guard, corrupt, skipzoom, endrace, endresume, landscape, topbar, firstrun, autozoom, tut2, aimove
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/low-tide/__blank.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>blank</title>'); return; }
  if (!u.startsWith('/low-tide/')) { res.writeHead(404); res.end(); return; }
  let f = path.join(ROOT, u.slice('/low-tide/'.length) || 'index.html');
  if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  fs.readFile(f, (err, data) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
});
const ONLY = process.argv[2] || '';
const run = (k) => !ONLY || ONLY.split(',').includes(k);
let fails = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const SHOTS = '/tmp/shots/low-tide';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1280, height: 800 } };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/low-tide/`;
  const browser = await chromium.launch();
  const pageErrors = [];
  const newPage = async (opts = PHONE, { coach = false } = {}) => {
    const ctx = await browser.newContext(opts);
    if (!coach) await ctx.addInitScript(() => { try { localStorage.setItem('lowtide.coachDone', 'true'); localStorage.setItem('lowtide.tutorialOffered', 'true'); } catch { /* ignore */ } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
    return page;
  };
  const st = (page) => page.evaluate(() => __game.state());
  const screen = (page) => page.evaluate(() => __game.screen());
  const idle = (page) => page.waitForFunction(() => !__game.busy(), null, { timeout: 60000 });
  const settle = (page) => page.waitForFunction(() => !__game.view().animating);
  const tapHex = async (page, hex) => { await settle(page); const xy = await page.evaluate((h) => __game.hexToPixel(h), hex); await page.touchscreen.tap(xy.x, xy.y); };
  const errs = (page) => page.evaluate(() => __game.errors.slice());
  const openSea = (page) => page.evaluate(() => {
    const s = __game.state(), R = __game.rules, g = R.makeGrid(s.map.radius);
    const deep = g.cells.filter((i) => s.map.elev[i] === 0 && g.nb[i].length === 6 && g.nb[i].every((n) => s.map.elev[n] === 0));
    const i = deep[0] ?? g.cells.find((h) => s.map.elev[h] === 0);
    return __game.hexToPixel(i);
  });

  // ---- 1. a daily match survives the UTC date changing
  if (run('daily')) {
    const page = await newPage();
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => window.__game && __game.screen() === 'title');
    const seed = await page.evaluate(() => __game.rules.dailySeed(new Date()));
    await page.goto(base + `index.html?seed=${seed}&diff=easy&daily=1`);
    await page.waitForFunction(() => __game.screen() === 'match');
    await page.evaluate(() => __game.setSpeed(0));
    for (let k = 0; k < 5; k++) await page.evaluate(() => __game.endTurn());
    const s0 = await st(page), sv0 = await page.evaluate(() => __game.saved());
    check(s0.mode === 'daily' && sv0.state.round === 6 && /^\d{4}-\d{2}-\d{2}$/.test(sv0.dateKey), `daily played to round ${s0.round}, saved with date ${sv0.dateKey}`);
    // the next day: every Date is shifted by 24 h
    await page.context().addInitScript(() => {
      const D = Date, off = 86400000;
      class FD extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }
      window.Date = FD;
    });
    await page.reload();
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.waitForTimeout(300);
    const s1 = await st(page), sv1 = await page.evaluate(() => __game.saved());
    const shifted = await page.evaluate(() => new Date().toISOString().slice(0, 10));
    check(shifted !== sv0.dateKey, `the browser date moved on (${sv0.dateKey} -> ${shifted})`);
    check(s1.round === 6 && s1.mode === 'daily' && sv1 && sv1.state.round === 6 && sv1.dateKey === sv0.dateKey, `next day: the daily resumes at round ${s1.round} (${s1.mode}), save kept (round ${sv1 && sv1.state.round}, date ${sv1 && sv1.dateKey})`);
    check(/daily=1/.test(page.url()), 'the resumed daily keeps daily=1 in the URL');
    await page.screenshot({ path: `${SHOTS}/fix-daily-nextday.png` });
    await page.context().close();
  }

  // ---- 2. an unfinished save is never overwritten without asking
  if (run('guard')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=31337&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => __game.setSpeed(0));
    for (let k = 0; k < 3; k++) await page.evaluate(() => __game.endTurn());
    await page.click('#tb-menu'); await page.click('[data-m="quit"]');
    await page.waitForFunction(() => __game.screen() === 'title');
    await page.click('[data-go="random"]');
    check(await screen(page) === 'confirm', 'title Random with a match in progress asks first');
    const leftovers = await page.evaluate(() => ['ticker', 'banner', 'thinking', 'hexinfo', 'caption'].filter((id) => !document.getElementById(id).classList.contains('hidden')));
    check(leftovers.length === 0, `nothing of the match floats over the title (${leftovers})`);
    await page.screenshot({ path: `${SHOTS}/fix-guard-confirm.png` });
    await page.click('[data-c="resume"]');
    let s = await st(page);
    check(s.screen === 'match' && s.seed === 31337 && s.round === 4, `"Continue that match" resumes it (seed ${s.seed}, round ${s.round})`);
    await page.click('#tb-menu'); await page.click('[data-m="quit"]');
    await page.click('[data-go="daily"]');
    check(await screen(page) === 'confirm', 'title Daily with another match in progress asks first');
    await page.click('[data-c="fresh"]');
    s = await st(page);
    const sv = await page.evaluate(() => __game.saved());
    check(s.mode === 'daily' && s.round === 1 && sv.state.mode === 'daily', '"Start the new match" starts the daily and replaces the save');
    // a URL for another seed asks too
    await page.evaluate(() => __game.endTurn());
    await page.goto(base + 'index.html?seed=4242&diff=medium');
    await page.waitForFunction(() => __game.screen() === 'confirm');
    check(true, 'a URL for another seed asks before ending the saved match');
    await page.click('[data-c="resume"]');
    s = await st(page);
    check(s.mode === 'daily' && s.round === 2, `the URL prompt can resume the saved daily (round ${s.round})`);
    check((await errs(page)).length === 0, 'no game errors');
    await page.context().close();
  }

  // ---- 3. corrupt storage never breaks the game
  if (run('corrupt')) {
    const page = await newPage(DESK);
    await page.goto(base + 'index.html?seed=77&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => __game.setSpeed(0));
    for (let k = 0; k < 2; k++) await page.evaluate(() => __game.endTurn());
    const good = await page.evaluate(() => localStorage.getItem('lowtide.save'));
    // storage is written from a page of the same origin without the game (the game saves on pagehide)
    const poke = async (fn, arg) => { await page.goto(base + '__blank.html').catch(() => {}); await page.evaluate(fn, arg); };
    const cases = {
      saveBadDiff: (x) => { x.difficulty = 'banana'; },
      saveProtoDiff: (x) => { x.difficulty = '__proto__'; },
      saveOldVersion: (x) => { delete x.state.stats; },
      saveNoUnits: (x) => { delete x.state.units; },
      hugeSave: (x) => { x.state.units = Array(3000).fill(x.state.units[0]); x.state.stats.beaconHistory = Array(5000).fill([0, 0]); },
      truncatedElev: (x) => { x.state.map.elev.length = 30; },
    };
    for (const [name, f] of Object.entries(cases)) {
      const x = JSON.parse(good); f(x);
      await poke((v) => localStorage.setItem('lowtide.save', v), JSON.stringify(x));
      await page.goto(base + 'index.html?seed=77&diff=easy');
      await page.waitForFunction(() => window.__game && ['match', 'title'].includes(__game.screen()));
      await page.waitForTimeout(250);
      const s = await st(page);
      const e = await errs(page);
      await page.click('#tb-menu'); const menuOk = await page.isVisible('[data-m="resume"]'); await page.click('[data-m="resume"]');
      check(s.screen === 'match' && s.round === 1 && e.length === 0 && menuOk, `${name}: discarded, a fresh match on the URL seed (round ${s.round}), menu works, errors ${JSON.stringify(e.slice(0, 2))}`);
      // End Turn works and Violet moves
      await page.evaluate(() => __game.endTurn());
      const s2 = await st(page);
      check(s2.round === 2 && (await errs(page)).length === 0, `${name}: End Turn and Violet's turn work`);
    }
    // unknown remembered difficulty
    await poke(() => { localStorage.clear(); localStorage.setItem('lowtide.coachDone', 'true'); localStorage.setItem('lowtide.tutorialOffered', 'true'); localStorage.setItem('lowtide.difficulty', '"banana"'); });
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => __game.screen() === 'title');
    await page.click('[data-go="random"]');
    await page.waitForFunction(() => __game.screen() === 'match');
    await page.click('#tb-menu');
    check(await page.isVisible('[data-m="resume"]') && /Deckhand/.test(await page.textContent('.seed')), 'unknown remembered difficulty: the match uses Deckhand and the menu opens');
    await page.click('[data-m="quit"]');
    // malformed daily records
    for (const bad of ['{"outcome":5,"diff":"easy","reason":"x"}', '"win"', 'nope']) {
      await poke((b) => { const k = 'lowtide.daily.' + new Date().toISOString().slice(0, 10); localStorage.setItem(k, b); }, bad);
      await page.goto(base + 'index.html');
      await page.waitForFunction(() => __game.screen() === 'title');
      const n = await page.evaluate(() => document.querySelectorAll('.title-screen [data-go]').length);
      check(n >= 4, `malformed daily record ${bad}: the title keeps its ${n} buttons`);
    }
    await page.screenshot({ path: `${SHOTS}/fix-corrupt-title.png` });
    // prototype names as a URL difficulty
    for (const d of ['__proto__', 'constructor']) {
      await poke(() => { localStorage.removeItem('lowtide.save'); });
      await page.goto(base + `index.html?seed=12&diff=${d}`);
      await page.waitForFunction(() => __game.screen() === 'match');
      await page.evaluate(() => __game.setSpeed(0));
      await page.evaluate(() => __game.endTurn());
      const ai = await page.evaluate(() => __game.lastAI());
      const e = await errs(page);
      check(ai && ai.actions.length > 0 && e.length === 0 && !/proto|constructor/.test(page.url()), `diff=${d}: Violet plays (${ai && ai.actions.length} actions), URL ${page.url().split('?')[1]}`);
    }
    await page.context().close();
  }

  // ---- 4. taps that skip Violet's turn never zoom, even just after it ends; a real double-tap still does
  if (run('skipzoom')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=4242&diff=medium');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.evaluate(() => __game.setAutoZoom(false));
    const sea = await openSea(page);
    for (const gap of [90, 140, 200, 260]) {
      await page.click('#ctx [data-act="end"]');
      if (await page.isVisible('#sheet [data-s="go"]')) await page.click('#sheet [data-s="go"]');
      // tap while busy, and keep tapping for 500 ms after the turn returns
      let after = 0;
      for (let k = 0; k < 400; k++) {
        await page.touchscreen.tap(sea.x, sea.y); await page.waitForTimeout(gap);
        if (!(await page.evaluate(() => __game.busy()))) { after += gap; if (after > 500) break; }
      }
      const v = await page.evaluate(() => __game.view());
      check(v.zoom === 1, `skip taps every ${gap} ms through the end of Violet's turn: zoom ${v.zoom}`);
      if (v.zoom !== 1) await page.screenshot({ path: `${SHOTS}/fix-skipzoom-${gap}.png` });
    }
    await page.waitForTimeout(900);
    await page.touchscreen.tap(sea.x, sea.y); await page.waitForTimeout(140); await page.touchscreen.tap(sea.x, sea.y);
    await page.waitForTimeout(100);
    check((await page.evaluate(() => __game.view())).zoom > 1.5, 'a deliberate double-tap on the idle board still zooms');
    await page.context().close();
  }

  // ---- 5. the end screen never appears over a newer match or the title
  if (run('endrace')) {
    const page = await newPage(DESK);
    for (const after of ['restart', 'quit']) {
      await page.goto(base + 'index.html?seed=321&diff=easy');
      await page.waitForFunction(() => window.__game && __game.screen() === 'match');
      await page.click('#tb-menu'); await page.click('[data-m="resign"]');
      await page.click('#tb-menu'); await page.click(`[data-m="${after}"]`);
      await page.waitForTimeout(1300);
      const s = await st(page);
      const endShown = await page.isVisible('.end-big');
      if (after === 'restart') check(s.screen === 'match' && s.round === 1 && s.winner === -1 && !endShown, `resign then Restart within the end delay: screen ${s.screen}, end panel ${endShown}`);
      else check(s.screen === 'title' && !endShown && await page.isVisible('.title-screen'), `resign then Quit within the end delay: screen ${s.screen}, end panel ${endShown}`);
    }
    await page.context().close();
  }

  // ---- 6. after "View board", Resume from the menu keeps the result bar
  if (run('endresume')) {
    const page = await newPage();
    await page.goto(base + 'index.html?seed=321&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    await page.click('#tb-menu'); await page.click('[data-m="resign"]');
    await page.waitForSelector('[data-e="board"]');
    await page.click('[data-e="board"]');
    await page.click('#tb-menu'); await page.click('[data-m="resume"]');
    check(await page.isVisible('.endbar [data-e="rematch"]') && await screen(page) === 'end', 'menu Resume on a finished match keeps the result bar');
    await page.click('#tb-menu'); await page.keyboard.press('Escape');
    check(await page.isVisible('.endbar [data-e="show"]'), 'Escape from the menu keeps the result bar too');
    await page.click('#tb-menu'); await page.click('[data-m="howto"]'); await page.click('.howto [data-back]'); await page.click('[data-m="resume"]');
    check(await page.isVisible('.endbar'), 'menu > How to play > back > Resume keeps the result bar');
    await page.screenshot({ path: `${SHOTS}/fix-endbar-resume.png` });
    await page.click('.endbar [data-e="show"]');
    check(await page.isVisible('.end-big'), 'Result reopens the end screen');
    await page.context().close();
  }

  // ---- 7. no overlay swallows taps on land hexes after Violet's turn (landscape and portrait)
  if (run('landscape')) {
    for (const [w, h] of [[844, 390], [390, 844], [667, 375]]) {
      const page = await newPage({ ...PHONE, viewport: { width: w, height: h } });
      await page.goto(base + 'index.html?seed=1234567&diff=easy');
      await page.waitForFunction(() => window.__game && __game.screen() === 'match');
      await page.evaluate(() => __game.setSpeed(0));
      await page.evaluate(() => __game.endTurn());
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const s = __game.state(), R = __game.rules, g = R.makeGrid(s.map.radius), cv = document.getElementById('cv');
        let land = 0, covered = 0; const by = {};
        for (const i of g.cells) {
          if (s.map.elev[i] < 1) continue; land++;
          const p = __game.hexToPixel(i); const el = document.elementFromPoint(p.x, p.y);
          if (el !== cv) { covered++; const k = el ? (el.id || el.className || el.tagName) : 'none'; by[k] = (by[k] || 0) + 1; }
        }
        const t = document.querySelector('#ctx .ctx-ticker');
        return { land, covered, by, summary: __game.summary(), tickerInPanel: !!t && t.offsetParent !== null, boardTicker: !document.getElementById('ticker').classList.contains('hidden') };
      });
      const side = w > h && h <= 520;
      check(r.covered === 0, `${w}x${h}: ${r.land} land hexes, ${r.covered} covered after Violet's turn ${JSON.stringify(r.by)}`);
      check(side ? r.tickerInPanel && !r.boardTicker : r.boardTicker && !r.tickerInPanel, `${w}x${h}: Violet's summary is ${side ? 'in the side panel' : 'on the board'} ("${r.summary}")`);
      await page.screenshot({ path: `${SHOTS}/fix-ticker-${w}x${h}.png` });
      await page.context().close();
    }
  }

  // ---- 8. the top bar never cuts off the round, the tide or the menu button
  if (run('topbar')) {
    for (const [w, h] of [[390, 844], [360, 740], [320, 568], [280, 653]]) {
      const page = await newPage({ ...PHONE, viewport: { width: w, height: h } });
      await page.goto(base + 'index.html?seed=6&diff=easy'); // seed % 6 = 0: Spring on round 16
      await page.waitForFunction(() => window.__game && __game.screen() === 'match');
      await page.evaluate(() => { const s = __game.state(); s.round = 15; delete s.screen; delete s.selected; delete s.aiThinking; __game.load(s); });
      const r = await page.evaluate(() => {
        const t = document.getElementById('tb-tide'), n = document.getElementById('tb-round'), m = document.getElementById('tb-menu').getBoundingClientRect();
        return { tide: t.textContent, tideCut: t.scrollWidth > t.clientWidth + 1, round: n.textContent, roundCut: n.scrollWidth > n.clientWidth + 1, menuRight: m.right, menuW: m.width, vw: innerWidth };
      });
      check(!r.tideCut && !r.roundCut && /Spr|Spring/.test(r.tide) && r.menuRight <= r.vw && r.menuW >= 30, `${w}px: round "${r.round}", tide "${r.tide}" uncut, menu button inside (${Math.round(r.menuRight)} <= ${r.vw})`);
      await page.screenshot({ path: `${SHOTS}/fix-topbar-${w}.png`, clip: { x: 0, y: 0, width: w, height: 120 } });
      await page.context().close();
    }
  }

  // ---- 9. first run: tutorial first, the question before a first match, coach tips, demoted Raise Tower
  if (run('firstrun')) {
    const page = await newPage(PHONE, { coach: true });
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => window.__game && __game.screen() === 'title');
    const first = await page.evaluate(() => { const b = document.querySelector('.title-screen [data-go]'); return { go: b.dataset.go, cls: b.className, text: b.textContent }; });
    check(first.go === 'tutorial' && /coral/.test(first.cls), `first run: the first title button is "${first.text}" (${first.cls})`);
    await page.screenshot({ path: `${SHOTS}/fix-firstrun-title.png` });
    await page.click('[data-go="daily"]');
    check(await screen(page) === 'offer', 'first run: Daily asks whether to play the tutorial first');
    await page.screenshot({ path: `${SHOTS}/fix-firstrun-offer.png` });
    await page.click('[data-o="skip"]');
    await page.waitForFunction(() => __game.screen() === 'match');
    await page.evaluate(() => __game.setAutoZoom(false));
    check(await page.evaluate(() => __game.coach()) === 'goal' && /Goal/.test(await page.textContent('#caption')), 'first match: the goal tip is shown');
    const ins = await page.evaluate(() => __game.view().insetTop);
    check(ins > 40, `the island sits below the tip (inset ${ins} px)`);
    await page.screenshot({ path: `${SHOTS}/fix-coach-goal.png` });
    const s = await st(page);
    const runner = s.units.find((u) => u.owner === 0 && u.type === 'runner');
    await tapHex(page, runner.pos); await page.waitForTimeout(200);
    check(await page.evaluate(() => __game.coach()) === 'move', 'selecting a unit moves on to the movement tip');
    const card = await page.evaluate(() => { const b = document.querySelector('#ctx [data-arg="tower"]'); return { tower: b ? b.className : null, hint: !!document.querySelector('#ctx .ctx-msg.hint') }; });
    check(card.tower === null || (/minor/.test(card.tower) && card.hint), `Runner beside the capital: tower button ${card.tower}, move hint shown ${card.hint}`);
    await page.screenshot({ path: `${SHOTS}/fix-coach-move.png` });
    const mv = (await page.evaluate((id) => __game.legal().filter((a) => a.t === 'move' && a.unit === id), runner.id)).pop();
    await tapHex(page, mv.to); await page.waitForTimeout(120); await tapHex(page, mv.to);
    await idle(page); await page.waitForTimeout(100);
    check(await page.evaluate(() => __game.coach()) === 'end', 'after the first move: the End Turn tip');
    await page.click('#ctx [data-act="end"]');
    if (await page.isVisible('#sheet [data-s="go"]')) await page.click('#sheet [data-s="go"]');
    await idle(page);
    check(await page.evaluate(() => __game.coach()) === null && await page.evaluate(() => localStorage.getItem('lowtide.coachDone')) === 'true', 'after the first End Turn the tips end and are remembered');
    await page.goto(base + 'index.html?seed=9&diff=easy');
    await page.waitForFunction(() => __game.screen() === 'confirm' || __game.screen() === 'match');
    if (await screen(page) === 'confirm') await page.click('[data-c="fresh"]');
    check(await page.evaluate(() => __game.coach()) === null, 'the next match shows no tips');
    await page.context().close();
  }

  // ---- 10. phone auto-zoom on the selected unit
  if (run('autozoom')) {
    const page = await newPage({ ...PHONE, viewport: { width: 390, height: 780 } });
    await page.goto(base + 'index.html?seed=4242&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    const v0 = await page.evaluate(() => __game.view());
    const s = await st(page);
    const runner = s.units.find((u) => u.owner === 0 && u.type === 'runner');
    await tapHex(page, runner.pos); await settle(page);
    const v1 = await page.evaluate(() => __game.view());
    const vis = await page.evaluate((id) => {
      const R = __game.rules, s = __game.state(), v = __game.view(), r = document.getElementById('cv').getBoundingClientRect();
      const hx = [...R.reachable(s, id)].filter(([, i]) => i.stop).map(([h]) => h);
      return hx.every((h) => { const p = __game.hexToPixel(h); return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom; }) ? hx.length : -1;
    }, runner.id);
    check(v1.zoom > 1.2 && v1.autoZoomed && vis > 0, `phone: selecting the Runner zooms from hex ${v0.hex.toFixed(1)} px to ${v1.hex.toFixed(1)} px (zoom ${v1.zoom.toFixed(2)}), all ${vis} destinations on screen`);
    await page.screenshot({ path: `${SHOTS}/fix-autozoom-selected.png` });
    await tapHex(page, runner.pos); await settle(page);
    const v2 = await page.evaluate(() => __game.view());
    check(v2.zoom === 1 && v2.panX === 0 && !v2.autoZoomed, `deselecting zooms back out (zoom ${v2.zoom})`);
    // a manual zoom wins over auto-zoom
    await page.evaluate(() => { document.getElementById('cv').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 195, clientY: 400, bubbles: true, cancelable: true })); });
    const vz = (await page.evaluate(() => __game.view())).zoom;
    await tapHex(page, runner.pos); await settle(page);
    check(Math.abs((await page.evaluate(() => __game.view())).zoom - vz) < 1e-9, 'after a manual zoom, selecting does not change the zoom');
    await page.context().close();
    const dpage = await newPage(DESK);
    await dpage.goto(base + 'index.html?seed=4242&diff=easy');
    await dpage.waitForFunction(() => window.__game && __game.screen() === 'match');
    await dpage.evaluate((id) => __game.select(id), runner.id); await dpage.waitForTimeout(300);
    check((await dpage.evaluate(() => __game.view())).zoom === 1, 'desktop: selecting never zooms');
    await dpage.context().close();
  }

  // ---- 11. tutorial part 2 (High Water) by real taps: combat card, Shipyard, Skiff, Board Skiff, sail, land, capital
  if (run('tut2')) {
    const page = await newPage();
    await page.goto(base + 'index.html');
    await page.waitForFunction(() => window.__game && __game.screen() === 'title');
    await page.evaluate(() => __game.newGame({ mode: 'tutorial', scenario: 'highwater' }));
    await page.waitForTimeout(200);
    const id = () => page.evaluate(() => __game.tutorial.id());
    check(/HIGH WATER/.test(await page.textContent('#caption')), 'part 2 caption is shown');
    // attack by taps
    let s = await st(page);
    await tapHex(page, s.units.find((u) => u.id === 2).pos); await page.waitForTimeout(150);
    await tapHex(page, s.units.find((u) => u.id === 3).pos); await page.waitForTimeout(150);
    const sheet = await page.textContent('#sheet');
    check(/Your Runner \(2 HP\) hits Violet Runner \(2 HP\) for 2 — destroyed/.test(sheet) && /high/i.test(sheet), `combat card: "${sheet.replace(/\s+/g, ' ').trim().slice(0, 110)}"`);
    await page.screenshot({ path: `${SHOTS}/fix-tut2-combat.png` });
    await page.click('#sheet [data-s="ok"]'); await idle(page);
    check(await id() === 'h-yard', `attack done, next beat ${await id()}`);
    // shipyard and skiff through the build chips
    for (const [kind, beat] of [['shipyard', 'h-skiff'], ['skiff', 'h-board']]) {
      if (!(await page.isVisible(`#ctx [data-act="chip"][data-arg="${kind}"]`))) await page.click('#ctx [data-act="build"]');
      await page.click(`#ctx [data-act="chip"][data-arg="${kind}"]`);
      const target = await page.evaluate((k) => { const g = __game.rules.makeGrid(4); return k === 'shipyard' ? g.index(-1, 1) : g.index(0, 1); }, kind);
      await tapHex(page, target); await idle(page);
      check(await id() === beat, `${kind} placed, next beat ${await id()}`);
    }
    // board
    s = await st(page);
    const sk = s.units.find((u) => u.type === 'skiff');
    await tapHex(page, s.units.find((u) => u.id === 1).pos); await page.waitForTimeout(150);
    await tapHex(page, sk.pos); await page.waitForTimeout(150);
    const label = await page.textContent('#ctx [data-act="movehere"]');
    check(label.trim() === 'Board Skiff', `boarding button says "${label.trim()}"`);
    await page.screenshot({ path: `${SHOTS}/fix-tut2-board.png` });
    await page.click('#ctx [data-act="movehere"]'); await idle(page);
    check(await id() === 'h-end1', `boarded, next beat ${await id()}`);
    await page.click('#ctx [data-act="end"]'); await idle(page);
    check(await id() === 'h-sail', `turn ended at High tide, next beat ${await id()}`);
    // sail, land, take: driven by the beats themselves
    for (let g = 0; g < 10 && !['done'].includes(await id()) && await screen(page) !== 'end'; g++) {
      const cur = await id();
      if (cur === 'h-sail') {
        await tapHex(page, (await st(page)).units.find((u) => u.id === 4).pos); await page.waitForTimeout(150);
        const ctx = await page.textContent('#ctx');
        check(/Carrying Warden \(4 HP\)/.test(ctx), `tapping the loaded Skiff shows its passenger ("${ctx.replace(/\s+/g, ' ').trim().slice(0, 70)}")`);
        await page.screenshot({ path: `${SHOTS}/fix-tut2-skiffcard.png` });
      }
      if (cur === 'h-land') {
        await tapHex(page, (await st(page)).units.find((u) => u.id === 4).pos); await page.waitForTimeout(150);
        check((await st(page)).selected === 1, 'tapping the Skiff picks the passenger for the landing beat');
        await page.screenshot({ path: `${SHOTS}/fix-tut2-land.png` });
      }
      if (cur === 'h-won') { await page.screenshot({ path: `${SHOTS}/fix-tut2-won.png` }); check(/Capital taken/.test(await page.textContent('#caption')), 'part 2 ends with the capital win caption'); }
      await page.evaluate(() => __game.tutorial.step());
      await page.waitForTimeout(100);
    }
    check(await screen(page) === 'end' && /You are ready/.test(await page.textContent('#overlay')), 'part 2 finishes on the "You are ready" screen');
    await page.screenshot({ path: `${SHOTS}/fix-tut2-done.png` });
    check((await errs(page)).length === 0, 'no game errors in part 2');
    // part 1 ends with a door to part 2
    await page.evaluate(() => __game.newGame({ mode: 'tutorial' }));
    for (let g = 0; g < 40 && await screen(page) !== 'end'; g++) await page.evaluate(() => __game.tutorial.step());
    check(await page.isVisible('[data-t="part2"]'), 'part 1 ends with a "Part 2: High Water" button');
    await page.click('[data-t="part2"]'); await page.waitForTimeout(200);
    check(/HIGH WATER · 1/.test(await page.textContent('#caption')), 'the button starts part 2');
    await page.context().close();
  }

  // ---- 12. the aiMove hook on Coral's turn hands over to Violet's normal turn
  if (run('aimove')) {
    const page = await newPage(DESK);
    await page.goto(base + 'index.html?seed=99&diff=easy');
    await page.waitForFunction(() => window.__game && __game.screen() === 'match');
    const plan = await page.evaluate(() => __game.aiMove({ nodeBudget: 3000, apply: false }));
    check((await st(page)).round === 1 && plan.actions.length > 0, `aiMove({apply:false}) only returns a plan (${plan.actions.length} actions)`);
    await page.evaluate(() => __game.aiMove({ nodeBudget: 3000 }));
    await idle(page);
    const s = await st(page);
    const en = await page.evaluate(() => { const b = document.querySelector('#ctx [data-act="end"]'); return !!b && !b.disabled; });
    check(s.round === 2 && s.turn === 0 && en, `aiMove on Coral's turn: Violet then plays, round ${s.round}, End Turn enabled ${en}`);
    await page.context().close();
  }

  check(pageErrors.length === 0, 'no page errors' + (pageErrors.length ? ': ' + pageErrors.slice(0, 4).join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fails ? `${fails} FAILED` : 'fix browser tests passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
