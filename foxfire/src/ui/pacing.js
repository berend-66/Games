// Frame pacing: which animation frames are drawn, and the canvas's pixel density.
//
// 1. On a 120 or 144 Hz screen the browser asks for a frame on every refresh. When nothing on the canvas
//    moves quickly (no step, tween, effect or stage change), every second frame is skipped, so the scene is
//    drawn at 60 or 72 frames a second instead of 120 or 144. Everything on the canvas is worked out from the
//    clock, so a skipped frame changes no position; it only halves the drawing work. On a 60 Hz screen
//    (or 90 Hz) nothing is skipped. ?fps=max turns this off.
// 2. If frames keep arriving late and unevenly (a device that cannot fill the canvas in time), the canvas
//    is drawn at 1.5 pixels per CSS pixel instead of 2: a little softer, about half the pixels to fill. It
//    needs three 2-second spells in a row where over 12% of frames come at least half again later than
//    usual, so a single hitch, a steady 30 fps cap (battery saver) or a background tab never triggers it.
//    It happens at most once and holds until the page is reloaded. ?dpr=2 (or any number) fixes the
//    density and turns this off; it is also off in automated browsers, unless ?adapt=1.
const Q = typeof location !== 'undefined' ? location.search : '';
const dprQ = Number((Q.match(/[?&]dpr=([\d.]+)/) || [])[1]) || 0;
const FPS_MAX = /[?&]fps=max(&|$)/.test(Q);
const ADAPT = !dprQ && (/[?&]adapt=1(&|$)/.test(Q) || !(typeof navigator !== 'undefined' && navigator.webdriver));

export const pacing = {
  dprCap: dprQ || 2, // the most device pixels per CSS pixel the canvas uses
  adapted: false, // true once the density was lowered
  adaptive: ADAPT,
  interval: 16.7, // the screen's frame interval, measured (ms)
  div: 1, // when still, one frame in `div` is drawn
};

// the gaps between animation frames (all of them, drawn or skipped)
const NG = 32, gaps = new Float64Array(NG), sorted = new Float64Array(NG);
let lastTs = 0, ng = 0, phase = 0;
// the late-frame check
const NW = 512, win = new Float64Array(NW);
let nw = 0, winStart = 0, badSpells = 0, quietUntil = 0;

function median(src, n, dst) {
  for (let i = 0; i < n; i++) dst[i] = src[i];
  const v = dst.subarray(0, n).sort();
  return v[n >> 1];
}

// Called on every animation frame; returns false when this frame need not be drawn. `still` is true when
// nothing on the canvas moves quickly. `onDensity` is called when the pixel density is lowered.
export function paceFrame(now, still, onDensity) {
  const gap = now - lastTs;
  lastTs = now;
  if (gap > 0 && gap < 250) {
    gaps[ng++ % NG] = gap;
    if (ng % NG === 0) {
      pacing.interval = median(gaps, NG, sorted);
      pacing.div = FPS_MAX ? 1 : Math.max(1, Math.floor(16.7 / pacing.interval + 0.1));
    }
    if (pacing.adaptive && !pacing.adapted) checkLate(now, gap, onDensity);
  } else { winStart = now; nw = 0; } // the first frame, or back from a background tab: start the spell again
  if (!still || pacing.div === 1) { phase = 0; return true; }
  if (++phase >= pacing.div) { phase = 0; return true; }
  return false;
}

// After a resize the first seconds are not judged (caches are rebuilt then).
export function paceQuiet(now, ms = 3000) { quietUntil = now + ms; nw = 0; winStart = now; badSpells = 0; }

function checkLate(now, gap, onDensity) {
  if (now < quietUntil) { nw = 0; winStart = now; return; }
  if (nw < NW) win[nw++] = gap;
  if (now - winStart < 2000) return;
  let bad = false;
  if (nw >= 30) {
    const v = win.subarray(0, nw).sort();
    const usual = v[Math.floor(nw * 0.25)];
    let late = 0;
    for (let i = 0; i < nw; i++) if (v[i] > usual * 1.5 && v[i] > usual + 6) late++;
    bad = late > nw * 0.12;
  }
  badSpells = bad ? badSpells + 1 : 0;
  nw = 0; winStart = now;
  if (badSpells >= 3) {
    badSpells = 0;
    const dev = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    if (Math.min(pacing.dprCap, dev) > 1.5) {
      pacing.dprCap = 1.5; pacing.adapted = true;
      onDensity();
    } else pacing.adapted = true; // nothing to lower: stop checking
  }
}
