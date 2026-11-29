// ?perf=1: a small readout of frame times, so a player can report numbers from their own device.
// Off by default; when off, the frame loop only tests `perf.on` (a constant) and nothing else runs.
import { layerStats } from './scene.js';
import { pacing } from './pacing.js';

const on = typeof location !== 'undefined' && /[?&]perf=1(&|$)/.test(location.search);
const N = 1024; // ring buffer of recent frames (over 2 s even at 240 Hz)
const at = new Float64Array(N), cost = new Float64Array(N);
let n = 0, start = 0, last = 0, el = null, shownAt = 0, repaintsAt = 0, repaintsWas = 0;

function pct(xs, p) { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; }
const f1 = (x) => x.toFixed(1);

function show(now, canvas) {
  if (!el) {
    el = document.createElement('div');
    el.id = 'perf';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99;pointer-events:none;font:10px/1.3 ui-monospace,Menlo,Consolas,monospace;color:#d8ffd0;background:rgba(0,0,0,0.72);padding:4px 6px;border-radius:6px;white-space:pre';
    document.body.appendChild(el);
  }
  const gaps = [], js = [];
  for (let k = 1; k < Math.min(n, N); k++) {
    const i = (n - k) % N, j = (n - k - 1 + N) % N;
    if (now - at[i] > 2000) break;
    gaps.push(at[i] - at[j]); js.push(cost[i]);
  }
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const reps = layerStats.repaints - repaintsWas; repaintsWas = layerStats.repaints;
  const secs = Math.max(0.001, (now - repaintsAt) / 1000); repaintsAt = now;
  el.textContent =
    `frame  avg ${f1(avg(gaps))}  p95 ${f1(pct(gaps, 0.95))}  worst ${f1(gaps.length ? Math.max(...gaps) : 0)} ms  (${Math.round(1000 / Math.max(1, avg(gaps)))} fps)\n` +
    `script avg ${f1(avg(js))}  p95 ${f1(pct(js, 0.95))}  worst ${f1(js.length ? Math.max(...js) : 0)} ms\n` +
    `canvas ${canvas.width}x${canvas.height} (x${f1(canvas.width / Math.max(1, window.innerWidth))} of x${f1(window.devicePixelRatio || 1)}${pacing.adapted ? ', lowered' : ''})  ridge repaints ${f1(reps / secs)}/s\n` +
    `screen ~${Math.round(1000 / pacing.interval)} Hz${pacing.div > 1 ? `, still scenes drawn every ${pacing.div} refreshes` : ''}  (2D canvas: no draw calls to count)`;
}

export const perf = {
  on,
  begin(now) { last = now; start = performance.now(); },
  end(ctx) {
    const i = n % N;
    at[i] = last; cost[i] = performance.now() - start; n++;
    if (last - shownAt > 500) { shownAt = last; show(last, ctx.canvas); }
  },
};
