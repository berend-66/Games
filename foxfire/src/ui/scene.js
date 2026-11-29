// The night forest: sky, stars, moon, ridges, mist, region dressing, fireflies, darkness vignette (DESIGN 8.2).
import { generator, xmur3 } from '../rules/rng.js';

const KEYS = [
  [0.0, ['#2a2550', '#7a4a78', '#f2a65a']],
  [0.18, ['#141a3a', '#2b2f5e', '#5a4a78']],
  [0.5, ['#070b1a', '#0d1530', '#16233f']],
  [0.85, ['#0f1d38', '#28466a', '#5e7f8e']],
  [1.0, ['#5f8fb5', '#f3b79a', '#ffe2a8']],
];
const RIDGE = ['#1b2a4a', '#142038', '#0d1628', '#070c18'];
// Each region's own cast at night (pines green-blue, marsh teal, ruins violet, ridge cold blue, paling silver),
// mixed into the ridges more strongly in the deep middle of the night, when the sky alone cannot tell them apart.
const REGION_CAST = [[52, 84, 74], [44, 92, 96], [84, 70, 108], [70, 96, 140], [128, 138, 150]];
const RIDGE_RGB = ['#1b2a4a', '#142038', '#0d1628', '#070c18'].map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, p) => a.map((v, i) => Math.round(v + (b[i] - v) * p));
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function skyColors(t) {
  t = clamp(t, 0, 1);
  for (let i = 0; i < KEYS.length - 1; i++) {
    const [t0, c0] = KEYS[i], [t1, c1] = KEYS[i + 1];
    if (t <= t1) { const p = (t - t0) / (t1 - t0); return c0.map((c, j) => mix(hex(c), hex(c1[j]), p)); }
  }
  return KEYS[KEYS.length - 1][1].map(hex);
}

function makeSprite(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}
export const sprites = {};
export function initSprites() {
  skyStrip = document.createElement('canvas');
  sprites.lantern = makeSprite(256, [[0, 'rgba(255,243,196,0.9)'], [0.12, 'rgba(255,182,72,0.55)'], [0.45, 'rgba(224,112,42,0.16)'], [1, 'rgba(224,112,42,0)']]);
  sprites.fox = makeSprite(128, [[0, 'rgba(125,255,176,0.9)'], [0.3, 'rgba(47,191,138,0.4)'], [1, 'rgba(47,191,138,0)']]);
  sprites.fly = makeSprite(32, [[0, 'rgba(236,255,190,1)'], [0.3, 'rgba(216,255,154,0.5)'], [1, 'rgba(216,255,154,0)']]);
  sprites.mist = makeSprite(256, [[0, 'rgba(200,210,235,1)'], [1, 'rgba(200,210,235,0)']]);
  sprites.white = makeSprite(128, [[0, 'rgba(255,255,255,0.9)'], [0.35, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]);
  sprites.moon = makeSprite(256, [[0, 'rgba(230,236,255,0.5)'], [0.25, 'rgba(200,210,255,0.15)'], [1, 'rgba(200,210,255,0)']]);
  sprites.sun = makeSprite(256, [[0, 'rgba(255,240,200,0.95)'], [0.3, 'rgba(255,200,140,0.45)'], [1, 'rgba(255,180,120,0)']]);
}
// Tinted glow sprites, cached per colour.
const hueCache = {};
export function hueSprite(color) {
  if (!hueCache[color]) {
    const c = hex(color);
    hueCache[color] = makeSprite(128, [[0, css(c, 0.85)], [0.3, css(c, 0.32)], [1, css(c, 0)]]);
  }
  return hueCache[color];
}

const STARS = (() => {
  const r = generator(xmur3('foxfire-stars'));
  const s = [];
  for (let i = 0; i < 140; i++) s.push({ x: r(), y: r() * 0.62, size: 0.5 + r() * 1.1, ph: r() * 6.28, sp: 0.6 + r() * 1.8 });
  for (let i = 0; i < 60; i++) { const u = r(); s.push({ x: u, y: 0.05 + u * 0.35 + (r() - 0.5) * 0.06, size: 0.4 + r() * 0.5, ph: r() * 6.28, sp: 1 + r(), band: 1 }); }
  return s;
})();

// --- ridge geometry, cached per (region, W, H) ---
let geoKey = '', geo = null;
function ridgeLine(r, W, base, amp, step = 8) {
  const a = [r() * 6, r() * 6, r() * 6], f = [1.3 + r(), 3 + r() * 2, 7 + r() * 4];
  const pts = [];
  for (let x = -60; x <= W + 60; x += step) {
    const u = x / Math.max(W, 400);
    const y = base - amp * (0.55 * Math.sin(u * f[0] * 3.14 + a[0]) + 0.3 * Math.sin(u * f[1] * 3.14 + a[1]) + 0.15 * Math.sin(u * f[2] * 3.14 + a[2]));
    pts.push([x, y]);
  }
  return pts;
}
function yAt(pts, x) {
  const i = clamp(Math.floor((x + 60) / 8), 0, pts.length - 2);
  const p = (x - pts[i][0]) / 8;
  return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * p;
}
function pine(path, x, y, h) {
  const w = h * 0.42;
  path.rect(x - 1, y - h * 0.18, 2, h * 0.2);
  for (let k = 0; k < 3; k++) {
    const top = y - h + k * h * 0.26, bot = y - h * 0.42 + k * h * 0.2, ww = w * (0.55 + k * 0.28);
    path.moveTo(x, top); path.lineTo(x + ww / 2, bot); path.lineTo(x - ww / 2, bot); path.closePath();
  }
}
function buildGeo(region, W, H) {
  const r = generator(xmur3('ridges:' + region));
  const ridge = region === 3;
  const bases = ridge ? [0.6, 0.7, 0.8, 0.9] : [0.42, 0.53, 0.65, 0.8];
  const amps = ridge ? [70, 40, 26, 18] : [34, 26, 20, 14];
  const layers = [];
  for (let L = 0; L < 4; L++) {
    const pts = ridgeLine(r, W, bases[L] * H, amps[L] * (H / 800));
    const p = new Path2D();
    p.moveTo(pts[0][0], H + 10);
    for (const [x, y] of pts) p.lineTo(x, y);
    p.lineTo(pts[pts.length - 1][0], H + 10); p.closePath();
    const pale = new Path2D(), notch = new Path2D(), leaves = new Path2D();
    const sc = H / 820;
    // trees per region and layer
    if (L >= 1) {
      const density = region === 0 ? 1.0 : region === 1 ? 0.35 : region === 2 ? 0.45 : region === 3 ? 0.12 : 0.5;
      const spacing = (L === 1 ? 14 : L === 2 ? 22 : 34) / density;
      for (let x = -40; x < W + 40; x += spacing * (0.6 + r() * 0.8)) {
        const h = (30 + L * 18 + r() * 25) * sc;
        const y = yAt(pts, x) + 4;
        if (region === 4 && L >= 1 && r() < 0.6) { // birch: a tapering white trunk, dark notches, thin branches, a little crown
          const tw = 1.5 + L * 1.2, th = h * (1.3 + r() * 0.4), lean = (r() - 0.5) * 0.08 * th;
          pale.moveTo(x - tw / 2, y); pale.lineTo(x - tw * 0.2 + lean, y - th); pale.lineTo(x + tw * 0.2 + lean, y - th); pale.lineTo(x + tw / 2, y); pale.closePath();
          for (let k = 0; k < 6; k++) { const f = 0.12 + 0.14 * k + r() * 0.05; notch.rect(x - tw / 2 + lean * f + (k % 2 ? tw * 0.3 : 0), y - th * f, tw * (0.35 + r() * 0.4), 1.2 + r()); }
          for (let k = 0; k < 4; k++) {
            const f = 0.55 + k * 0.1 + r() * 0.05, bx = x + lean * f, by = y - th * f, dir = k % 2 ? 1 : -1, len = th * (0.12 + r() * 0.1);
            pale.moveTo(bx, by); pale.lineTo(bx + dir * len, by - len * 0.7); pale.lineTo(bx + dir * len, by - len * 0.7 - 1); pale.lineTo(bx, by - 1.6); pale.closePath();
            leaves.ellipse(bx + dir * len, by - len * 0.75, len * 0.45, len * 0.28, dir * 0.4, 0, 6.29);
          }
        } else if (region === 3 && L >= 2) { // wind-bent tree
          p.moveTo(x - 2, y); p.quadraticCurveTo(x + h * 0.1, y - h * 0.5, x + h * 0.45, y - h * 0.85);
          p.lineTo(x + h * 0.5, y - h * 0.8); p.quadraticCurveTo(x + h * 0.15, y - h * 0.45, x + 2.5, y); p.closePath();
          for (let k = 0; k < 3; k++) { const fx = x + h * (0.18 + k * 0.13), fy = y - h * (0.55 + k * 0.12); p.moveTo(fx - h * 0.05, fy); p.lineTo(fx + h * 0.32, fy - h * 0.06); p.lineTo(fx + h * 0.2, fy + h * 0.06); p.closePath(); }
        } else if (region === 1 && L >= 2 && r() < 0.35) { // dead leaning tree
          p.moveTo(x - 2, y); p.lineTo(x + h * 0.25, y - h); p.lineTo(x + h * 0.25 + 3, y - h); p.lineTo(x + 3, y); p.closePath();
          p.rect(x + h * 0.12, y - h * 0.6, h * 0.3, 2);
        } else pine(p, x, y, h);
      }
    }
    // region dressing on the two nearest layers
    if (L >= 2) {
      const y0 = (x) => yAt(pts, x) + 6;
      if (region === 0) for (let i = 0; i < 4; i++) { const x = r() * W; p.rect(x, y0(x) - 8 * sc, 10 * sc, 9 * sc); }
      if (region === 1) for (let x = -20; x < W + 20; x += 5 + r() * 9) { const h = (14 + r() * 26) * sc; const y = y0(x) + 8; p.rect(x, y - h, 1.4, h); p.ellipse(x + 0.7, y - h, 1.6, 4.5, 0, 0, 6.29); }
      if (region === 2) for (let i = 0; i < (L === 2 ? 3 : 2); i++) {
        const x = (0.1 + r() * 0.8) * W, y = y0(x), h = (50 + r() * 40) * sc, w = (36 + r() * 24) * sc;
        if (r() < 0.55) { // broken arch
          p.moveTo(x - w / 2, y); p.lineTo(x - w / 2, y - h); p.arc(x, y - h, w / 2, Math.PI, Math.PI * (1.4 + r() * 0.5));
          p.lineTo(x + w * 0.1, y - h); p.arc(x, y - h, w * 0.3, Math.PI * 1.9, Math.PI, true); p.lineTo(x - w * 0.3, y); p.closePath();
          p.rect(x + w * 0.3, y - h * (0.4 + r() * 0.5), w * 0.2, h);
        } else { p.rect(x, y - h, 10 * sc, h); p.rect(x - 3, y - h - 4, 16 * sc, 5); }
        if (i === 0 && L === 3) for (let k = 0; k < 4; k++) p.rect(x + w + k * 9 * sc, y - (k + 1) * 6 * sc, 9 * sc, (k + 1) * 6 * sc);
      }
      if (region === 3) for (let i = 0; i < 5; i++) { const x = r() * W, y = y0(x); p.moveTo(x, y); p.lineTo(x + 10, y - 14 * sc); p.lineTo(x + 34 * sc, y - 16 * sc); p.lineTo(x + 44 * sc, y); p.closePath(); }
    }
    const rim = new Path2D();
    pts.forEach(([x, y], i) => (i ? rim.lineTo(x, y) : rim.moveTo(x, y)));
    // the highest point anything on this layer can reach: its ridge line less the tallest tree or ruin
    // (layer 0 has no trees; birches stand up to twice a tree's height; ruins reach 120 * sc)
    const tall = L === 0 ? 4 : Math.max((region === 4 ? 2 : 1.05) * (55 + 18 * L) * sc, L >= 2 ? 130 * sc : 0) + 8;
    const top = Math.min(...pts.map((q) => q[1])) - tall;
    layers.push({ path: p, pale, notch, leaves, pts, rim, top, lineBottom: Math.max(...pts.map((q) => q[1])) });
  }
  // a layer is hidden below the lowest point of the next layer's ridge line (that layer is opaque there)
  for (let L = 0; L < 4; L++) {
    const lay = layers[L];
    if (L >= 1) lay.top = Math.min(lay.top, yAt(layers[L - 1].pts, W * 0.5) + 6 - 30 - 2); // its band of mist
    lay.bottom = L < 3 ? layers[L + 1].lineBottom + 16 : H;
  }
  const water = region === 1 ? { y: bases[2] * H + 18 * (H / 800), h: 26 * (H / 800) } : null;
  if (water) layers[2].bottom = Math.max(layers[2].bottom, water.y + water.h + 2);
  const frost = [];
  if (region === 4) for (let i = 0; i < 90; i++) frost.push([r() * W, (0.82 + r() * 0.18) * H]);
  return { layers, water, frost };
}

const FLIES = (() => { const r = generator(xmur3('flies')); return Array.from({ length: 40 }, () => ({ a: r() * 6.28, b: r() * 6.28, fx: 0.05 + r() * 0.08, fy: 0.04 + r() * 0.07, x: r(), y: 0.35 + r() * 0.6, per: 2 + r() * 2, ph: r() * 4 })); })();

// Alphas that drift with the night are rounded to the 1/255 steps a canvas stores anyway, so a layer's
// bitmap is repainted a handful of times while the sky changes after a step, not on every frame.
const q255 = (a) => (Math.round(clamp(a, 0, 1) * 255) / 255).toFixed(4);
// Everything a ridge layer's look depends on, as strings: the bitmap is reused while they stay the same.
function layerStyle(L, o, c, hor, mid, night, cast, mp) {
  const st = { fill: css(c), band: null, rim: null, birch: null, water: null };
  if (L >= 1 && L <= 2 && !o.noMist) {
    const ma = 0.05 + 0.08 * night;
    st.band = [css([180, 195, 225], 0), `rgba(${mix([180, 195, 225], cast, 0.25).join(',')},${q255(ma)})`, css([180, 195, 225], 0)];
  }
  if (L < 3) st.rim = `rgba(${mix([200, 215, 245], cast, 0.3).join(',')},${q255((0.1 + 0.22 * night) * (1 - L * 0.28) * (mp > 0 && mp < 1 ? 1 : 0.5))})`;
  if (o.region === 4) st.birch = [css(mix(mix([150, 160, 150], hor, 0.3), RIDGE_RGB[L], 0.5 - L * 0.1), 0.55), css(mix(mix([214, 218, 224], hor, 0.2), RIDGE_RGB[L], 0.5 - L * 0.12), 0.92), css(RIDGE_RGB[3], 0.85)];
  if (L === 2 && geo.water) st.water = [css(mix(hor, [10, 16, 30], 0.35), 0.9), css(mix(mid, [6, 10, 20], 0.6), 0.95)];
  st.key = [st.fill, st.band, st.rim, st.birch, st.water].join('|');
  return st;
}
// One ridge layer in layer coordinates (the caller applies the parallax offset): the band of mist in the
// hollow in front of it, the ridge and its trees, the moonlit rim, birches on the Paling, the marsh water.
function paintLayer(g, L, st, W) {
  const lay = geo.layers[L];
  if (st.band) {
    const y = yAt(geo.layers[L - 1].pts, W * 0.5) + 6;
    const mg = g.createLinearGradient(0, y - 30, 0, y + 30);
    mg.addColorStop(0, st.band[0]); mg.addColorStop(0.5, st.band[1]); mg.addColorStop(1, st.band[2]);
    g.fillStyle = mg; g.fillRect(-40, y - 30, W + 80, 60);
  }
  g.fillStyle = st.fill;
  g.fill(lay.path);
  if (st.rim) { g.strokeStyle = st.rim; g.lineWidth = 1.2; g.stroke(lay.rim); }
  if (st.birch) {
    g.fillStyle = st.birch[0]; g.fill(lay.leaves);
    g.fillStyle = st.birch[1]; g.fill(lay.pale);
    g.fillStyle = st.birch[2]; g.fill(lay.notch);
  }
  if (st.water) {
    const w = geo.water;
    const wg = g.createLinearGradient(0, w.y, 0, w.y + w.h);
    wg.addColorStop(0, st.water[0]); wg.addColorStop(1, st.water[1]);
    g.fillStyle = wg; g.fillRect(-40, w.y, W + 80, w.h);
  }
}
// The bitmap of one layer covers x from -PAD to W+PAD (room for the parallax offset) and only the rows the
// layer can show: from its highest tree or ruin down to where the next, opaque layer covers it.
// At rest the bitmap is painted with the same sub-pixel offset the layer sits at, then copied to whole
// device pixels, so it is the same picture as drawing the paths directly. While walking it is copied at
// the moving sub-pixel offset instead of being repainted.
const PAD = 44;
let skyKey = '', skyStrip = null;
const layerCache = [];
export const layerStats = { repaints: 0 };
// A repaint refills paths of up to 5,000 segments, so repaints that only follow the sky's colour are spread
// out: none while walking (the bitmaps slide at sub-pixel offsets then and the colours drift by a level or
// two at most), and at rest at most one every REPAINT_GAP seconds or REPAINT_FRAMES frames, whichever comes
// first (the frame count keeps a frozen clock from stalling them). The sky eases for a second or so after a
// step, so this is about 15 repaints a second instead of one on every frame. A new screen size, pixel
// density or region repaints every layer at once.
const REPAINT_GAP = 0.066, REPAINT_FRAMES = 8;
let frameNo = 0, lastRepaintAt = -Infinity, lastRepaintFrame = -Infinity;
function pickRepaint(layers, W, H, dpr, atRest, now) {
  frameNo++;
  const box = geoKey + ':' + dpr;
  let pick = -1, oldest = Infinity;
  for (let L = 0; L < 4; L++) {
    const lc = layerCache[L], { dx, st } = layers[L];
    const devDx = dx * dpr, fb = devDx - Math.floor(devDx);
    if (!lc || lc.box !== box) { layerBitmap(L, st, W, H, dpr, fb, box); continue; } // nothing to show yet
    const fresh = lc.key === st.key && (!atRest || lc.fb === fb);
    if (fresh) { lc.staleSince = 0; continue; }
    if (!lc.staleSince) lc.staleSince = frameNo;
    if (lc.staleSince < oldest) { oldest = lc.staleSince; pick = L; }
  }
  if (pick < 0 || !atRest) return;
  if (!(now - lastRepaintAt >= REPAINT_GAP || now < lastRepaintAt || frameNo - lastRepaintFrame >= REPAINT_FRAMES)) return;
  lastRepaintAt = now; lastRepaintFrame = frameNo;
  const { dx, st } = layers[pick];
  const devDx = dx * dpr;
  layerBitmap(pick, st, W, H, dpr, devDx - Math.floor(devDx), box);
}
function layerBitmap(L, st, W, H, dpr, fb, box) {
  const lay = geo.layers[L];
  const padD = Math.ceil(PAD * dpr);
  let lc = layerCache[L];
  if (!lc || lc.box !== box) {
    const topD = Math.max(0, Math.floor(lay.top * dpr)), botD = Math.min(Math.ceil(H * dpr), Math.ceil(lay.bottom * dpr));
    const canvas = (lc && lc.canvas) || document.createElement('canvas');
    canvas.width = Math.ceil((W + 2 * PAD) * dpr) + 2; canvas.height = Math.max(1, botD - topD);
    lc = layerCache[L] = { canvas, g: canvas.getContext('2d'), box, topD, padD, key: null, fb: 0, staleSince: 0 };
  }
  const g = lc.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, lc.canvas.width, lc.canvas.height);
  g.setTransform(dpr, 0, 0, dpr, padD + fb, -lc.topD);
  paintLayer(g, L, st, W);
  lc.key = st.key; lc.fb = fb; lc.staleSince = 0;
  layerStats.repaints++;
  return lc;
}

export function drawBack(ctx, W, H, o) {
  const [top, mid, hor] = skyColors(o.t);
  if (o.live) {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.6);
    g.addColorStop(0, css(top)); g.addColorStop(0.5, css(mid)); g.addColorStop(1, css(hor));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else {
    // The sky gradient only changes from top to bottom, so it is painted into a strip one pixel wide and
    // stretched across the screen: the same picture, for a fraction of the work of filling a gradient.
    const d = o.dpr || 1, wD = Math.round(W * d), hD = Math.round(H * d);
    const k = css(top) + css(mid) + css(hor) + ':' + H + ':' + d;
    if (k !== skyKey) {
      skyKey = k;
      skyStrip.width = 1; skyStrip.height = hD;
      const sg = skyStrip.getContext('2d');
      sg.setTransform(d, 0, 0, d, 0, 0);
      const g = sg.createLinearGradient(0, 0, 0, H * 0.6);
      g.addColorStop(0, css(top)); g.addColorStop(0.5, css(mid)); g.addColorStop(1, css(hor));
      sg.fillStyle = g; sg.fillRect(0, 0, W, H);
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(skyStrip, 0, 0, wD, hD);
    ctx.restore();
  }
  const time = o.time;
  // stars
  const sa = clamp(0.9 - Math.abs(o.t - 0.5) * 1.9, 0, 1);
  if (sa > 0.01) {
    ctx.fillStyle = '#f4f2ff';
    for (const s of STARS) {
      const tw = o.reduced ? 0.85 : 0.65 + 0.35 * Math.sin(time * s.sp + s.ph);
      ctx.globalAlpha = sa * tw * (s.band ? 0.45 : 1);
      ctx.fillRect(s.x * W, s.y * H, s.size, s.size);
    }
    ctx.globalAlpha = 1;
  }
  // moon
  const mp = (o.t - 0.1) / 0.8;
  if (mp > -0.08 && mp < 1.08) {
    let mx = W * (0.1 + 0.8 * clamp(mp, 0, 1)), my = H * (0.24 - 0.15 * Math.sin(Math.PI * clamp(mp, 0, 1))) + (mp > 0.85 ? (mp - 0.85) * H * 0.9 : 0);
    if (o.moonTop) my = Math.max(my, o.moonTop + 26); // keep the moon's arc below the HUD and notices
    if (o.moonPos) { mx = o.moonPos.x; my = o.moonPos.y; }
    const ma = clamp(Math.min(mp + 0.08, 1.08 - mp) * 6, 0, 1) * (o.t > 0.9 ? clamp((1 - o.t) * 8, 0.2, 1) : 1);
    ctx.globalAlpha = ma;
    ctx.drawImage(sprites.moon, mx - 90, my - 90, 180, 180);
    ctx.fillStyle = '#eef0ff'; ctx.beginPath(); ctx.arc(mx, my, 22, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(160,170,200,0.45)';
    for (const [dx, dy, rr] of [[-7, -5, 5], [6, 4, 4], [-2, 9, 3]]) { ctx.beginPath(); ctx.arc(mx + dx, my + dy, rr, 0, 6.29); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  if (o.t > 0.9) {
    const a = clamp((o.t - 0.9) * 10, 0, 1);
    ctx.globalAlpha = a; ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(sprites.sun, W / 2 - H * 0.5, H * 0.55 - H * 0.35, H, H * 0.7);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  if (o.sunUp > 0) { // the win: a sun disc rising behind the ridges, long warm light
    const u = o.sunUp, sy = H * (0.44 - 0.24 * u), sx = W / 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6 * u; ctx.drawImage(sprites.sun, sx - H * 0.6, sy - H * 0.45, H * 1.2, H * 0.9);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.min(1, u * 1.5); ctx.fillStyle = '#fff1cf'; ctx.beginPath(); ctx.arc(sx, sy, Math.min(W, H) * 0.07, 0, 6.29); ctx.fill();
    ctx.globalAlpha = 0.18 * u; ctx.fillStyle = '#ffd59a';
    for (let k = -4; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + k * W * 0.2 - W * 0.05, H); ctx.lineTo(sx + k * W * 0.2 + W * 0.05, H); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  // ridges: each layer is painted once into its own bitmap (see paintLayer) and copied to the screen every
  // frame; it is repainted only when its colours, the screen size or its resting offset change.
  const key = o.region + ':' + W + ':' + H;
  if (key !== geoKey) { geo = buildGeo(o.region, W, H); geoKey = key; }
  const par = [0, 4, 9, 16];
  const night = clamp(1 - Math.abs(o.t - 0.5) * 2.6, 0, 1); // 1 in the deep middle of the night
  const cast = REGION_CAST[o.region] || REGION_CAST[0];
  const dpr = o.dpr || 1;
  const layers = [];
  for (let L = 0; L < 4; L++) {
    let c = mix(RIDGE_RGB[L], hor, 0.3 - L * 0.06);
    // lift the far ridges at night and tint them by region, so layers and regions read apart
    c = mix(c, cast, night * [0.42, 0.3, 0.2, 0.1][L]);
    layers.push({ dx: (o.parallax || 0) * par[L], st: layerStyle(L, o, c, hor, mid, night, cast, mp) });
  }
  // While the sky changes after a step, the layers' colours move by one step of 8-bit colour at a time;
  // out-of-date layers are repainted one at a time (the one waiting longest first, see pickRepaint), the
  // others show their bitmap a colour step behind for a moment.
  if (!o.live) pickRepaint(layers, W, H, dpr, !o.moving, time);
  for (let L = 0; L < 4; L++) {
    const { dx, st } = layers[L];
    if (o.live) { // draw straight to the screen (the old way; ?live=1, for checking the two look alike)
      ctx.save(); ctx.translate(dx, 0); paintLayer(ctx, L, st, W); ctx.restore();
    } else {
      const lc = layerCache[L];
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(lc.canvas, dx * dpr - lc.fb - lc.padD, lc.topD);
      ctx.restore();
    }
    // moonlight glinting on the marsh water moves, so it is drawn live on top of the layer's bitmap
    if (L === 2 && geo.water && mp > 0 && mp < 1) {
      const w = geo.water;
      ctx.save(); ctx.translate(dx, 0);
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#dfe6ff'; const mx = W * (0.1 + 0.8 * mp); for (let k = 0; k < 6; k++) ctx.fillRect(mx - 12 + Math.sin(time * 2 + k) * 3, w.y + 3 + k * 4, 24 - k * 3, 1.5); ctx.globalAlpha = 1;
      ctx.restore();
    }
  }
  if (geo.frost.length) {
    ctx.fillStyle = 'rgba(220,235,255,0.5)';
    for (const [x, y] of geo.frost) ctx.fillRect(x, y, 1.2, 1.2);
  }
  // mist
  if (!o.noMist) {
    for (let i = 0; i < 5; i++) {
      const speed = 4 + i * 1.5;
      const w = W * (0.7 + i * 0.12), h = H * 0.09;
      let x = ((o.reduced ? 0 : time * speed) + i * W * 0.37) % (W + w) - w;
      const y = H * (0.5 + i * 0.09);
      ctx.globalAlpha = 0.07 + 0.016 * i;
      ctx.drawImage(sprites.mist, x, y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }
}

export function drawVignette(ctx, W, H, o) {
  const { x, y } = o.lantern;
  const r = o.radius * (o.reduced ? 1 : 1 + 0.03 * Math.sin(o.time * 11) * Math.sin(o.time * 3.7));
  const a = o.alpha ?? 0.55;
  const edge = `rgba(3,5,10,${a})`;
  if (o.live) { // the plain version (kept for the equivalence check, ?live=1)
    const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
    g.addColorStop(0, 'rgba(3,5,10,0)');
    g.addColorStop(0.45, 'rgba(3,5,10,0)');
    g.addColorStop(0.8, `rgba(3,5,10,${a * 0.6})`);
    g.addColorStop(1, edge);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); return;
  }
  // The same picture for less work: beyond radius r the gradient is one flat colour (its last stop), so the
  // screen outside the gradient's square is filled flat, and the square itself is copied from a picture of
  // the gradient made once (VIG_N pixels across, scaled to the radius, its alpha scaled by globalAlpha).
  // The square is snapped outwards to whole device pixels, so it meets the flat bands without a seam.
  const d = o.dpr || 1;
  const x0 = Math.floor((x - r) * d) / d, y0 = Math.floor((y - r) * d) / d, x1 = Math.ceil((x + r) * d) / d, y1 = Math.ceil((y + r) * d) / d;
  ctx.fillStyle = edge;
  ctx.beginPath();
  if (y0 > 0) ctx.rect(0, 0, W, Math.min(H, y0));
  if (y1 < H) ctx.rect(0, Math.max(0, y1), W, H - Math.max(0, y1));
  const sy0 = Math.max(0, y0), sh = Math.min(H, y1) - sy0;
  if (sh > 0 && x0 > 0) ctx.rect(0, sy0, Math.min(W, x0), sh);
  if (sh > 0 && x1 < W) ctx.rect(Math.max(0, x1), sy0, W - Math.max(0, x1), sh);
  ctx.fill();
  if (!vigSprite) vigSprite = makeVignetteSprite();
  const k = VIG_R / r, c = VIG_N / 2; // sprite pixels per css pixel; the sprite's centre
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * a;
  ctx.drawImage(vigSprite, c + (x0 - x) * k, c + (y0 - y) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
  ctx.globalAlpha = ga;
}
// The darkness gradient at full strength (alpha 1 at its edge), radius VIG_R in a VIG_N square; the margin
// around the circle holds the flat edge colour, so the copied square may reach a pixel past the radius.
const VIG_N = 544, VIG_R = 256;
let vigSprite = null;
function makeVignetteSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = VIG_N;
  const g = c.getContext('2d');
  const m = VIG_N / 2;
  const gr = g.createRadialGradient(m, m, VIG_R * 0.15, m, m, VIG_R);
  gr.addColorStop(0, 'rgba(3,5,10,0)'); gr.addColorStop(0.45, 'rgba(3,5,10,0)'); gr.addColorStop(0.8, 'rgba(3,5,10,0.6)'); gr.addColorStop(1, 'rgba(3,5,10,1)');
  g.fillStyle = gr; g.fillRect(0, 0, VIG_N, VIG_N);
  return c;
}

export function drawLanternGlow(ctx, x, y, r, strength = 1) {
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55 * strength;
  ctx.drawImage(sprites.lantern, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

export function drawFireflies(ctx, W, H, o) {
  const n = Math.min(40, o.count || 18);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const f = FLIES[i];
    const t = o.time;
    let x = (f.x + 0.06 * Math.sin(t * f.fx * 6 + f.a) + 0.03 * Math.sin(t * f.fx * 15 + f.b)) * W;
    let y = (f.y + 0.04 * Math.sin(t * f.fy * 6 + f.b) + 0.02 * Math.sin(t * f.fy * 13 + f.a)) * H;
    if (o.converge) { const p = o.converge; x += (o.lantern.x - x) * p; y += (o.lantern.y - y) * p; }
    const blink = o.reduced ? 0.7 : Math.max(0, Math.sin(((t + f.ph) / f.per) * 6.28));
    if (blink < 0.05) continue;
    ctx.globalAlpha = blink * 0.9;
    ctx.drawImage(sprites.fly, x - 8, y - 8, 16, 16);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
