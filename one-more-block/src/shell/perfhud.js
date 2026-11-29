// Opt-in performance overlay: add ?perf=1 to the address. main.js only creates it when the flag is
// present, so with the flag off nothing here runs (the frame loop checks one null reference).
// Shows the frame time (average, 95th percentile and worst over the last 2 s), the JS time of the
// frame callback, draw calls and triangles, the drawing-buffer size, quality and render scale.
export function makePerfHud(view) {
  const el = document.createElement('div');
  el.id = 'perfHud';
  el.setAttribute('aria-hidden', 'true');
  // Top left, under the height readout: clear of the crosshair and beat ring, also on a phone.
  el.style.cssText = 'position:fixed;left:max(18px,env(safe-area-inset-left));top:calc(84px * var(--hud-scale, 1) + env(safe-area-inset-top));z-index:40;pointer-events:none;font:10px/1.35 ui-monospace,Menlo,Consolas,monospace;'
    + 'color:#d8f6ff;background:rgba(0,0,0,0.6);padding:6px 8px;border-radius:6px;white-space:pre;';
  document.body.appendChild(el);
  const N = 512;
  const ft = new Float32Array(N), js = new Float32Array(N), at = new Float64Array(N);
  let n = 0, head = 0, lastDraw = 0;
  const sorted = [];
  return {
    // dtMs: time since the previous frame, jsMs: time spent in the frame callback, now: rAF time
    frame(dtMs, jsMs, now) {
      ft[head] = dtMs; js[head] = jsMs; at[head] = now; head = (head + 1) % N; if (n < N) n++;
      if (now - lastDraw < 250) return;                // the text changes 4 times a second, not every frame
      lastDraw = now;
      sorted.length = 0;
      let sum = 0, jsSum = 0, worst = 0, k = 0;
      for (let i = 0; i < n; i++) {
        const j = (head - 1 - i + N) % N;
        if (now - at[j] > 2000) break;
        sorted.push(ft[j]); sum += ft[j]; jsSum += js[j]; if (ft[j] > worst) worst = ft[j]; k++;
      }
      if (!k) return;
      sorted.sort((a, b) => a - b);
      const p95 = sorted[Math.min(k - 1, Math.floor(0.95 * k))];
      const r = view.renderer, gl = r && r.getContext();
      const size = gl ? `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}` : '-';
      el.textContent = `frame ms avg ${(sum / k).toFixed(1)} p95 ${p95.toFixed(1)} worst ${worst.toFixed(1)}\n`
        + `${(1000 * k / Math.max(1, sum)).toFixed(0)} fps (2 s)  JS ${(jsSum / k).toFixed(2)} ms\n`
        + `draws ${view.drawCalls}  tris ${(view.triangles / 1000).toFixed(1)}k\n`
        + `${size} ${view.quality}${view.antialias ? ' MSAA' : ''} scale ${view.scale.toFixed(2)}`;
    },
  };
}
