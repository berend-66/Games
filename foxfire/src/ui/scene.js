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
    layers.push({ path: p, pale, notch, leaves, pts, rim });
  }
  const water = region === 1 ? { y: bases[2] * H + 18 * (H / 800), h: 26 * (H / 800) } : null;
  const frost = [];
  if (region === 4) for (let i = 0; i < 90; i++) frost.push([r() * W, (0.82 + r() * 0.18) * H]);
  return { layers, water, frost };
}

const FLIES = (() => { const r = generator(xmur3('flies')); return Array.from({ length: 40 }, () => ({ a: r() * 6.28, b: r() * 6.28, fx: 0.05 + r() * 0.08, fy: 0.04 + r() * 0.07, x: r(), y: 0.35 + r() * 0.6, per: 2 + r() * 2, ph: r() * 4 })); })();

export function drawBack(ctx, W, H, o) {
  const [top, mid, hor] = skyColors(o.t);
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.6);
  g.addColorStop(0, css(top)); g.addColorStop(0.5, css(mid)); g.addColorStop(1, css(hor));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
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
  // ridges
  const key = o.region + ':' + W + ':' + H;
  if (key !== geoKey) { geo = buildGeo(o.region, W, H); geoKey = key; }
  const par = [0, 4, 9, 16];
  const night = clamp(1 - Math.abs(o.t - 0.5) * 2.6, 0, 1); // 1 in the deep middle of the night
  const cast = REGION_CAST[o.region] || REGION_CAST[0];
  for (let L = 0; L < 4; L++) {
    let c = mix(hex(RIDGE[L]), hor, 0.3 - L * 0.06);
    // lift the far ridges at night and tint them by region, so layers and regions read apart
    c = mix(c, cast, night * [0.42, 0.3, 0.2, 0.1][L]);
    ctx.save(); ctx.translate((o.parallax || 0) * par[L], 0);
    // a band of mist settles in the hollow in front of each far ridge
    if (L >= 1 && L <= 2 && !o.noMist) {
      const y = yAt(geo.layers[L - 1].pts, W * 0.5) + 6;
      const mg = ctx.createLinearGradient(0, y - 30, 0, y + 30);
      const ma = 0.05 + 0.08 * night;
      mg.addColorStop(0, css([180, 195, 225], 0)); mg.addColorStop(0.5, css(mix([180, 195, 225], cast, 0.25), ma)); mg.addColorStop(1, css([180, 195, 225], 0));
      ctx.fillStyle = mg; ctx.fillRect(-40, y - 30, W + 80, 60);
    }
    ctx.fillStyle = css(c);
    ctx.fill(geo.layers[L].path);
    // a moonlit rim along each ridge line
    if (L < 3) {
      ctx.strokeStyle = css(mix([200, 215, 245], cast, 0.3), (0.1 + 0.22 * night) * (1 - L * 0.28) * (mp > 0 && mp < 1 ? 1 : 0.5));
      ctx.lineWidth = 1.2; ctx.stroke(geo.layers[L].rim);
    }
    if (o.region === 4) {
      ctx.fillStyle = css(mix(mix([150, 160, 150], hor, 0.3), RIDGE_RGB[L], 0.5 - L * 0.1), 0.55); ctx.fill(geo.layers[L].leaves);
      ctx.fillStyle = css(mix(mix([214, 218, 224], hor, 0.2), RIDGE_RGB[L], 0.5 - L * 0.12), 0.92); ctx.fill(geo.layers[L].pale);
      ctx.fillStyle = css(RIDGE_RGB[3], 0.85); ctx.fill(geo.layers[L].notch);
    }
    if (L === 2 && geo.water) {
      const w = geo.water;
      const wg = ctx.createLinearGradient(0, w.y, 0, w.y + w.h);
      wg.addColorStop(0, css(mix(hor, [10, 16, 30], 0.35), 0.9)); wg.addColorStop(1, css(mix(mid, [6, 10, 20], 0.6), 0.95));
      ctx.fillStyle = wg; ctx.fillRect(-40, w.y, W + 80, w.h);
      if (mp > 0 && mp < 1) { ctx.globalAlpha = 0.35; ctx.fillStyle = '#dfe6ff'; const mx = W * (0.1 + 0.8 * mp); for (let k = 0; k < 6; k++) ctx.fillRect(mx - 12 + Math.sin(time * 2 + k) * 3, w.y + 3 + k * 4, 24 - k * 3, 1.5); ctx.globalAlpha = 1; }
    }
    ctx.restore();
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
  const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
  const a = o.alpha ?? 0.55;
  g.addColorStop(0, 'rgba(3,5,10,0)');
  g.addColorStop(0.45, 'rgba(3,5,10,0)');
  g.addColorStop(0.8, `rgba(3,5,10,${a * 0.6})`);
  g.addColorStop(1, `rgba(3,5,10,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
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
