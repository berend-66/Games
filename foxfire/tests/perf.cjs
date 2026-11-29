// Performance harness (Playwright + Chrome DevTools Protocol). Not part of run-all; run it by hand:
//   node tests/perf.cjs                       # measure this folder, print a table, write /tmp/shots/foxfire/perf/perf-<label>.json
//   node tests/perf.cjs --root /path/to/repo --label baseline   # measure another checkout (its foxfire/ folder)
//   node tests/perf.cjs --quick               # fewer seconds per scene
//   node tests/perf.cjs --shots               # also save frozen-time screenshots of every scene for a before/after diff
//   node tests/perf.cjs --diff A B            # compare two screenshot folders written by --shots (pixel statistics)
//   node tests/perf.cjs --motion              # only the motion check (Node, no browser; see motion() below)
//   options: --scenes title,map-marsh  --modes gpu  --frames-only  --seconds 3  --query perf=1
//
// What it records, per scene (title, a map in the pines, a map in the marsh, an encounter on stage, a map
// on a wide desktop window; phone scenes are 390 x 844 at devicePixelRatio 2, desktop 1440 x 900 at 2):
//   - frame:   main-thread milliseconds inside the game's requestAnimationFrame callback (avg / p95 / max)
//              and the spacing between frames, in two browser modes: "gpu" (Chromium's default headless
//              canvas; the JS cost alone, since drawing happens later in another process) and "raster"
//              (--disable-accelerated-2d-canvas, and every frame ends with a 1-pixel getImageData so the
//              frame's pixels are drawn before the clock stops: this is the cost of drawing the frame on a
//              CPU, the closest proxy we have for the GPU / raster work a real device does). In "raster"
//              mode the median ("med") and minimum are the numbers to compare: they hold up when other
//              programs are busy on the same machine, the average and the frame gaps do not; "cpu time"
//              (the thread-clock duration of each animation frame, from a trace) is steadier still.
//   - draw:    canvas calls per frame (fills, strokes, drawImage, fillRect, gradients made, Path2D made,
//              path segments rasterised, draws with shadowBlur, 'lighter' draws, text draws) and the area
//              touched by drawImage/fillRect in full-screen equivalents (an overdraw estimate)
//   - alloc:   bytes allocated per frame (sampling heap profiler, counting objects already collected)
//   - trace:   style recalcs, layouts and paints per second, GC events and time, long tasks (>50 ms)
//   - cpu:     the functions with the most self time (CPU profile)
// Headless Chromium here has no GPU, so absolute numbers are not those of a real device; compare runs made
// on the same machine with the same options.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes(name);
const ROOT = path.resolve(opt('--root', path.join(__dirname, '..', '..')));
const LABEL = opt('--label', 'current');
const QUICK = flag('--quick');
const SECS = Number(opt('--seconds', QUICK ? 1.5 : 3));
const QUERY = opt('--query', '');           // appended to the page URL, e.g. --query perf=1
const ONLY = opt('--scenes', '');            // comma-separated scene names
const MODES = opt('--modes', 'gpu,raster').split(',');
const FRAMES_ONLY = flag('--frames-only');   // skip the profilers (faster)
const OUT = '/tmp/shots/foxfire/perf/';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
// until: region, and 'map' or 'stage' (any encounter on the stage except the gate)
const SCENES = [
  { name: 'title', ctx: PHONE, title: true },
  { name: 'map-pines', ctx: PHONE, seed: 'perf-a', region: 0, want: 'map', minRow: 1 },
  { name: 'map-marsh', ctx: PHONE, seed: 'perf-a', region: 1, want: 'map', minRow: 1 },
  { name: 'stage-ruins', ctx: PHONE, seed: 'perf-a', region: 2, want: 'stage' },
  { name: 'desk-map-ridge', ctx: DESK, seed: 'perf-a', region: 3, want: 'map', minRow: 1 },
  { name: 'desk-title', ctx: DESK, title: true },
  // pictures only: a standoff right after a Flare (floating text with soft shadows), and a region banner
  { name: 'fx-standoff', ctx: PHONE, seed: 'perf-a', want: 'standoff', shotsOnly: true, fx: 'flare' },
  { name: 'fx-banner', ctx: PHONE, seed: 'perf-a', region: 0, want: 'waystone', shotsOnly: true, fx: 'banner' },
];

// Injected before the page's own scripts: wraps requestAnimationFrame to time each callback, can freeze the
// clock the callbacks see (for comparable screenshots), and can count canvas calls.
const INIT = `(() => {
  const P = window.__perf = { sync: !!window.__perfSync, on: false, frames: [], fakeT: null, counting: false, c: null, longtasks: 0 };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (P.fakeT !== null) ts = P.fakeT;
    if (P.counting) P.c.frames++;
    const t0 = performance.now(); cb(ts);
    if (P.sync) { const c = document.getElementById('scene'); if (c) c.getContext('2d').getImageData(0, 0, 1, 1); } // waits for the canvas to be drawn
    const t1 = performance.now();
    if (P.on) P.frames.push([t0, t1 - t0]);
  });
  try { new PerformanceObserver((l) => { if (P.on) P.longtasks += l.getEntries().length; }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
  // Path2D segment counts are kept from the start (paths are often built once and filled every frame);
  // the context wrappers are installed only while counting, so they cost nothing in the timing passes.
  const X = CanvasRenderingContext2D.prototype, PP = Path2D.prototype, P2 = window.Path2D;
  const segs = new WeakMap();
  const bump = (o, n) => segs.set(o, (segs.get(o) || 0) + n);
  const W8 = (m) => (m === 'arc' || m === 'ellipse' ? 8 : m === 'rect' ? 4 : 1);
  const SEG = ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'rect', 'closePath'];
  for (const m of SEG) { const f = PP[m]; PP[m] = function (a, b, c, d, e, g, h, i) { bump(this, W8(m)); return f.call(this, a, b, c, d, e, g, h, i); }; }
  const saved = {};
  const put = (m, fn) => { saved[m] = X[m]; const f = X[m]; X[m] = function (...a) { fn(this, a); return f.apply(this, a); }; };
  const shade = (ctx) => { if (ctx.shadowBlur > 0 && ctx.shadowColor !== 'rgba(0, 0, 0, 0)') P.c.shadowDraws++; if (ctx.globalCompositeOperation === 'lighter') P.c.lighter++; };
  const area = (ctx, w, h) => { if (!ctx.canvas || ctx.canvas.id !== 'scene') return; const t = ctx.getTransform(); const sw = ctx.canvas.width, sh = ctx.canvas.height; P.c.area += Math.min(Math.abs(w * t.a), sw) * Math.min(Math.abs(h * t.d), sh) / (sw * sh); };
  P.startCount = () => {
    P.c = { frames: 0, fill: 0, stroke: 0, fillRect: 0, drawImage: 0, fillText: 0, linGrad: 0, radGrad: 0, path2d: 0, segs: 0, shadowDraws: 0, lighter: 0, area: 0, setLineDash: 0 };
    for (const m of SEG) put(m, (c) => bump(c, W8(m)));
    put('beginPath', (c) => segs.set(c, 0));
    put('fill', (c, a) => { P.c.fill++; P.c.segs += a[0] instanceof P2 ? (segs.get(a[0]) || 0) : (segs.get(c) || 0); shade(c); });
    put('stroke', (c, a) => { P.c.stroke++; P.c.segs += a[0] instanceof P2 ? (segs.get(a[0]) || 0) : (segs.get(c) || 0); shade(c); });
    put('fillRect', (c, a) => { P.c.fillRect++; area(c, a[2], a[3]); shade(c); });
    put('drawImage', (c, a) => { P.c.drawImage++; const w = a.length >= 9 ? a[7] : a.length >= 5 ? a[3] : a[0].width, h = a.length >= 9 ? a[8] : a.length >= 5 ? a[4] : a[0].height; area(c, w, h); shade(c); });
    put('fillText', (c) => { P.c.fillText++; shade(c); });
    put('createLinearGradient', () => P.c.linGrad++);
    put('createRadialGradient', () => P.c.radGrad++);
    put('setLineDash', () => P.c.setLineDash++);
    window.Path2D = function (x) { P.c.path2d++; return x === undefined ? new P2() : new P2(x); }; window.Path2D.prototype = P2.prototype;
    P.counting = true;
  };
  P.stopCount = () => { P.counting = false; for (const m in saved) X[m] = saved[m]; window.Path2D = P2; };
})();`;

function serve() {
  const port = 8100 + Math.floor(Math.random() * 800);
  const proc = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  return { port, proc, base: `http://127.0.0.1:${port}/foxfire/` };
}

const stats = (xs) => {
  if (!xs.length) return { avg: 0, p95: 0, max: 0, n: 0 };
  const s = xs.slice().sort((a, b) => a - b);
  return { min: +s[0].toFixed(2), med: +s[Math.floor(s.length / 2)].toFixed(2), avg: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2), p95: +s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2), max: +s[s.length - 1].toFixed(2), n: xs.length };
};

async function openScene(browser, base, scene, extraInit = '') {
  const ctx = await browser.newContext({ ...scene.ctx });
  await ctx.addInitScript(extraInit + INIT);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', scene.name, e.message));
  await page.goto(base + (QUERY ? '?' + QUERY : ''));
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate((sc) => {
    const g = window.__game;
    g.storage.clear();
    g.setSpeed(0);
    if (sc.title) { g.toTitle(); }
    else {
      g.newRun(sc.seed, { mode: 'random', firstRun: false });
      const stage = new Set(['tale', 'standoff', 'well', 'shrine', 'spirit', 'waystone']);
      for (let i = 0; i < 600; i++) {
        const s = g.state();
        if (s.phase === 'won' || s.phase === 'lost') break;
        const inRegion = sc.region === undefined || s.region === sc.region;
        const ok = inRegion && (sc.want === 'map' ? s.phase === 'map' && s.row >= (sc.minRow || 0) : sc.want === 'stage' ? stage.has(s.phase) : s.phase === sc.want);
        if (ok) break;
        g.step('heuristic');
      }
    }
    g.setSpeed(1);
  }, scene);
  // the run state reached
  const st = await page.evaluate(() => { const s = window.__game.state(); return s ? { phase: s.phase, region: s.region, row: s.row, oil: s.oil } : { phase: 'title' }; });
  await sleep(1200); // let the sky, glow and stage settle at 1x
  return { ctx, page, st };
}

async function measureFrames(page, secs) {
  await page.evaluate(() => { window.__perf.frames = []; window.__perf.longtasks = 0; window.__perf.on = true; });
  await sleep(secs * 1000);
  return page.evaluate(() => { const P = window.__perf; P.on = false; return { frames: P.frames, longtasks: P.longtasks }; });
}

async function runMode(mode, base) {
  const args = mode === 'raster' ? ['--disable-accelerated-2d-canvas', '--disable-gpu'] : [];
  const browser = await chromium.launch({ args });
  const out = {};
  for (const scene of SCENES.filter((s) => !s.shotsOnly && (!ONLY || ONLY.split(',').includes(s.name)))) {
    const { ctx, page, st } = await openScene(browser, base, scene, mode === 'raster' ? 'window.__perfSync = true;' : '');
    const r = { state: st };
    // 1. frame timing
    const f = await measureFrames(page, SECS);
    const js = f.frames.map((x) => x[1]);
    const gaps = f.frames.slice(1).map((x, i) => x[0] - f.frames[i][0]);
    r.frameMs = stats(js);
    r.gapMs = stats(gaps);
    r.longtasks = f.longtasks;
    if (mode === 'raster') {
      // CPU time (thread clock) of each animation frame, from a trace: unlike wall time it does not grow when
      // other programs compete for the processor, so it is the steadiest number for before/after comparisons
      await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
      await sleep(SECS * 1000);
      const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents || [];
      r.cpuMs = stats(ev.filter((e) => e.name === 'FireAnimationFrame' && e.ph === 'X' && e.tdur).map((e) => e.tdur / 1000));
    }
    if (mode === 'gpu' && !FRAMES_ONLY) {
      const cdp = await ctx.newCDPSession(page);
      // 2. allocations
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      const nf0 = await page.evaluate(() => { window.__perf.frames = []; window.__perf.on = true; return 0; });
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      await sleep(SECS * 1000);
      const prof = await cdp.send('HeapProfiler.stopSampling');
      const nf = await page.evaluate(() => { window.__perf.on = false; return window.__perf.frames.length; });
      let bytes = 0; const byFn = {};
      const walk = (n) => { bytes += n.selfSize; const k = n.callFrame.functionName + ' ' + path.basename(n.callFrame.url || '') + ':' + (n.callFrame.lineNumber + 1); byFn[k] = (byFn[k] || 0) + n.selfSize; (n.children || []).forEach(walk); };
      walk(prof.profile.head);
      r.allocKBPerFrame = +(bytes / 1024 / Math.max(1, nf - nf0)).toFixed(1);
      r.allocMBPerSec = +(bytes / 1048576 / SECS).toFixed(2);
      r.allocTop = Object.entries(byFn).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / 1024 / Math.max(1, nf)).toFixed(1)}KB/f`);
      // 3. CPU profile
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
      await cdp.send('Profiler.start');
      await sleep(SECS * 1000);
      const { profile } = await cdp.send('Profiler.stop');
      const self = {}; const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      let total = 0;
      profile.samples.forEach((id, i) => { const n = byId.get(id); const k = (n.callFrame.functionName || '(anon)') + ' ' + path.basename(n.callFrame.url || '') + ':' + (n.callFrame.lineNumber + 1); self[k] = (self[k] || 0) + (dt[i] || 0); total += dt[i] || 0; });
      r.cpuTop = Object.entries(self).filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${(100 * v / total).toFixed(1)}%`);
      r.gcPct = +(100 * (self['(garbage collector) :0'] || 0) / total).toFixed(2);
      // 4. trace: style / layout / paint / GC
      await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8'] });
      await sleep(SECS * 1000);
      const buf = await browser.stopTracing();
      const ev = JSON.parse(buf.toString()).traceEvents || [];
      const count = (re) => ev.filter((e) => re.test(e.name) && (e.ph === 'X' || e.ph === 'B')).length;
      const dur = (re) => ev.filter((e) => re.test(e.name) && e.ph === 'X').reduce((a, e) => a + (e.dur || 0), 0) / 1000;
      r.trace = {
        stylePerSec: +(count(/^UpdateLayoutTree$/) / SECS).toFixed(1), layoutPerSec: +(count(/^Layout$/) / SECS).toFixed(1), paintPerSec: +(count(/^Paint$/) / SECS).toFixed(1),
        gcEvents: count(/^(MinorGC|MajorGC)$/), gcMs: +dur(/^(MinorGC|MajorGC)$/).toFixed(1), longTasks: ev.filter((e) => e.name === 'RunTask' && e.dur > 50000).length,
      };
      // 5. canvas calls per frame
      await page.evaluate(() => window.__perf.startCount());
      await sleep(1000);
      r.draw = await page.evaluate(() => { const P = window.__perf; P.stopCount(); const c = P.c; const o = {}; for (const k in c) if (k !== 'frames') o[k] = +(c[k] / Math.max(1, c.frames)).toFixed(k === 'area' ? 2 : 1); return o; });
    }
    out[scene.name] = r;
    await ctx.close();
    process.stdout.write('.');
  }
  await browser.close();
  return out;
}

// Frozen-clock screenshots: the same scene at the same instant, for a pixel diff against another checkout.
async function shots(base, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  for (const scene of SCENES) {
    const { ctx, page } = await openScene(browser, base, scene);
    // the sky eases towards its target, so it is pinned for the pictures (otherwise the moon and the colours
    // depend on how long the page had been open)
    const t = await page.evaluate(() => { const s = window.__game.state(); return s ? Math.min(0.85, s.steps / 30) : 0.32; });
    await page.evaluate((t) => window.__game.setTime(t), t);
    await sleep(300);
    if (scene.fx) { // freeze the clock, act, then show the effects 250 ms in
      await page.evaluate((fx) => {
        const g = window.__game; window.__perf.fakeT = 50000;
        const L = g.legal();
        const a = fx === 'flare' ? L.find((x) => x.act === 'flare') : L.find((x) => x.type === 'waystone' || x.type === 'rest') || L.find((x) => x.type !== 'standoff');
        if (a) { const c = { ...a }; delete c.preview; g.act(c); }
      }, scene.fx);
      await sleep(150);
      await sleep(150);
      await page.evaluate((fx) => { window.__perf.fakeT = fx === 'banner' ? 50600 : 50250; }, scene.fx);
      await sleep(250);
      await page.screenshot({ path: path.join(dir, `${scene.name}.png`) });
      await ctx.close();
      continue;
    }
    for (const T of [12345.678, 40000.5]) {
      await page.evaluate((T) => { window.__perf.fakeT = T; }, T);
      await sleep(300);
      await page.screenshot({ path: path.join(dir, `${scene.name}-${Math.round(T)}.png`) });
    }
    // half-way through a step on the map (the ridges move with the walk)
    if (scene.want === 'map') {
      await page.evaluate(() => { const g = window.__game; const a = g.decide('heuristic'); if (a && a.raw.type === 'step') g.act(a.raw); });
      // (taken quickly: an encounter's sheet opens 640 ms of real time after the step)
      await page.evaluate(() => { window.__perf.fakeT += 300; });
      await sleep(120);
      await page.screenshot({ path: path.join(dir, `${scene.name}-walk.png`) });
    }
    await ctx.close();
  }
  await browser.close();
}

async function diff(a, b) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const files = fs.readdirSync(a).filter((f) => f.endsWith('.png') && fs.existsSync(path.join(b, f)));
  const res = {};
  for (const f of files) {
    const A = 'data:image/png;base64,' + fs.readFileSync(path.join(a, f)).toString('base64');
    const B = 'data:image/png;base64,' + fs.readFileSync(path.join(b, f)).toString('base64');
    const r = await page.evaluate(async ([A, B]) => {
      const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; });
      const [ia, ib] = await Promise.all([load(A), load(B)]);
      const w = ia.width, h = ia.height;
      const get = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h).data; };
      const da = get(ia), db = get(ib);
      const out = document.createElement('canvas'); out.width = w; out.height = h; const og = out.getContext('2d'); const od = og.createImageData(w, h);
      let sum = 0, max = 0, over2 = 0, over8 = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        sum += d; if (d > max) max = d; if (d > 2) over2++; if (d > 8) over8++;
        const v = Math.min(255, d * 16); od.data[i] = v; od.data[i + 1] = v; od.data[i + 2] = v; od.data[i + 3] = 255;
      }
      og.putImageData(od, 0, 0);
      const n = w * h;
      return { meanDiff: +(sum / n).toFixed(3), maxDiff: max, pctOver2: +(100 * over2 / n).toFixed(3), pctOver8: +(100 * over8 / n).toFixed(3), img: out.toDataURL() };
    }, [A, B]);
    fs.writeFileSync(path.join(b, 'diff-' + f), Buffer.from(r.img.split(',')[1], 'base64'));
    delete r.img;
    res[f] = r;
  }
  await browser.close();
  return res;
}

function table(res) {
  const lines = [];
  for (const mode of Object.keys(res)) {
    if (mode === 'motion') { lines.push('motion (fireflies and the lantern, computed in Node)'); res.motion.forEach((l) => lines.push('  ' + l)); continue; }
    lines.push(`mode ${mode}`);
    for (const [name, r] of Object.entries(res[mode])) {
      let s = `  ${name.padEnd(15)} ${String(r.state.phase).padEnd(9)} js/frame min ${r.frameMs.min} med ${r.frameMs.med} avg ${r.frameMs.avg} p95 ${r.frameMs.p95} max ${r.frameMs.max} ms | gap avg ${r.gapMs.avg} p95 ${r.gapMs.p95} max ${r.gapMs.max} | frames ${r.frameMs.n} longtasks ${r.longtasks}`;
      if (r.cpuMs) s += `\n${' '.repeat(18)}cpu time/frame (thread clock) min ${r.cpuMs.min} med ${r.cpuMs.med} p95 ${r.cpuMs.p95} ms (n ${r.cpuMs.n})`;
      if (r.draw) s += `\n${' '.repeat(18)}alloc ${r.allocKBPerFrame} KB/frame (${r.allocMBPerSec} MB/s) gc ${r.trace.gcEvents} ev ${r.trace.gcMs} ms | style ${r.trace.stylePerSec}/s layout ${r.trace.layoutPerSec}/s paint ${r.trace.paintPerSec}/s\n${' '.repeat(18)}draw/frame ${JSON.stringify(r.draw)}\n${' '.repeat(18)}cpu top: ${r.cpuTop.slice(0, 5).join(' | ')}`;
      lines.push(s);
    }
  }
  return lines.join('\n');
}

// How motion is computed (checked in Node, no browser): the fireflies are drawn by drawFireflies() with a
// recording context. Every floating light's position is a function of the frame's timestamp alone (sums
// of sines of time), so frames that arrive unevenly (60, 120, 144 Hz, or a dropped frame) give positions
// on the same smooth path; nothing is moved by a fixed amount per frame, rounded to pixels or stepped on a
// timer. Prints the path speed and the largest move between two frames.
async function motion() {
  const scene = await import(path.join(__dirname, '..', 'src', 'ui', 'scene.js'));
  const at = (t) => { const pts = []; const g = { drawImage: (img, x, y) => pts.push([x, y]), set globalAlpha(v) {}, set globalCompositeOperation(v) {} }; scene.drawFireflies(g, 390, 844, { time: t, count: 40, lantern: { x: 0, y: 0 }, reduced: true }); return pts; }; // reduced: no blinking, so every firefly is drawn and keeps its index (same path)
  const out = [];
  for (const hz of [60, 120, 144]) {
    let t = 10, worst = 0, maxStep = 0, maxSpeed = 0; let prev = at(t);
    for (let k = 0; k < hz * 4; k++) {
      const dt = (1 / hz) * (k % 17 === 0 ? 2 : 1) * (1 + (((k * 7919) % 13) - 6) * 0.01); // a dropped frame now and then, +-6 % jitter
      t += dt;
      const cur = at(t), ref = at(t); // same time, fresh call: must be identical (no hidden per-frame state)
      for (let i = 0; i < Math.min(cur.length, prev.length); i++) {
        const step = Math.hypot(cur[i][0] - prev[i][0], cur[i][1] - prev[i][1]);
        maxStep = Math.max(maxStep, step); maxSpeed = Math.max(maxSpeed, step / dt);
        worst = Math.max(worst, Math.hypot(cur[i][0] - ref[i][0], cur[i][1] - ref[i][1]));
      }
      prev = cur;
    }
    out.push(`${hz} Hz with jitter and dropped frames: same time -> same position (max mismatch ${worst} px); fastest firefly ${maxSpeed.toFixed(0)} px/s; largest move between two frames ${maxStep.toFixed(2)} px`);
  }
  // The lantern during one step (main.js: a 600 ms eased walk of 120 px; the swing and bounce scaled by
  // walkEnv = sin(pi * walkP)), against the old on/off switch: the largest change of the lantern's speed
  // between two frames, and its speed on the first and last frames of the step. A smooth start and stop
  // shows as small numbers at both ends.
  const actors = await import(path.join(__dirname, '..', 'src', 'ui', 'actors.js'));
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
  for (const hz of [60, 120, 144]) {
    const res = {};
    for (const kind of ['switch', 'envelope']) {
      const t0 = 10.03, dur = 0.6; let prev = null, prevV = null, maxDv = 0; const vs = [];
      for (let k = -6; k <= Math.ceil(dur * hz) + 6; k++) {
        const time = t0 + k / hz, p = Math.min(1, Math.max(0, (time - t0) / dur)), walkP = ease(p);
        const walking = k > 0 && p < 1, env = walking ? Math.sin(Math.PI * walkP) : 0;
        const o = kind === 'switch' ? { time, walking, swing: walking ? Math.sin(time * 10) * 0.2 : 0 } : { time, walkEnv: env, swing: Math.sin(time * 10) * 0.2 * env };
        const q = actors.lanternPoint(100 + 120 * walkP, 400, 1, o);
        if (prev) { const v = [(q.x - prev.x) * hz / 1000, (q.y - prev.y) * hz / 1000]; vs.push(Math.hypot(...v)); if (prevV) maxDv = Math.max(maxDv, Math.hypot(v[0] - prevV[0], v[1] - prevV[1])); prevV = v; }
        prev = q;
      }
      res[kind] = `${maxDv.toFixed(3)} px/ms`;
    }
    out.push(`${hz} Hz, lantern over one step: largest change of speed between two frames ${res.envelope} (with the old on/off swing: ${res.switch})`);
  }
  return out;
}

async function main() {
  if (flag('--motion')) { (await motion()).forEach((l) => console.log(l)); return; }
  if (flag('--diff')) {
    const i = argv.indexOf('--diff');
    const r = await diff(argv[i + 1], argv[i + 2]);
    for (const [f, d] of Object.entries(r)) console.log(f.padEnd(28), JSON.stringify(d));
    return;
  }
  const srv = serve();
  await sleep(700);
  try {
    if (flag('--shots')) { await shots(srv.base, path.join(OUT, 'shots-' + LABEL)); console.log('screenshots in', path.join(OUT, 'shots-' + LABEL)); if (flag('--shots-only')) return; }
    const res = {};
    for (const m of MODES) res[m] = await runMode(m, srv.base);
    res.motion = await motion();
    console.log('\n' + table(res));
    const file = path.join(OUT, `perf-${LABEL}.json`);
    fs.writeFileSync(file, JSON.stringify(res, null, 1));
    console.log('wrote', file);
  } finally { srv.proc.kill(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
