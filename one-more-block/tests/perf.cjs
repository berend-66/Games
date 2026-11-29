// Performance harness: loads the game in Chromium and measures the title screen and a mid-run scene.
//
//   (from the repository root)  python3 -m http.server 8123
//   node one-more-block/tests/perf.cjs [baseUrl] [--dpr 1] [--secs 4] [--shots dir] [--json file]
//
// Headless Chromium has no GPU here (WebGL runs on SwiftShader), so the frame RATE it reaches says
// nothing about a real device. What it does measure reliably, and the same way before and after a
// change:
//   - JS main-thread time per frame (performance.now() around every requestAnimationFrame callback)
//   - long tasks (> 50 ms) and GC events with their pauses (from a devtools timeline trace)
//   - allocation rate in the frame loop (CDP sampling heap profiler, including collected objects)
//   - style recalcs, layouts and paints per frame (CDP Performance metrics + trace event counts)
//   - WebGL work per frame: draw calls, triangles/points, bytes uploaded, drawing-buffer size, MSAA
// plus a Node simulation of the frame clock (src/core/frameclock.js) under even and uneven frame
// timings, to show whether what is drawn moves smoothly with wall-clock time.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const BASE = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'http://localhost:8123/one-more-block/index.html';
const DPR = Number(opt('dpr', 1));
const SECS = Number(opt('secs', 4));
const SHOTS = opt('shots', null);
const JSON_OUT = opt('json', null);
// By default every frame is handed a fake rAF timestamp exactly 1/HZ after the previous one, so the
// game runs the same number of ticks per frame as on a real HZ display however slow SwiftShader is
// (otherwise each 100+ ms software frame is clamped to 12 ticks and the JS cost per frame is
// inflated). --hz 0 uses the real timestamps.
const HZ = Number(opt('hz', 60));
// The JS numbers do not depend on the canvas size; a small viewport (--vw 480 --vh 270) lets
// SwiftShader draw many more frames in the same time, which makes the JS statistics steadier.
const VW = Number(opt('vw', 1280)), VH = Number(opt('vh', 720));

// Runs in the page before any game script: times every rAF callback and counts WebGL work.
const INIT = `(() => {
  const P = window.__perf = { on: false, glOn: false, cb: [], ts: [], long: [], gl: [], cur: null, links: 0, freeze: 0, step: ${HZ > 0 ? 1000 / HZ : 0}, fakeT: 0, fakeFrame: -1 };
  const raf = window.requestAnimationFrame.bind(window);
  let frameNo = 0;
  const tick = () => { frameNo++; raf(tick); };
  raf(tick);
  window.requestAnimationFrame = (fn) => raf((t0) => {
    // one fake timestamp per real frame, shared by every callback of that frame
    let t = t0;
    if (P.freeze) t = P.freeze;
    else if (P.step) { if (P.fakeFrame !== frameNo) { P.fakeFrame = frameNo; P.fakeT = P.fakeT ? P.fakeT + P.step : t0; } t = P.fakeT; }
    if (P.glOn) { if (P.cur) P.gl.push(P.cur); P.cur = { calls: 0, tris: 0, points: 0, upload: 0 }; }
    if (!P.on) return fn(t);
    const a = performance.now(); fn(t); const b = performance.now();
    P.cb.push(b - a); P.ts.push(t0);
  });
  // With the fake clock the audio clock must follow it too, or the music scheduler (which keeps the
  // world clock and AudioContext.currentTime in step) would resync on every frame.
  P.audio = [];
  if (window.AudioContext) { const AC = window.AudioContext; window.AudioContext = class extends AC { constructor(...a) { super(...a); P.audio.push(this); } }; }
  const BAC = window.BaseAudioContext || window.AudioContext;
  const d = BAC && Object.getOwnPropertyDescriptor(BAC.prototype, 'currentTime');
  if (P.step && d && d.get) Object.defineProperty(BAC.prototype, 'currentTime', { configurable: true, get() { return P.fakeT ? P.fakeT / 1000 : d.get.call(this); } });
  try { new PerformanceObserver((l) => { if (P.on) for (const e of l.getEntries()) P.long.push(e.duration); }).observe({ type: 'longtask' }); } catch (e) {}
  const count = (mode, n, inst) => { const c = P.cur; if (!P.glOn || !c) return; c.calls++; if (mode === 4) c.tris += (n / 3) * inst; else if (mode === 0) c.points += n * inst; };
  for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!C) continue;
    const p = C.prototype;
    const wrap = (name, f) => { const o = p[name]; if (o) p[name] = function (...a) { f(a); return o.apply(this, a); }; };
    wrap('linkProgram', () => { P.links++; });
    wrap('drawElements', (a) => count(a[0], a[1], 1));
    wrap('drawArrays', (a) => count(a[0], a[2], 1));
    wrap('drawElementsInstanced', (a) => count(a[0], a[1], a[4]));
    wrap('drawArraysInstanced', (a) => count(a[0], a[2], a[3]));
    wrap('bufferSubData', (a) => { if (P.glOn && P.cur) P.cur.upload += (a[4] !== undefined ? a[4] : (a[2] && a[2].byteLength) || 0) * (a[4] !== undefined ? (a[2].BYTES_PER_ELEMENT || 1) : 1); });
  }
})();`;

const stats = (arr) => {
  if (!arr.length) return { n: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, avg: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3), p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), max: +s[s.length - 1].toFixed(3) };
};

async function measureScene(browser, scene) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR });
  const settings = { quality: scene.quality, autoLowDone: true, hintsSeen: true, firstClimbDone: true, muted: true };
  await ctx.addInitScript(`try { localStorage.setItem('omb.v1.settings', ${JSON.stringify(JSON.stringify(settings))}); } catch (e) {}`);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + (scene.query || ''));
  await page.evaluate(() => window.__game.ready);
  await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 180000 });
  if (scene.run) {
    await page.evaluate(() => window.__game.start({ mode: 'seed', seed: 1 }));
    await page.waitForFunction(() => window.__game.snapshot().screen === 'play', null, { timeout: 180000 });
    // Stand on a still route block about halfway up whose next jump is onto a moving block, looking at it.
    await page.evaluate(() => {
      const g = window.__game, t = g.tower();
      let k = Math.floor(t.route.length * 0.55);
      for (let j = k; j < t.route.length - 1; j++) { const a = t.blocks[t.route[j]], b = t.blocks[t.route[j + 1]]; if (a.kind === 'still' && b.kind !== 'still') { k = j; break; } }
      const a = t.blocks[t.route[k]], b = t.blocks[t.route[k + 1]];
      g.teleport(a.id); g.look(Math.atan2(b.z - a.z, b.x - a.x), -0.15); g.setDusk(0.35);
    });
  }
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

  // 1. JS time per frame + style/layout counts + WebGL counts
  const m0 = await metric();
  await page.evaluate(() => { const P = window.__perf; P.cb = []; P.ts = []; P.long = []; P.gl = []; P.cur = null; P.on = true; P.glOn = true; });
  await page.waitForTimeout(SECS * 1000);
  const P = await page.evaluate(() => { const P = window.__perf; P.on = false; P.glOn = false; return { cb: P.cb, ts: P.ts, long: P.long, gl: P.gl }; });
  const m1 = await metric();
  const frames = P.cb.length;
  const intervals = P.ts.slice(1).map((t, i) => t - P.ts[i]);
  const gl = P.gl.slice(1);
  const glInfo = await page.evaluate(() => {
    const c = document.querySelector('#stage canvas'); const g = c && (c.getContext('webgl2') || c.getContext('webgl'));
    if (!g) return null;
    return { buffer: `${g.drawingBufferWidth}x${g.drawingBufferHeight}`, pixels: g.drawingBufferWidth * g.drawingBufferHeight, antialias: g.getContextAttributes().antialias, samples: g.getParameter(g.SAMPLES), dpr: devicePixelRatio };
  });
  const snap = await page.evaluate(() => { const s = window.__game.snapshot(); return { screen: s.screen, mode: s.mode, quality: s.quality, drawCalls: s.drawCalls, audio: s.audio, height: s.height, falls: s.falls }; });
  const per = (k) => +(((m1[k] || 0) - (m0[k] || 0)) / Math.max(1, frames)).toFixed(3);

  // 2. allocations in the frame loop (sampling heap profiler that also counts collected objects)
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const fa = await page.evaluate(() => { window.__perf.cb = []; window.__perf.on = true; return performance.now(); });
  await page.waitForTimeout(3000);
  const fb = await page.evaluate(() => { window.__perf.on = false; return [performance.now(), window.__perf.cb.length]; });
  const prof = (await cdp.send('HeapProfiler.stopSampling')).profile;
  const byFn = new Map(); let total = 0;
  const walk = (n, stack) => {
    const name = `${n.callFrame.functionName || '(anon)'} ${(n.callFrame.url || '').split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
    if (n.selfSize) { total += n.selfSize; byFn.set(name, (byFn.get(name) || 0) + n.selfSize); }
    for (const c of n.children || []) walk(c, stack);
  };
  walk(prof.head, []);
  const allocFrames = fb[1], allocSecs = (fb[0] - fa) / 1000;
  const topAlloc = [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${(v / allocFrames / 1024).toFixed(2)} KB/frame  ${k}`);

  // 3. a devtools timeline trace: paints, style/layout, GC pauses
  await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'disabled-by-default-v8.gc'] });
  await page.evaluate(() => { window.__perf.cb = []; window.__perf.on = true; });
  await page.waitForTimeout(2000);
  const traceFrames = await page.evaluate(() => { window.__perf.on = false; return window.__perf.cb.length; });
  const trace = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
  const main = trace.filter((e) => e.name === 'FireAnimationFrame');
  const mainTid = main.length ? main[0].tid : null;
  const cnt = {}, dur = {};
  for (const e of trace) {
    if (e.tid !== mainTid) continue;
    const key = ({ Paint: 'paint', UpdateLayoutTree: 'style', Layout: 'layout', MinorGC: 'gc', MajorGC: 'gc', 'V8.GC_SCAVENGER': 'gc', PrePaint: 'prepaint', Layerize: 'layerize' })[e.name];
    if (!key) continue;
    if (e.ph === 'X' || e.ph === 'B') { cnt[key] = (cnt[key] || 0) + 1; dur[key] = (dur[key] || 0) + (e.dur || 0) / 1000; }
  }
  const gcPauses = trace.filter((e) => e.tid === mainTid && (e.name === 'MinorGC' || e.name === 'MajorGC') && e.ph === 'X').map((e) => e.dur / 1000);

  // 4. shader programs linked during play: everything the run draws should be compiled before it starts
  let links = null;
  if (scene.run) {
    const l0 = await page.evaluate(() => window.__perf.links);
    await page.evaluate(() => { const g = window.__game, s = g.snapshot(); g.setInput({ mx: 0, mz: 0, jump: true, yaw: s.yaw }); });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__game.clearInput());
    await page.waitForTimeout(1200);
    const l1 = await page.evaluate(() => window.__perf.links);
    links = { beforeJump: l0, linkedByFirstJump: l1 - l0 };
  }
  await ctx.close();
  return {
    programs: links,
    scene: scene.name, state: snap, canvas: glInfo, frames,
    frameIntervalMs: stats(intervals), jsMsPerFrame: stats(P.cb), longTasks: { count: P.long.length, worstMs: P.long.length ? Math.max(...P.long) : 0 },
    perFrame: { recalcStyle: per('RecalcStyleCount'), layout: per('LayoutCount'), styleMs: per('RecalcStyleDuration') * 1000, layoutMs: per('LayoutDuration') * 1000, scriptMs: per('ScriptDuration') * 1000 },
    trace: { frames: traceFrames, perFrame: Object.fromEntries(Object.keys(cnt).map((k) => [k, +(cnt[k] / Math.max(1, traceFrames)).toFixed(2)])), msPerFrame: Object.fromEntries(Object.keys(dur).map((k) => [k, +(dur[k] / Math.max(1, traceFrames)).toFixed(3)])), gcPauses: stats(gcPauses) },
    alloc: { kbPerFrame: +(total / Math.max(1, allocFrames) / 1024).toFixed(2), kbPerSec: +(total / allocSecs / 1024).toFixed(1), top: topAlloc },
    gl: { drawCalls: stats(gl.map((f) => f.calls)), triangles: stats(gl.map((f) => f.tris)), points: stats(gl.map((f) => f.points)), uploadBytes: stats(gl.map((f) => f.upload)) },
    errors,
  };
}

// Frame-clock simulation: the shell's real rules (advanceClock + worldAlpha) under several frame
// timings. "shown" is the simulation time a frame draws: blocks and the camera are interpolated
// between tick-1 and tick by alpha, so shown = (tick - 1 + alpha) * DT. Smooth motion means
// shown - wall is constant from frame to frame (it is one tick of latency).
async function simulateClock() {
  const fc = await import(path.join(__dirname, '..', 'src', 'core', 'frameclock.js'));
  const { DT, advanceClock, frameDt } = fc;
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const cases = {
    '60 Hz': () => 1000 / 60, '120 Hz': () => 1000 / 120, '144 Hz': () => 1000 / 144, '75 Hz': () => 1000 / 75,
    '60 Hz +-3 ms jitter': () => 1000 / 60 + (rnd() - 0.5) * 6,
    '144 Hz with a dropped frame every 20': (i) => (i % 20 === 19 ? 2000 / 144 : 1000 / 144),
    '45 fps (GPU bound on 60 Hz: 16.7/33.3 alternating)': (i) => (i % 2 ? 2000 / 60 : 1000 / 60),
  };
  const out = {};
  for (const [name, f] of Object.entries(cases)) {
    const clk = { acc: 0 }; let tick = 0, now = 1000, last = 0, maxDev = 0, back = 0, prevShown = -Infinity, base = null;
    for (let i = 0; i < 2000; i++) {
      now += f(i);
      const dt = frameDt(last, now / 1000); last = now / 1000;
      advanceClock(clk, dt, now, () => { tick++; });
      const alpha = Math.min(1, clk.acc / DT);
      const shown = (tick - 1 + alpha) * DT * 1000;
      if (i > 10) { const off = shown - now; if (base === null) base = off; maxDev = Math.max(maxDev, Math.abs(off - base)); if (shown < prevShown - 1e-9) back++; }
      prevShown = shown;
    }
    out[name] = { maxDeviationMs: +maxDev.toFixed(4), backwardsSteps: back };
  }
  return out;
}

// Deterministic screenshots for before/after comparison: the rAF clock is frozen (the title camera
// stands still, stars do not twinkle) and the run is stepped by hand to a fixed tick.
const FIXED = [
  { name: 'title-high', quality: 'high' }, { name: 'run-high', quality: 'high', run: true }, { name: 'run-low', quality: 'low', run: true },
  { name: 'run-high-dusk80', quality: 'high', run: true, dusk: 0.8 },
];
async function fixedScene(browser, v) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: DPR });
    const settings = { quality: v.quality, autoLowDone: true, hintsSeen: true, firstClimbDone: true, muted: true };
    await ctx.addInitScript(`try { localStorage.setItem('omb.v1.settings', ${JSON.stringify(JSON.stringify(settings))}); } catch (e) {}`);
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.evaluate(() => window.__game.ready);
    await page.waitForFunction(() => window.__game.snapshot().tower !== null, null, { timeout: 180000 });
    if (v.run) {
      // manual mode from the very first tick, so the run is at the same tick in every version
      await page.evaluate(async () => { await window.__game.start({ mode: 'seed', seed: 1 }); window.__game.setManual(true); });
      await page.waitForFunction(() => window.__game.snapshot().screen === 'play', null, { timeout: 180000 });
      await page.evaluate((dusk) => {
        const g = window.__game, t = g.tower();
        let k = Math.floor(t.route.length * 0.55);
        for (let j = k; j < t.route.length - 1; j++) { const a = t.blocks[t.route[j]], b = t.blocks[t.route[j + 1]]; if (a.kind === 'still' && b.kind !== 'still') { k = j; break; } }
        const a = t.blocks[t.route[k]], b = t.blocks[t.route[k + 1]];
        g.teleport(a.id); g.look(Math.atan2(b.z - a.z, b.x - a.x), -0.15); g.setDusk(dusk);
        g.step(37);
        window.__perf.freeze = 123456;
      }, v.dusk ?? 0.35);
    } else await page.evaluate(() => { window.__perf.freeze = 50000; });
    await page.waitForTimeout(1500);
    return { ctx, page };
}
async function visualShots(browser, dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const v of FIXED) {
    const { ctx, page } = await fixedScene(browser, v);
    await page.screenshot({ path: path.join(dir, `${v.name}.png`), timeout: 120000 });
    await ctx.close();
  }
}

// GPU-work proxy: SwiftShader is a CPU rasteriser, so the time for one frame followed by a
// 1-pixel gl.readPixels (which waits for it) grows with the pixel work (fragments x shader cost, MSAA samples). It is not a real
// GPU's time, but it compares two versions of the drawing on the same scene fairly. Audio is
// suspended so its threads do not compete with the rasteriser.
async function gpuProxy(browser) {
  const out = {};
  for (const v of FIXED.slice(0, 3)) {
    const { ctx, page } = await fixedScene(browser, v);
    out[v.name] = await page.evaluate(async () => {
      for (const a of window.__perf.audio) { try { await a.suspend(); } catch (e) {} }
      const c = document.querySelector('#stage canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
      const px = new Uint8Array(4);
      const one = () => { window.__game.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };   // a read-back waits for the frame
      for (let i = 0; i < 3; i++) one();
      const ts = [];
      for (let i = 0; i < 12; i++) { const t = performance.now(); one(); ts.push(performance.now() - t); }
      ts.sort((a, b) => a - b);
      return { msPerFrameMedian: +ts[6].toFixed(1), min: +ts[0].toFixed(1), buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}` };
    });
    await ctx.close();
  }
  return out;
}

// Music scheduler after a frame hitch: a mock AudioContext whose clock runs on while the world
// clock is clamped to 0.1 s for a long frame (as in the game). Counts beats played twice.
async function simulateAudio() {
  const { AudioEngine } = await import(path.join(__dirname, '..', 'src', 'shell', 'audio.js'));
  const { CFG } = await import(path.join(__dirname, '..', 'src', 'config.js'));
  const HZT = CFG.tick.hz;
  const run = (hitchMs, at) => {
    const a = new AudioEngine();
    const ctx = { currentTime: 0, state: 'running' };
    a.ctx = ctx; a.padFilter = { frequency: { setTargetAtTime() {} } };
    const beats = [];
    a.beatTick = (t) => beats.push(t); for (const k of ['pad', 'shimmer', 'kick', 'bass', 'hat', 'arp', 'cue']) a[k] = () => {};
    let wall = 0, tf = 0;
    for (let i = 0; i < 2000; i++) {
      const dtMs = i === at ? hitchMs : 1000 / 60;
      wall += dtMs; tf += Math.min(0.1, dtMs / 1000) * HZT;
      ctx.currentTime = Math.floor(wall / 2.667) * 2.667 / 1000;
      a.update(tf, { level: 1, lastLight: false, listener: null, tower: null });
    }
    beats.sort((x, y) => x - y);
    let doubled = 0; for (let i = 1; i < beats.length; i++) if (beats[i] - beats[i - 1] < 0.3) doubled++;
    return doubled;
  };
  let runs = 0, bad = 0;
  for (const h of [150, 250, 400]) for (let at = 600; at < 640; at++) { runs++; if (run(h, at)) bad++; }
  // Pause and resume: while paused the game stops feeding the scheduler and the world clock stands
  // still while the audio clock runs on; on resume main.js calls audio.resync() (when it exists).
  // The first beat the world clock reaches after the resume must be heard, at its place in the grid
  // (before audio.resync() existed, a beat queued in the 0.15 s just before the pause was skipped).
  const pauseRun = (at, pauseMs) => {
    const a = new AudioEngine();
    const ctx = { currentTime: 0, state: 'running' };
    a.ctx = ctx; a.padFilter = { frequency: { setTargetAtTime() {} } };
    const beats = [];
    a.beatTick = (t) => beats.push(t); for (const k of ['pad', 'shimmer', 'kick', 'bass', 'hat', 'arp', 'cue']) a[k] = () => {};
    let wall = 0, tf = 0, resumeAt = -1, due = -1;
    for (let i = 0; i < 1200; i++) {
      if (i === at) { wall += pauseMs; if (a.resync) a.resync(); resumeAt = wall / 1000; const t1 = tf + HZT / 60; due = resumeAt + 1 / 60 + (Math.ceil(t1 / CFG.tick.perBeat) * CFG.tick.perBeat - t1) / HZT; }
      wall += 1000 / 60; tf += HZT / 60;
      ctx.currentTime = wall / 1000;
      a.update(tf, { level: 1, lastLight: false, listener: null, tower: null });
    }
    return beats.some((t) => t >= resumeAt && Math.abs(t - due) < 0.03) ? 0 : 1;
  };
  let pauses = 0, skipped = 0;
  for (let at = 600; at < 640; at++) { pauses++; skipped += pauseRun(at, 2000); }
  return { runs, runsWithDoubledBeat: bad, pauses, resumesSkippingBeat: skipped };
}

(async () => {
  const browser = await chromium.launch();
  if (SHOTS) { await visualShots(browser, SHOTS); console.log('screenshots in', SHOTS); if (argv.includes('--shots-only')) { await browser.close(); return; } }
  const scenes = [
    { name: 'title-high', quality: 'high' },
    { name: 'run-mid-high', quality: 'high', run: true },
    { name: 'run-mid-low', quality: 'low', run: true },
  ];
  if (argv.includes('--gpu')) {
    const g = await gpuProxy(browser);
    console.log('== GPU-work proxy (SwiftShader ms per frame incl. a 1-pixel read-back; compare versions, not devices)');
    for (const [k, v] of Object.entries(g)) console.log(`${k.padEnd(12)} ${JSON.stringify(v)}`);
    if (argv.includes('--gpu-only')) { await browser.close(); return; }
  }
  const audioSim = await simulateAudio().catch((e) => ({ error: e.message }));
  const results = { audioSim, base: BASE, dpr: DPR, secs: SECS, hz: HZ, viewport: `${VW}x${VH}`, clock: await simulateClock(), scenes: [] };
  for (const s of scenes) {
    const r = await measureScene(browser, s);
    results.scenes.push(r);
    console.log(`\n== ${r.scene} (${r.state.screen}/${r.state.mode || '-'}, quality ${r.state.quality}, audio ${r.state.audio}, canvas ${r.canvas && r.canvas.buffer} aa=${r.canvas && r.canvas.antialias} samples=${r.canvas && r.canvas.samples})`);
    console.log(`frames ${r.frames}  interval ms ${JSON.stringify(r.frameIntervalMs)}`);
    console.log(`JS ms/frame ${JSON.stringify(r.jsMsPerFrame)}  long tasks ${r.longTasks.count} (worst ${r.longTasks.worstMs.toFixed(0)} ms)`);
    console.log(`per frame: ${JSON.stringify(r.perFrame)}`);
    console.log(`trace per frame: ${JSON.stringify(r.trace.perFrame)} ms: ${JSON.stringify(r.trace.msPerFrame)} GC pauses ${JSON.stringify(r.trace.gcPauses)}`);
    console.log(`alloc ${r.alloc.kbPerFrame} KB/frame (${r.alloc.kbPerSec} KB/s)`); for (const l of r.alloc.top) console.log('   ' + l);
    console.log(`GL draw calls ${JSON.stringify(r.gl.drawCalls)} triangles ${JSON.stringify(r.gl.triangles)} points p50 ${r.gl.points.p50} upload bytes p50 ${r.gl.uploadBytes.p50}`);
    if (r.programs) console.log(`shader programs: ${r.programs.beforeJump} linked before the first jump, ${r.programs.linkedByFirstJump} linked by it (each one is a compile hitch on a real GPU)`);
    if (r.errors.length) console.log('page errors:', r.errors.slice(0, 5));
  }
  console.log('\n== frame clock simulation (deviation of drawn time from wall time, ms; 0 = perfectly smooth)');
  for (const [k, v] of Object.entries(results.clock)) console.log(`${k.padEnd(52)} max dev ${v.maxDeviationMs} ms, backwards ${v.backwardsSteps}`);
  console.log(`\n== music scheduler: hitches of 150/250/400 ms at 40 beat phases each: ${audioSim.runsWithDoubledBeat} of ${audioSim.runs} runs played a beat twice; pause/resume at 40 beat phases: ${audioSim.resumesSkippingBeat} of ${audioSim.pauses} resumes skipped the next beat ${audioSim.error || ''}`);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
