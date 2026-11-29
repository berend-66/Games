// node tests/verify-browser.js
// Browser verification with Playwright. Starts its own static server (python3 -m http.server) on
// the repository root, so the game is loaded exactly as a player would load it.
//  - WebGL starts (context, renderer string, draw calls), no console errors, no failed or external requests.
//  - The player is driven by SCRIPTED INPUT only (window.__game.setInput + step): the same input path
//    as the keyboard (S.held -> moveInput -> stepRun -> stepPlayer). A small in-page driver steers,
//    sprints and presses jump; it climbs the first section, falls, respawns, climbs again, hops to the
//    Rest and banks, then uses R (a real key press) to return to the checkpoint.
//  - It wins (botClimb to the summit), places a block through the real build panel (DOM clicks),
//    reloads, and climbs onto the placed block with scripted input.
//  - Screenshots go to /tmp/shots/one-more-block/verify-*.png.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const PORT = 8000 + Math.floor(Math.random() * 900);
const BASE = `http://127.0.0.1:${PORT}/one-more-block/index.html`;
const OUT = '/tmp/shots/one-more-block';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const results = [];
const check = (name, ok, detail = '') => { console.log(ok ? 'PASS' : 'FAIL', name, detail); results.push({ name, ok: !!ok, detail }); if (!ok) fails++; };

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: repoRoot, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [], external = [], failed = [], warnings = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !['data:', 'blob:'].includes(u.protocol)) external.push(r.url()); });
  const G = (fn, arg) => page.evaluate(fn, arg);
  const shot = async (name) => { await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/verify-${name}.png`, timeout: 180000 }); console.log('  shot', name); };

  await page.goto(BASE);
  await G(() => window.__game.ready);
  const gl = await G(() => {
    const c = document.querySelector('canvas');
    const ctx2 = c && (c.getContext('webgl2') || c.getContext('webgl'));
    if (!ctx2) return null;
    const ext = ctx2.getExtension('WEBGL_debug_renderer_info');
    return { webgl2: typeof WebGL2RenderingContext !== 'undefined' && ctx2 instanceof WebGL2RenderingContext, version: ctx2.getParameter(ctx2.VERSION),
      renderer: ext ? ctx2.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx2.getParameter(ctx2.RENDERER), w: c.width, h: c.height };
  });
  check('WebGL context is live on the game canvas', !!gl && gl.w > 0, JSON.stringify(gl));
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 180000 });
  const dcTitle = await G(() => window.__game.render());
  check('the title scene renders (draw calls > 0)', dcTitle > 0, String(dcTitle));
  await shot('01-title');

  // ---------------------------------------------------------------- a scripted climb
  await G(() => window.__game.storage.clear());
  const s0 = await G(() => window.__game.start({ mode: 'seed', seed: 31 }));
  check('a run starts', s0.screen === 'play' && s0.mode === 'play' && s0.player.grounded, `tower ${s0.towerId}, par ${(s0.tower.parTicks / 120).toFixed(1)} s`);
  await G(() => window.__game.setManual(true));
  // In-page driver: hop(toId) steers with setInput and advances with step(1); nothing else.
  await G(() => {
    const g = window.__game;
    window.__drv = {
      events: [],
      hop(toId, opts = {}) {
        const t = g.tower(), B = t.blocks[toId];
        let s = g.snapshot(); const fromId = s.player.blockId, A = t.blocks[fromId];
        let jumping = false, ticks = 0, landed = false;
        for (; ticks < 900; ticks++) {
          s = g.snapshot(); const p = s.player;
          if (p.grounded && p.blockId === toId) landed = true;
          const tx = B.x - p.x, tz = B.z - p.z, d = Math.hypot(tx, tz);
          const yaw = Math.atan2(tz, tx);
          let mx = tx / d, mz = tz / d, sprint = true, jump = false;
          if (landed) {
            if (d < 0.25) { g.setInput({ mx: 0, mz: 0, jump: false, sprint: false, yaw }); this.events.push(...g.step(30)); return { ok: true, ticks }; }
            sprint = false;
          } else if (p.grounded && p.blockId === fromId) {
            const c = Math.cos(A.yaw || 0), sn = Math.sin(A.yaw || 0), dx = p.x - A.x, dz = p.z - A.z;
            const lx = dx * c + dz * sn, lz = -dx * sn + dz * c;
            if (Math.abs(lx) > A.hx - (opts.margin ?? 0.15) || Math.abs(lz) > A.hz - (opts.margin ?? 0.15)) jumping = true;
          } else if (!p.grounded) {
            const sp = Math.hypot(p.vx, p.vz);
            if (d < sp * 0.12 + 0.2 && sp > 0.5) { mx = -p.vx / sp; mz = -p.vz / sp; }
          } else if (p.blockId !== fromId) return { ok: false, ticks, reason: 'landed on ' + p.blockId };
          if (jumping && !landed) jump = true;
          g.setInput({ mx, mz, jump, sprint, yaw, pitch: -0.15 });
          const ev = g.step(1); this.events.push(...ev);
          if (ev.some((e) => e.type === 'fall')) return { ok: false, ticks, reason: 'fell' };
        }
        return { ok: false, ticks, reason: 'timeout' };
      },
    };
  });
  const route = await G(() => window.__game.tower().route.slice(0, 8));
  const kinds = await G((r) => r.map((id) => window.__game.tower().blocks[id].kind), route);
  check('the first section is made of still blocks (scriptable without timing)', kinds.slice(1, 7).every((k) => k === 'still'), kinds.join(','));
  const hops = [];
  for (let i = 1; i <= 4; i++) {
    const r = await G((id) => window.__drv.hop(id), route[i]);
    hops.push(r);
    if (i === 2) {                 // a mid-air shot on the way to block 3
      await G((id) => { const g = window.__game; const t = g.tower(), B = t.blocks[id]; const p = g.snapshot().player; const yaw = Math.atan2(B.z - p.z, B.x - p.x);
        g.setInput({ mx: Math.cos(yaw), mz: Math.sin(yaw), sprint: true, jump: false, yaw, pitch: -0.12 }); }, route[3]);
    }
  }
  const afterClimb = await G(() => window.__game.snapshot());
  check('scripted input climbs 4 blocks (steer, sprint, hold jump)', hops.every((h) => h.ok) && afterClimb.player.blockId === route[4], JSON.stringify(hops));
  check('climbing scores pending height with a growing multiplier', afterClimb.score.pending > 1.5 && afterClimb.score.chain >= 4, JSON.stringify(afterClimb.score));
  // a jump in progress, for the screenshot
  await G((id) => { const g = window.__game; const t = g.tower(), B = t.blocks[id]; const p = g.snapshot().player; const yaw = Math.atan2(B.z - p.z, B.x - p.x);
    g.setInput({ mx: Math.cos(yaw), mz: Math.sin(yaw), sprint: true, jump: false, yaw, pitch: -0.2 }); g.step(4); g.setInput({ mx: 0, mz: 0, jump: false, yaw, pitch: -0.2 }); g.step(40); }, route[5]);
  await shot('02-climbing-section-1');

  // ---------------------------------------------------------------- fall and respawn
  const pendingBefore = afterClimb.score.pending;
  const fall = await G(() => {
    const g = window.__game; const s = g.snapshot(); const p = s.player;
    const out = Math.atan2(p.z, p.x);                            // straight out from the Needle: open air
    g.setInput({ mx: Math.cos(out), mz: Math.sin(out), sprint: true, jump: false, yaw: out });
    let ev = []; for (let i = 0; i < 400 && !ev.some((e) => e.type === 'fall'); i++) ev = ev.concat(g.step(1));
    g.clearInput(); g.setInput({ mx: 0, mz: 0 });
    return { ev: ev.filter((e) => e.type === 'fall'), s: g.snapshot() };
  });
  check('walking off the tower is a fall that loses the unbanked points', fall.ev.length === 1 && fall.ev[0].lost > 0 && fall.ev[0].reason === 'fall', JSON.stringify(fall.ev));
  check('respawn on the last checkpoint (Start) with nothing pending and the fall counted',
    fall.s.player.blockId === fall.s.checkpointId && fall.s.checkpointId === route[0] && fall.s.score.pending === 0 && fall.s.falls === 1, `checkpoint ${fall.s.checkpointId}, pending ${fall.s.score.pending}`);
  await page.waitForTimeout(150);
  await shot('03-after-fall');

  // ---------------------------------------------------------------- climb back, bank at the Rest
  const hops2 = [];
  for (let i = 1; i <= 6; i++) hops2.push(await G((id) => window.__drv.hop(id), route[i]));
  const junction = await G(() => window.__game.tower().blocks[window.__game.tower().route[6]]);
  const restId = junction.restOf;
  const preBank = await G(() => window.__game.snapshot());
  check('scripted climb back to the first junction', hops2.every((h) => h.ok) && preBank.player.blockId === route[6], JSON.stringify(hops2.map((h) => h.ok)));
  // Forfeited height is never paid again: only metres above the old creditedTop are pending now.
  const startY = await G(() => window.__game.tower().blocks[0].y);
  const b4y = await G((id) => window.__game.tower().blocks[id].y, route[4]);
  const expectedPending = junction.y - b4y;
  check('after a fall, re-climbed height is not paid twice', Math.abs(preBank.score.pending - expectedPending) < 1e-6, `pending ${preBank.score.pending.toFixed(3)} m = junction ${(junction.y - startY).toFixed(2)} - block 4 ${(b4y - startY).toFixed(2)} (was ${pendingBefore.toFixed(2)} before the fall)`);
  const bankHop = await G((id) => window.__drv.hop(id, { margin: 0.2 }), restId);
  const bank = await G(() => { const d = window.__drv; const b = d.events.filter((e) => e.type === 'bank'); return { bank: b[b.length - 1], s: window.__game.snapshot() }; });
  const expectBank = Math.round(100 * preBank.score.pending * preBank.score.mult);
  check('hopping to the Rest banks pending x multiplier and makes it the checkpoint',
    bankHop.ok && bank.bank && bank.bank.points === expectBank && bank.s.score.banked === preBank.score.banked + expectBank && bank.s.checkpointId === restId && bank.s.score.chain === 0,
    `bank +${bank.bank && bank.bank.points} (expected ${expectBank} = 100 x ${preBank.score.pending.toFixed(2)} m x ${preBank.score.mult}); banked ${preBank.score.banked} -> ${bank.s.score.banked} (beat-streak points were already banked)`);
  await G(() => { const g = window.__game; const t = g.tower(); const n = t.blocks[t.route[7]]; const p = g.snapshot().player; g.look(Math.atan2(n.z - p.z, n.x - p.x), 0.1); g.step(2); });
  await shot('04-banked-on-rest');
  // R (a real key press) returns to the checkpoint
  await G(() => { const d = window.__drv; d.events.length = 0; });
  const back = await G((id) => window.__drv.hop(id, { margin: 0.2 }), junction.id);
  await page.keyboard.press('r');
  const afterR = await G(() => { const g = window.__game; const ev = g.step(2); return { ev, s: g.snapshot() }; });
  check('R returns to the Rest checkpoint, counted as a restart', back.ok && afterR.ev.some((e) => e.type === 'fall' && e.reason === 'restart') && afterR.s.player.blockId === restId && afterR.s.falls === 2,
    JSON.stringify(afterR.ev.map((e) => e.type + ':' + (e.reason || ''))));

  // ---------------------------------------------------------------- win and place a block via the panel
  const win = await G(() => window.__game.botClimb({}));
  check('the runner bot (through stepRun) reaches the summit from the Rest', win.ok && win.mode === 'won', JSON.stringify(win));
  await page.waitForFunction(() => window.__game.snapshot().screen === 'summit', null, { timeout: 60000, polling: 300 });
  await shot('05-summit');
  await page.click('#btnPlace');
  await page.waitForFunction(() => window.__game.snapshot().screen === 'build', null, { timeout: 10000 });
  // far and high and small: refused
  for (let i = 0; i < 12; i++) await page.click('[data-step="dist"][data-d="1"]');
  for (let i = 0; i < 6; i++) await page.click('[data-step="rise"][data-d="1"]');
  await page.click('#cSize button:nth-child(1)');
  await page.waitForFunction(() => /No jump|Too tight|Too close/.test(document.getElementById('buildStatus').textContent), null, { timeout: 30000, polling: 200 });
  const refusedTxt = await page.textContent('#buildStatus');
  const confirmDisabled = await page.$eval('#btnConfirm', (b) => b.disabled);
  check('the panel refuses a 4.5 m gap, +1.2 m, 1.6 m block in red with CONFIRM disabled', confirmDisabled && /No jump lands there|Too tight/.test(refusedTxt), refusedTxt);
  await shot('06-build-refused');
  // back to a 2 m gap and +0.6 m
  for (let i = 0; i < 10; i++) await page.click('[data-step="dist"][data-d="-1"]');
  for (let i = 0; i < 6; i++) await page.click('[data-step="rise"][data-d="-1"]');
  await page.click('#cKind button:nth-child(1)');                     // Still
  await page.click('#cSize button:nth-child(2)');                     // 2.0 m
  await page.fill('#sigInput', 'Verifier');
  await page.waitForFunction(() => document.getElementById('buildStatus').className === 'ok', null, { timeout: 30000, polling: 200 });
  const okTxt = await page.textContent('#buildStatus');
  check('a 2 m gap, +0.6 m still block is accepted in green', /^Reachable/.test(okTxt), okTxt);
  await shot('07-build-valid');
  await page.click('#btnConfirm');
  await page.waitForFunction(() => window.__game.snapshot().screen === 'signed', null, { timeout: 30000, polling: 200 });
  const signed = await G(() => window.__game.snapshot());
  check('CONFIRM stores the block and shows the signed screen', signed.tower.placed === 1 && signed.tower.topId === signed.tower.blocks - 1, JSON.stringify(signed.tower));
  await page.waitForTimeout(800);
  await shot('08-signed');

  // ---------------------------------------------------------------- reload, climb onto the placed block by hand
  await page.reload();
  await G(() => window.__game.ready);
  const s2 = await G(() => window.__game.start({ mode: 'seed', seed: 31 }));
  check('after a reload the tower still carries the placed block', s2.tower.placed === 1, JSON.stringify(s2.tower));
  await G(() => window.__game.setManual(true));
  await G(() => {   // re-install the driver after the reload
    const g = window.__game;
    window.__hop = (toId) => {
      const t = g.tower(), B = t.blocks[toId]; let s = g.snapshot(); const A = t.blocks[s.player.blockId]; let jumping = false, landed = false, evs = [];
      for (let k = 0; k < 900; k++) {
        s = g.snapshot(); const p = s.player; if (p.grounded && p.blockId === toId) landed = true;
        const tx = B.x - p.x, tz = B.z - p.z, d = Math.hypot(tx, tz), yaw = Math.atan2(tz, tx);
        if (landed && (s.mode !== 'play' || d < 0.3)) return { ok: true, evs, mode: s.mode };
        let mx = tx / d, mz = tz / d;
        if (!landed && p.grounded) { const dx = p.x - A.x, dz = p.z - A.z; if (Math.hypot(dx, dz) > Math.min(A.hx, A.hz) - 0.2) jumping = true; }
        if (!p.grounded) { const sp = Math.hypot(p.vx, p.vz); if (d < sp * 0.12 + 0.2 && sp > 0.5) { mx = -p.vx / sp; mz = -p.vz / sp; } }
        g.setInput({ mx, mz, jump: jumping && !landed, sprint: !landed, yaw, pitch: -0.1 });
        evs = evs.concat(g.step(1));
        if (evs.some((e) => e.type === 'fall')) return { ok: false, evs, reason: 'fell' };
      }
      return { ok: false, reason: 'timeout' };
    };
  });
  // stand on the summit, look at the new block, then jump onto it with scripted input
  await G(() => { const g = window.__game; const t = g.tower(); g.teleport(t.summitId); g.step(1); const a = t.blocks[t.summitId], b = t.blocks[t.topId]; g.look(Math.atan2(b.z - a.z, b.x - a.x), -0.15); g.step(1); });
  await page.waitForTimeout(300);
  await shot('09-placed-block-from-summit');
  const lastHop = await G(() => window.__hop(window.__game.tower().topId));
  const sEnd = await G(() => window.__game.snapshot());
  check('scripted input jumps from the summit onto the placed block, which wins the run', lastHop.ok && sEnd.mode === 'won' && sEnd.player.blockId === sEnd.tower.topId, JSON.stringify({ ok: lastHop.ok, mode: sEnd.mode }));
  const dc = await G(() => window.__game.render());
  check('draw calls during play stay within the budget of 8', dc <= 8, String(dc));

  check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  check('no failed requests', failed.length === 0, failed.slice(0, 5).join(' | '));
  check('no external requests', external.length === 0, external.slice(0, 5).join(' | '));
  if (warnings.length) console.log('  console warnings:', warnings.slice(0, 5).join(' | '));
} finally {
  await browser.close();
  server.kill();
}
fs.writeFileSync('/tmp/omb-verify-browser.json', JSON.stringify(results, null, 1));
console.log(fails ? `\n${fails} check(s) failed` : `\nall ${results.length} checks passed`);
process.exit(fails ? 1 : 0);
