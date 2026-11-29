// Canvas2D board renderer (DESIGN 6). Draws from the latest state plus animation tweens/effects.
import { makeGrid } from '../rules/hex.js';
import { CONFIG } from '../rules/config.js';
import { landOk } from '../rules/query.js';

export const PAL = {
  deep: '#1F5F7A', water: '#3FA7B5', foam: '#E8F6F3', ink: '#17313B', panel: '#F7F3E8',
  elev: ['#2A6F88', '#D9C79A', '#EBDDB0', '#9CC47A', '#6FA35C', '#8C8F96'],
  cragTop: '#B4B7BD', side: ['#E8563F', '#6C4FB3'], neutral: '#F5F1E6',
  warn: '#FFB020', danger: '#D7263D', safe: 'rgba(46,134,222,0.28)', unsafe: 'rgba(255,176,32,0.38)',
};
const SQ3 = Math.sqrt(3);
const CORNER = []; for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k - 30); CORNER.push([Math.cos(a), Math.sin(a)]); }
const DIR_EDGE = [[0, 1], [5, 0], [4, 5], [3, 4], [2, 3], [1, 2]];
const mixCol = (a, b, t) => `rgb(${(a[0] + (b[0] - a[0]) * t) | 0},${(a[1] + (b[1] - a[1]) * t) | 0},${(a[2] + (b[2] - a[2]) * t) | 0})`;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const hash = (i) => { let x = Math.imul(i + 1, 2654435761) ^ 0x5bd1e995; x ^= x >>> 15; return ((x >>> 0) % 1000) / 1000; };

function shade(hex, f) { // f in [-1,1]: darken/lighten
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.state = null; this.mode = 'match';
    this.zoom = 1; this.panX = 0; this.panY = 0; this.base = 16; this.dpr = 1;
    this.ov = this.emptyOverlay();
    this.tweens = new Map(); this.fx = []; this.speed = 1;
    this.Ld = 2; this.LdAnim = null; this.previewLevel = null;
    this.titleT0 = performance.now();
    this.insetTop = 0; this.previewRound = null;
    this.tc = null; this.tcKey = ''; // cached terrain layer (DESIGN 6)
    this.resize();
  }
  emptyOverlay() { return { reach: null, path: null, attack: [], selected: 0, ghost: null, spots: null, territory: null, highlight: -1, dim: false, info: -1, hoverHex: -1, focus: [] }; }
  // anything moving that needs full frame rate (the idle sea is drawn at a lower rate)
  isAnimating() { return this.tweens.size > 0 || this.fx.length > 0 || !!this.LdAnim || this.previewLevel != null || !!this.viewAnim; }
  // ----- view animation (phone auto-zoom on a selected unit) -----
  animateView(z, px, py, dur = 200) {
    if (this.speed === 0 || dur <= 0) { this.viewAnim = null; this.zoom = z; this.panX = px; this.panY = py; this.clampPan(); return; }
    this.viewAnim = { z0: this.zoom, x0: this.panX, y0: this.panY, z, px, py, t0: performance.now(), dur };
  }
  stepView(now) {
    const a = this.viewAnim; if (!a) return;
    let t = (now - a.t0) / a.dur; if (t >= 1) { t = 1; this.viewAnim = null; }
    const e = ease(t);
    this.zoom = a.z0 + (a.z - a.z0) * e; this.panX = a.x0 + (a.px - a.x0) * e; this.panY = a.y0 + (a.py - a.y0) * e;
    if (!this.viewAnim) { this.zoom = a.z; this.panX = a.px; this.panY = a.py; this.clampPan(); }
  }
  // Zoom (up to maxZoom) and pan so that every given hex is on screen with a margin; false if it would not help.
  focusOn(hexes, maxZoom = 1.6) {
    if (!this.grid || !hexes.length) return false;
    const g = this.grid, b = this.base;
    const xs = hexes.map((i) => b * SQ3 * (g.Q[i] + g.R_[i] / 2)), ys = hexes.map((i) => b * 1.5 * g.R_[i]);
    const x0 = Math.min(...xs) - b * 1.3, x1 = Math.max(...xs) + b * 1.3, y0 = Math.min(...ys) - b * 1.3, y1 = Math.max(...ys) + b * 1.3;
    const hAv = this.h - this.insetTop;
    let z = Math.min(maxZoom, this.w / (x1 - x0), hAv / (y1 - y0));
    const save = [this.zoom, this.panX, this.panY];
    for (; z > 1.12; z -= 0.08) {
      this.zoom = z; this.panX = -z * (x0 + x1) / 2; this.panY = -z * (y0 + y1) / 2; this.clampPan();
      const ok = hexes.every((i) => { const p = this.hexCenter(i); return p.x > b * 0.6 && p.x < this.w - b * 0.6 && p.y > this.insetTop + b * 0.6 && p.y < this.h - b * 0.6; });
      if (ok) break;
    }
    const tgt = [this.zoom, this.panX, this.panY];
    [this.zoom, this.panX, this.panY] = save;
    if (z <= 1.12) return false;
    this.animateView(tgt[0], tgt[1], tgt[2]);
    return true;
  }
  unfocus() { this.animateView(1, 0, 0); }
  // keep the board clear of an overlay at the top (tutorial caption)
  setInsetTop(px) { if (px === this.insetTop) return; this.insetTop = px; this.fit(true); }
  get cy() { return this.insetTop + (this.h - this.insetTop) / 2; }
  // pan so that the given hexes are on screen (only needed when zoomed in)
  ensureVisible(hexes) {
    if (!hexes || !hexes.length || !this.grid) return;
    const m = this.s * 1.2;
    const pts = hexes.map((h) => this.hexCenter(h));
    if (pts.every((p) => p.x > m && p.x < this.w - m && p.y > this.insetTop + m && p.y < this.h - m)) return;
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    this.panX += this.w / 2 - cx; this.panY += this.cy - cy; this.clampPan();
  }
  setState(s, snapLevel = false) {
    const prev = this.state; this.state = s;
    if (!s) return;
    if (!prev || prev.map !== s.map) { this.grid = makeGrid(s.map.radius); this.fit(); }
    if (snapLevel || !prev || prev.map !== s.map) { this.Ld = s.tide[s.round - 1]; this.LdAnim = null; }
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    this.fit(true);
  }
  fit(keepZoom = false) {
    if (!this.grid) return;
    const R = this.grid.R;
    const wHex = (2 * R + 1) * SQ3 + 0.4, hHex = 3 * R + 2 + 0.4;
    const pad = this.mode === 'title' ? 0.92 : 1;
    const hAvail = Math.max(40, this.h - this.insetTop);
    this.base = Math.min(this.w / wHex, hAvail / hHex) * pad;
    if (this.mode === 'title') this.base = Math.min(this.w / wHex * 1.25, this.h / hHex * 1.25);
    if (!keepZoom) { this.zoom = 1; this.panX = 0; this.panY = 0; }
    this.clampPan();
  }
  get s() { return this.base * this.zoom; }
  clampPan() {
    const lim = (this.zoom - 1) * Math.max(this.w, this.h) * 0.6 + 20;
    this.panX = Math.max(-lim, Math.min(lim, this.panX)); this.panY = Math.max(-lim, Math.min(lim, this.panY));
  }
  zoomAt(px, py, factor) {
    const z0 = this.zoom, z1 = Math.max(1, Math.min(2.5, z0 * factor));
    if (z1 === z0) return;
    const cx = this.w / 2 + this.panX, cy = this.cy + this.panY;
    this.panX += (px - cx) * (1 - z1 / z0); this.panY += (py - cy) * (1 - z1 / z0);
    this.zoom = z1; this.clampPan();
  }
  pan(dx, dy) { this.panX += dx; this.panY += dy; this.clampPan(); }
  hexCenter(i) {
    const g = this.grid, s = this.s;
    return { x: this.w / 2 + this.panX + s * SQ3 * (g.Q[i] + g.R_[i] / 2), y: this.cy + this.panY + s * 1.5 * g.R_[i] };
  }
  screenToHex(x, y) {
    if (!this.grid) return -1;
    const g = this.grid, s = this.s;
    const px = x - this.w / 2 - this.panX, py = y - this.cy - this.panY;
    const qf = (SQ3 / 3 * px - py / 3) / s, rf = (2 / 3 * py) / s;
    let best = -1, bd = Infinity;
    const q0 = Math.round(qf), r0 = Math.round(rf);
    for (let dq = -1; dq <= 1; dq++) for (let dr = -1; dr <= 1; dr++) {
      const i = g.index(q0 + dq, r0 + dr); if (i < 0) continue;
      const c = this.hexCenter(i); const d = (c.x - x) ** 2 + (c.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return bd <= (s * 1.1) ** 2 ? best : -1;
  }
  hexPath(c, i, r) { c.beginPath(); for (let k = 0; k < 6; k++) { const [a, b] = CORNER[k]; if (k) c.lineTo(i.x + a * r, i.y + b * r); else c.moveTo(i.x + a * r, i.y + b * r); } c.closePath(); }

  // ----- animation -----
  wait(ms) { return this.speed === 0 ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)); }
  setLevelAnimated(from, to) {
    if (this.speed === 0) { this.Ld = to; this.LdAnim = null; return 0; }
    this.LdAnim = { from, to, t0: performance.now(), dur: 1400 }; return 1400;
  }
  tweenMove(unitId, path, owner) {
    if (this.speed === 0 || !path || path.length < 2) return 0;
    const per = 220 / Math.max(1, this.speedMul || 1);
    this.tweens.set(unitId, { path, t0: performance.now(), per });
    return per * (path.length - 1);
  }
  addFx(f) { if (this.speed === 0) return; f.t0 = performance.now() + (f.delay || 0); this.fx.push(f); }
  clearAnim() { this.tweens.clear(); this.fx = []; this.LdAnim = null; if (this.state) this.Ld = this.state.tide[this.state.round - 1]; }

  unitDisplayPos(u, now) {
    const tw = this.tweens.get(u.id);
    if (tw) {
      const t = (now - tw.t0) / tw.per; const n = tw.path.length - 1;
      if (t >= n) { this.tweens.delete(u.id); }
      else {
        const k = Math.max(0, Math.floor(t)), f = ease(Math.max(0, t - k));
        const a = this.hexCenter(tw.path[k]), b = this.hexCenter(tw.path[Math.min(n, k + 1)]);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      }
    }
    const c = this.hexCenter(u.pos);
    if (u.lunge) { /* reserved */ }
    return c;
  }

  // ----- frame -----
  frame(now) {
    this.stepView(now);
    const c = this.ctx, s0 = this.state;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSea(c, now);
    if (!s0) return;
    if (this.LdAnim) {
      const a = this.LdAnim, t = Math.min(1, (now - a.t0) / a.dur);
      this.Ld = a.from + (a.to - a.from) * ease(t);
      if (t >= 1) this.LdAnim = null;
    }
    let Ld = this.Ld;
    if (this.mode === 'title') Ld = 2 + 2.1 * Math.sin((now - this.titleT0) / 4200);
    const lap = 0.06 * Math.sin(now / 5000 * Math.PI * 2);
    const waterL = (this.previewLevel != null ? this.previewLevel : Ld) + lap;
    this.drawTerrainCached(c, s0, now);
    this.drawWater(c, s0, waterL, now, this.previewLevel != null);
    if (this.mode === 'title') return;
    this.drawUnderlays(c, s0, now);
    this.drawBuildings(c, s0, now, waterL);
    this.drawOverlays(c, s0, now);
    this.drawUnits(c, s0, now);
    this.drawFx(c, now);
    if (this.ov.dim) this.drawDim(c, s0, now);
  }

  drawSea(c, now) {
    c.fillStyle = PAL.deep; c.fillRect(0, 0, this.w, this.h);
    c.save(); c.globalAlpha = 0.06; c.strokeStyle = '#ffffff'; c.lineWidth = 6;
    for (let layer = 0; layer < 2; layer++) {
      const sp = 38 + layer * 23, off = (now / (90 + layer * 70)) % sp;
      for (let y = -sp; y < this.h + sp; y += sp) {
        c.beginPath();
        for (let x = 0; x <= this.w + 20; x += 20) { const yy = y + off + Math.sin(x / 90 + y + now / (1600 + layer * 900)) * 5; if (x) c.lineTo(x, yy); else c.moveTo(x, yy); }
        c.stroke();
      }
    }
    c.restore();
  }

  // Terrain and shell beds change only with the view or the beds: drawn once into an offscreen canvas.
  drawTerrainCached(c, s, now) {
    const key = [this.w, this.h, this.dpr, this.zoom, this.panX, this.panY, this.insetTop, this.mode, s.map.radius, s.map.elev.length, s.seed, s.mode, s.bedsEmpty.join(',')].join('|');
    if (!this.tc || this.tcKey !== key || this.tcMap !== s.map) {
      if (typeof document === 'undefined') { this.drawTerrain(c, s, now); return; }
      if (!this.tc) this.tc = document.createElement('canvas');
      const W = Math.round(this.w * this.dpr), H = Math.round(this.h * this.dpr);
      if (this.tc.width !== W || this.tc.height !== H) { this.tc.width = W; this.tc.height = H; }
      const tx = this.tc.getContext('2d');
      tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, W, H);
      tx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawTerrain(tx, s, now);
      this.tcKey = key; this.tcMap = s.map;
    }
    c.drawImage(this.tc, 0, 0, this.w, this.h);
  }
  drawTerrain(c, s, now) {
    const g = this.grid, sz = this.s, el = s.map.elev;
    const lw = Math.max(1.5 / this.dpr, sz * 0.05);
    for (const i of g.cells) {
      const p = this.hexCenter(i), e = el[i];
      if (p.x < -sz * 2 || p.y < -sz * 2 || p.x > this.w + sz * 2 || p.y > this.h + sz * 2) continue;
      const j = (hash(i) - 0.5) * 0.06;
      c.fillStyle = shade(PAL.elev[e], j);
      this.hexPath(c, p, sz - 0.6); c.fill();
      c.lineWidth = lw * 0.6; c.strokeStyle = 'rgba(23,49,59,0.18)'; c.stroke();
      c.lineWidth = Math.max(1.5 / this.dpr, sz * 0.06); c.lineCap = 'round';
      if (e === 3 || e === 4) {
        c.strokeStyle = e === 4 ? 'rgba(40,80,40,0.45)' : 'rgba(60,110,50,0.4)';
        for (let k = 0; k < 3; k++) {
          const ox = (hash(i * 7 + k) - 0.5) * sz * 1.0, oy = (hash(i * 13 + k) - 0.5) * sz * 0.9;
          c.beginPath(); c.moveTo(p.x + ox, p.y + oy); c.lineTo(p.x + ox + sz * 0.06, p.y + oy - sz * 0.2); c.stroke();
        }
        if (e === 4) { c.strokeStyle = 'rgba(30,60,30,0.25)'; c.beginPath(); c.arc(p.x, p.y + sz * 0.15, sz * 0.5, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      } else if (e === 5) {
        c.fillStyle = shade(PAL.cragTop, j);
        c.beginPath(); c.moveTo(p.x, p.y - sz * 0.62); c.lineTo(p.x + sz * 0.5, p.y + sz * 0.32); c.lineTo(p.x - sz * 0.5, p.y + sz * 0.32); c.closePath(); c.fill();
      } else if (e === 1) {
        c.strokeStyle = 'rgba(120,100,60,0.35)';
        for (let k = 0; k < 2; k++) { c.beginPath(); c.arc(p.x + (k ? sz * 0.22 : -sz * 0.2), p.y + (k ? sz * 0.25 : -sz * 0.15), sz * 0.22, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
      } else if (e === 2) {
        c.fillStyle = 'rgba(160,130,80,0.25)';
        for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(p.x + (hash(i * 3 + k) - 0.5) * sz, p.y + (hash(i * 5 + k) - 0.5) * sz * 0.8, sz * 0.05, 0, 7); c.fill(); }
      }
    }
    // shell beds
    for (const b of s.map.beds) {
      const p = this.hexCenter(b), full = !s.bedsEmpty.includes(b);
      for (let k = 0; k < 3; k++) {
        const x = p.x + (k - 1) * sz * 0.32, y = p.y + (k === 1 ? -sz * 0.12 : sz * 0.1);
        c.beginPath(); c.moveTo(x - sz * 0.15, y + sz * 0.08); c.quadraticCurveTo(x, y - sz * 0.25, x + sz * 0.15, y + sz * 0.08); c.closePath();
        c.fillStyle = '#F4E3D0'; c.strokeStyle = '#B07E5A'; c.lineWidth = Math.max(1, sz * 0.05);
        if (full) { c.fill(); c.stroke(); } else { c.globalAlpha = 0.5; c.stroke(); c.globalAlpha = 1; }
      }
    }
  }

  drawWater(c, s, L, now, preview) {
    const g = this.grid, sz = this.s, el = s.map.elev;
    const depthOf = (i) => L - el[i] + 1;
    c.save();
    for (const i of g.cells) {
      const d = depthOf(i);
      if (d <= 0) continue;
      const p = this.hexCenter(i);
      let a = d >= 1 ? Math.min(0.92, 0.35 + 0.3 * d) : d * 0.65;
      if (preview) a *= 0.85;
      const k = Math.max(0, Math.min(1, (d - 1) / 3));
      c.globalAlpha = a; c.fillStyle = preview ? mixCol([120, 205, 215], [60, 150, 175], k) : mixCol([88, 186, 196], [34, 110, 140], k);
      this.hexPath(c, p, sz + 0.3); c.fill();
      // highlights
      c.globalAlpha = Math.min(0.25, a * 0.3); c.strokeStyle = PAL.foam; c.lineWidth = Math.max(1, sz * 0.05);
      const ph = now / 1300 + hash(i) * 6;
      c.beginPath(); c.arc(p.x + Math.sin(ph) * sz * 0.2, p.y + sz * 0.1, sz * 0.25, Math.PI * 1.2, Math.PI * 1.8); c.stroke();
    }
    // foam along edges with dry neighbours
    c.lineCap = 'round';
    for (const i of g.cells) {
      const d = depthOf(i);
      if (d <= 0) continue;
      const p = this.hexCenter(i);
      const nd = g.nbDir[i];
      for (let k = 0; k < 6; k++) {
        const n = nd[k];
        if (n < 0 || depthOf(n) > 0) continue;
        const [c0, c1] = DIR_EDGE[k];
        const wob = Math.sin(now / 700 + i * 1.7 + k) * 0.08;
        const r = sz * (0.93 + wob * 0.5);
        c.globalAlpha = (d < 1 ? d : 1) * (0.55 + 0.3 * Math.sin(now / 900 + i + k));
        c.strokeStyle = PAL.foam; c.lineWidth = Math.max(1.5, sz * 0.12);
        c.beginPath(); c.moveTo(p.x + CORNER[c0][0] * r, p.y + CORNER[c0][1] * r); c.lineTo(p.x + CORNER[c1][0] * r, p.y + CORNER[c1][1] * r); c.stroke();
      }
    }
    c.restore();
  }

  drawUnderlays(c, s, now) {
    const sz = this.s, ov = this.ov;
    if (ov.territory) {
      for (const owner of [0, 1]) {
        const T = ov.territory[owner]; if (!T) continue;
        c.save(); c.setLineDash([sz * 0.12, sz * 0.14]); c.strokeStyle = PAL.side[owner]; c.lineWidth = Math.max(2, sz * 0.09);
        for (const i of T) {
          const p = this.hexCenter(i), nd = this.grid.nbDir[i];
          for (let k = 0; k < 6; k++) { const n = nd[k]; if (n >= 0 && T.has(n)) continue; const [a, b] = DIR_EDGE[k]; const r = sz * 0.9; c.beginPath(); c.moveTo(p.x + CORNER[a][0] * r, p.y + CORNER[a][1] * r); c.lineTo(p.x + CORNER[b][0] * r, p.y + CORNER[b][1] * r); c.stroke(); }
        }
        c.restore();
      }
    }
    if (ov.reach) {
      // the terrain keeps its colour; everything out of reach is darkened instead
      c.save(); c.fillStyle = 'rgba(8,22,30,0.30)'; c.beginPath();
      for (const i of this.grid.cells) {
        if (ov.reach.has(i) || i === ov.selected) continue;
        const p = this.hexCenter(i);
        for (let k = 0; k < 6; k++) { const [a, b] = CORNER[k]; const x = p.x + a * (sz + 0.4), y = p.y + b * (sz + 0.4); if (k) c.lineTo(x, y); else c.moveTo(x, y); }
        c.closePath();
      }
      c.fill(); c.restore();
    }
    if (ov.spots) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 250);
      for (const h of ov.spots) {
        const p = this.hexCenter(h);
        c.fillStyle = `rgba(255,255,255,${0.18 + 0.15 * pulse})`; this.hexPath(c, p, sz * 0.9); c.fill();
        c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.5, sz * 0.08); c.stroke();
      }
    }
  }

  drawOverlays(c, s, now) {
    const sz = this.s, ov = this.ov;
    // flood warnings: hexes that flood at the next tide step get an amber wash, diagonal hatch and a solid
    // pulsing outline (readable at phone size); hexes that surface get only a faint dotted line
    if (s.round < s.tide.length && s.winner < 0 && this.previewLevel == null) {
      const lv = s.tide[s.round - 1], nl = s.tide[s.round];
      const pulse = 0.5 + 0.5 * Math.sin(now / 320);
      c.save();
      for (const i of this.grid.cells) {
        const e = s.map.elev[i];
        if (e > lv && e <= nl && !(s.buildings[i] && s.buildings[i].type === 'tower')) {
          const p = this.hexCenter(i);
          c.globalAlpha = 1;
          this.hexPath(c, p, sz * 0.9); c.fillStyle = `rgba(255,170,20,${0.2 + 0.12 * pulse})`; c.fill();
          c.save(); c.clip();
          c.strokeStyle = 'rgba(214,110,0,0.42)'; c.lineWidth = Math.max(1.2, sz * 0.06);
          c.beginPath();
          for (let k = -3; k <= 3; k++) { const o = k * sz * 0.42; c.moveTo(p.x + o - sz, p.y + sz); c.lineTo(p.x + o + sz, p.y - sz); }
          c.stroke(); c.restore();
          c.strokeStyle = PAL.warn; c.globalAlpha = 0.7 + 0.3 * pulse; c.lineWidth = Math.max(3, sz * 0.12);
          this.hexPath(c, p, sz * 0.84); c.stroke();
        } else if (e <= lv && e > nl) {
          const p = this.hexCenter(i);
          c.setLineDash([Math.max(1.5, sz * 0.05), sz * 0.16]); c.globalAlpha = 0.28; c.strokeStyle = PAL.foam; c.lineWidth = Math.max(1, sz * 0.05); c.lineCap = 'round';
          this.hexPath(c, p, sz * 0.78); c.stroke(); c.setLineDash([]);
        }
      }
      c.restore();
    }
    // movement range: a bright inner outline and dot on safe destinations; every destination shows how many
    // tide steps it stays dry (1 = floods next round, ∞ = not again this match)
    if (ov.reach) {
      c.save();
      for (const [h, info] of ov.reach) {
        const p = this.hexCenter(h);
        if (info.board) {
          // boarding: a dashed ring around the Skiff and a small arrow pointing into it
          c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(2, sz * 0.09); c.globalAlpha = 0.95;
          c.setLineDash([sz * 0.16, sz * 0.1]); c.beginPath(); c.arc(p.x, p.y, sz * 0.86, 0, 7); c.stroke(); c.setLineDash([]);
          const ax = p.x, ay = p.y - sz * 0.98, aw = Math.max(4, sz * 0.2);
          c.fillStyle = '#FFFFFF'; c.strokeStyle = PAL.ink; c.lineWidth = 1.2;
          c.beginPath(); c.moveTo(ax - aw, ay - aw * 0.6); c.lineTo(ax + aw, ay - aw * 0.6); c.lineTo(ax, ay + aw * 0.7); c.closePath(); c.fill(); c.stroke();
          continue;
        }
        if (!info.here) {
          c.strokeStyle = info.safe ? '#FFFFFF' : '#FFD27A'; c.lineWidth = Math.max(2, sz * 0.09); c.globalAlpha = 0.95;
          this.hexPath(c, p, sz * 0.7); c.stroke();
          c.fillStyle = info.safe ? '#FFFFFF' : PAL.warn; c.beginPath(); c.arc(p.x, p.y, Math.max(2.2, sz * 0.12), 0, 7); c.fill();
          c.strokeStyle = PAL.ink; c.lineWidth = 1; c.stroke();
        }
        if (info.floodsIn != null && sz >= 11) {
          const t = info.floodsIn === Infinity ? '∞' : String(info.floodsIn);
          const bx = p.x, by = p.y + sz * 0.52, bw = Math.max(9, sz * 0.46), bh = Math.max(9, sz * 0.36);
          c.globalAlpha = 0.95; c.fillStyle = info.floodsIn === 1 ? PAL.warn : 'rgba(247,243,232,0.95)';
          c.beginPath(); c.roundRect ? c.roundRect(bx - bw / 2, by - bh / 2, bw, bh, bh / 2) : c.rect(bx - bw / 2, by - bh / 2, bw, bh); c.fill();
          c.strokeStyle = PAL.ink; c.lineWidth = 1; c.stroke();
          c.fillStyle = PAL.ink; c.font = `800 ${Math.round(bh * 0.82)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(t, bx, by + 0.5);
        }
      }
      c.restore();
    }
    if (ov.path && ov.path.length > 1) {
      c.fillStyle = '#fff';
      for (let k = 1; k < ov.path.length; k++) { const p = this.hexCenter(ov.path[k]); c.beginPath(); c.arc(p.x, p.y, Math.max(2, sz * 0.1), 0, 7); c.fill(); }
    }
    for (const h of ov.attack) {
      const p = this.hexCenter(h); const pulse = 0.5 + 0.5 * Math.sin(now / 200);
      c.strokeStyle = PAL.danger; c.lineWidth = Math.max(2, sz * 0.11); c.globalAlpha = 0.65 + 0.35 * pulse;
      c.beginPath(); c.arc(p.x, p.y, sz * 0.78, 0, 7); c.stroke(); c.globalAlpha = 1;
    }
    if (ov.focus && ov.focus.length) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 160);
      for (const h of ov.focus) {
        const p = this.hexCenter(h);
        c.strokeStyle = PAL.danger; c.lineWidth = Math.max(3, sz * 0.14); c.globalAlpha = 0.6 + 0.4 * pulse;
        c.beginPath(); c.arc(p.x, p.y, sz * (0.86 + 0.08 * pulse), 0, 7); c.stroke();
        c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.5, sz * 0.05); c.beginPath(); c.arc(p.x, p.y, sz * (1.0 + 0.08 * pulse), 0, 7); c.stroke();
        c.globalAlpha = 1;
      }
    }
    if (ov.info >= 0) { const p = this.hexCenter(ov.info); c.strokeStyle = '#fff'; c.lineWidth = 2; c.setLineDash([4, 3]); this.hexPath(c, p, sz * 0.9); c.stroke(); c.setLineDash([]); }
    if (ov.hoverHex >= 0) { const p = this.hexCenter(ov.hoverHex); c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.5; this.hexPath(c, p, sz * 0.92); c.stroke(); }
  }

  drawBuildings(c, s, now, L) {
    const sz = this.s;
    for (const k in s.buildings) {
      const b = s.buildings[k], i = +k, p = this.hexCenter(i);
      const col = b.owner >= 0 ? PAL.side[b.owner] : PAL.neutral;
      const lw = Math.max(1.5, sz * 0.07);
      c.save(); c.lineWidth = lw; c.strokeStyle = PAL.ink; c.lineJoin = 'round';
      const flooded = s.map.elev[i] <= L;
      if (b.owner >= 0 && (b.type === 'beacon' || b.type === 'capital')) {
        // owner-coloured hex border: ownership stays readable when a unit stands on it
        c.strokeStyle = col; c.lineWidth = Math.max(2.5, sz * 0.13); c.globalAlpha = 0.95;
        this.hexPath(c, p, sz * 0.86); c.stroke(); c.globalAlpha = 1; c.strokeStyle = PAL.ink; c.lineWidth = lw;
      }
      switch (b.type) {
        case 'capital': {
          const w = sz * 0.9, h = sz * 0.7, x = p.x - w / 2, y = p.y - h / 2 + sz * 0.05;
          c.fillStyle = '#E9E3D3';
          c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y); c.lineTo(x + w * 0.25, y); c.lineTo(x + w * 0.25, y + h * 0.18); c.lineTo(x + w * 0.4, y + h * 0.18); c.lineTo(x + w * 0.4, y); c.lineTo(x + w * 0.6, y); c.lineTo(x + w * 0.6, y + h * 0.18); c.lineTo(x + w * 0.75, y + h * 0.18); c.lineTo(x + w * 0.75, y); c.lineTo(x + w, y); c.lineTo(x + w, y + h); c.closePath(); c.fill(); c.stroke();
          c.fillStyle = col; c.fillRect(x + w * 0.38, y + h * 0.5, w * 0.24, h * 0.5); c.strokeRect(x + w * 0.38, y + h * 0.5, w * 0.24, h * 0.5);
          c.beginPath(); c.moveTo(p.x, y); c.lineTo(p.x, y - sz * 0.45); c.stroke();
          c.fillStyle = col; c.beginPath(); c.moveTo(p.x, y - sz * 0.45); c.lineTo(p.x + sz * 0.35 + Math.sin(now / 300) * sz * 0.04, y - sz * 0.35); c.lineTo(p.x, y - sz * 0.25); c.closePath(); c.fill(); c.stroke();
          break;
        }
        case 'village': {
          c.globalAlpha = flooded ? 0.6 : 1;
          for (const [dx, dy, sc] of [[-0.28, 0.08, 0.85], [0.22, -0.05, 1]]) {
            const w = sz * 0.42 * sc, x = p.x + dx * sz - w / 2, y = p.y + dy * sz;
            c.fillStyle = '#F2EBDD'; c.fillRect(x, y, w, w * 0.75); c.strokeRect(x, y, w, w * 0.75);
            c.fillStyle = col; c.beginPath(); c.moveTo(x - w * 0.12, y); c.lineTo(x + w / 2, y - w * 0.6); c.lineTo(x + w * 1.12, y); c.closePath(); c.fill(); c.stroke();
          }
          c.globalAlpha = 1;
          if (flooded) {
            const bx = p.x + sz * 0.45, by = p.y - sz * 0.45, r = sz * 0.2;
            c.fillStyle = '#F2D27A'; c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill(); c.stroke();
            c.strokeStyle = PAL.danger; c.lineWidth = lw * 1.2; c.beginPath(); c.moveTo(bx - r, by + r); c.lineTo(bx + r, by - r); c.stroke();
          }
          break;
        }
        case 'tower': {
          if (s.units.some((u) => u.pos === i && !u.aboard)) {
            // occupied: the token sits on the platform; show the stilts and platform beneath it
            c.strokeStyle = PAL.ink; c.lineWidth = lw * 1.1;
            c.beginPath();
            for (const dx of [-0.38, 0, 0.38]) { c.moveTo(p.x + dx * sz * 0.8, p.y + sz * 0.2); c.lineTo(p.x + dx * sz, p.y + sz * 0.78); }
            c.stroke();
            c.fillStyle = '#C9A877'; c.fillRect(p.x - sz * 0.6, p.y + sz * 0.12, sz * 1.2, sz * 0.18); c.strokeRect(p.x - sz * 0.6, p.y + sz * 0.12, sz * 1.2, sz * 0.18);
            c.fillStyle = col; c.beginPath(); c.moveTo(p.x + sz * 0.6, p.y + sz * 0.12); c.lineTo(p.x + sz * 0.6, p.y - sz * 0.7); c.stroke();
            c.beginPath(); c.moveTo(p.x + sz * 0.6, p.y - sz * 0.7); c.lineTo(p.x + sz * 0.88, p.y - sz * 0.6); c.lineTo(p.x + sz * 0.6, p.y - sz * 0.5); c.closePath(); c.fill(); c.stroke();
            break;
          }
          const top = p.y - sz * 0.55;
          c.beginPath(); c.moveTo(p.x - sz * 0.32, p.y + sz * 0.5); c.lineTo(p.x - sz * 0.22, top + sz * 0.3);
          c.moveTo(p.x + sz * 0.32, p.y + sz * 0.5); c.lineTo(p.x + sz * 0.22, top + sz * 0.3);
          c.moveTo(p.x, p.y + sz * 0.55); c.lineTo(p.x, top + sz * 0.3); c.stroke();
          c.fillStyle = '#C9A877'; c.fillRect(p.x - sz * 0.34, top + sz * 0.05, sz * 0.68, sz * 0.27); c.strokeRect(p.x - sz * 0.34, top + sz * 0.05, sz * 0.68, sz * 0.27);
          c.fillStyle = '#8D6A45'; c.beginPath(); c.moveTo(p.x - sz * 0.42, top + sz * 0.07); c.lineTo(p.x, top - sz * 0.2); c.lineTo(p.x + sz * 0.42, top + sz * 0.07); c.closePath(); c.fill(); c.stroke();
          c.beginPath(); c.moveTo(p.x, top - sz * 0.2); c.lineTo(p.x, top - sz * 0.5); c.stroke();
          c.fillStyle = col; c.beginPath(); c.moveTo(p.x, top - sz * 0.5); c.lineTo(p.x + sz * 0.28, top - sz * 0.42); c.lineTo(p.x, top - sz * 0.33); c.closePath(); c.fill(); c.stroke();
          break;
        }
        case 'shipyard': {
          c.fillStyle = '#B98E5F';
          for (let k = 0; k < 3; k++) { const x = p.x - sz * 0.5, y = p.y - sz * 0.05 + k * sz * 0.2; c.fillRect(x, y, sz * 0.75, sz * 0.13); c.strokeRect(x, y, sz * 0.75, sz * 0.13); }
          c.strokeStyle = PAL.ink; c.lineWidth = lw * 1.2;
          c.beginPath(); c.moveTo(p.x + sz * 0.38, p.y + sz * 0.5); c.lineTo(p.x + sz * 0.38, p.y - sz * 0.55); c.lineTo(p.x - sz * 0.2, p.y - sz * 0.55); c.stroke();
          c.lineWidth = lw * 0.7; c.beginPath(); c.moveTo(p.x - sz * 0.15, p.y - sz * 0.55); c.lineTo(p.x - sz * 0.15, p.y - sz * 0.25); c.stroke();
          c.fillStyle = col; c.beginPath(); c.arc(p.x + sz * 0.38, p.y - sz * 0.55, sz * 0.1, 0, 7); c.fill(); c.stroke();
          break;
        }
        case 'beacon': {
          const y0 = p.y + sz * 0.5, bowlY = p.y - sz * 0.05;
          c.beginPath(); c.moveTo(p.x - sz * 0.35, y0); c.lineTo(p.x - sz * 0.12, bowlY); c.moveTo(p.x + sz * 0.35, y0); c.lineTo(p.x + sz * 0.12, bowlY); c.moveTo(p.x, y0); c.lineTo(p.x, bowlY); c.stroke();
          if (b.owner >= 0) {
            const g2 = c.createRadialGradient(p.x, bowlY - sz * 0.2, 0, p.x, bowlY - sz * 0.2, sz * 1.1);
            g2.addColorStop(0, b.owner === 0 ? 'rgba(255,150,110,0.55)' : 'rgba(170,140,255,0.55)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g2; c.beginPath(); c.arc(p.x, bowlY - sz * 0.2, sz * 1.1, 0, 7); c.fill();
            const f = 0.9 + 0.2 * (0.5 + 0.5 * Math.sin(now / 130 + i));
            for (const [sc, fc] of [[1, col], [0.55, '#FFE08A']]) {
              const hgt = sz * 0.62 * f * sc, wd = sz * 0.3 * sc;
              c.fillStyle = fc; c.beginPath(); c.moveTo(p.x, bowlY - hgt);
              c.bezierCurveTo(p.x + wd, bowlY - hgt * 0.4, p.x + wd * 0.8, bowlY, p.x, bowlY);
              c.bezierCurveTo(p.x - wd * 0.8, bowlY, p.x - wd, bowlY - hgt * 0.4, p.x, bowlY - hgt); c.fill();
              if (sc === 1) c.stroke();
            }
          }
          c.fillStyle = b.owner >= 0 ? '#4A4038' : '#9A9A9A';
          c.beginPath(); c.moveTo(p.x - sz * 0.3, bowlY - sz * 0.08); c.lineTo(p.x + sz * 0.3, bowlY - sz * 0.08); c.lineTo(p.x + sz * 0.18, bowlY + sz * 0.1); c.lineTo(p.x - sz * 0.18, bowlY + sz * 0.1); c.closePath(); c.fill(); c.stroke();
          break;
        }
      }
      c.restore();
    }
  }

  drawToken(c, x, y, type, owner, hp, opts = {}) {
    const sz = this.s, r = sz * 0.62 * (opts.scale || 1);
    const lw = Math.max(1.5, sz * 0.08);
    c.save(); c.translate(x, y); if (opts.tilt) c.rotate(opts.tilt);
    c.globalAlpha = opts.alpha ?? 1;
    if (type === 'skiff') {
      const bob = Math.sin(performance.now() / 600 + (opts.id || 0)) * 1;
      c.translate(0, bob);
      c.fillStyle = PAL.side[owner]; c.strokeStyle = PAL.ink; c.lineWidth = lw;
      c.beginPath(); c.moveTo(-r, -r * 0.05); c.quadraticCurveTo(0, r * 0.95, r, -r * 0.05); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-r * 0.05, -r * 0.15); c.lineTo(-r * 0.05, -r * 1.05); c.lineTo(r * 0.6, -r * 0.15); c.closePath(); c.fill(); c.stroke();
      if (opts.cargo) { c.fillStyle = PAL.side[owner]; c.save(); c.translate(r * 0.17, -r * 0.42); c.scale(0.33, 0.33); this.glyph(c, opts.cargo, r, PAL.side[owner]); c.restore(); }
    } else {
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(0, r * 0.25, r * 0.95, r * 0.6, 0, 0, 7); c.fill();
      c.fillStyle = PAL.side[owner]; c.strokeStyle = PAL.ink; c.lineWidth = lw;
      c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.stroke();
      this.glyph(c, type, r, '#fff');
    }
    if (opts.done) {
      // finished this turn: the face greys out, the owner colour stays as a rim (or on the hull)
      c.fillStyle = 'rgba(215,215,215,0.62)';
      if (type === 'skiff') { c.beginPath(); c.moveTo(-r * 0.05, -r * 0.15); c.lineTo(-r * 0.05, -r * 1.05); c.lineTo(r * 0.6, -r * 0.15); c.closePath(); c.fill(); }
      else { c.beginPath(); c.arc(0, 0, r * 0.74, 0, 7); c.fill(); this.glyph(c, type, r, 'rgba(255,255,255,0.75)'); }
    }
    // hp pips
    const max = CONFIG.units[type].hp, pw = Math.min(r * 0.42, (r * 1.6) / max);
    for (let k = 0; k < max; k++) {
      const px = (k - (max - 1) / 2) * pw * 1.15;
      c.fillStyle = k < hp ? '#fff' : 'rgba(23,49,59,0.5)'; c.strokeStyle = PAL.ink; c.lineWidth = Math.max(1, sz * 0.04);
      c.beginPath(); c.rect(px - pw / 2, r * 0.86, pw, Math.max(3, sz * 0.16)); c.fill(); c.stroke();
    }
    c.restore();
  }
  glyph(c, type, r, color) {
    c.fillStyle = color; c.strokeStyle = color; c.lineWidth = Math.max(1.5, r * 0.16); c.lineCap = 'round'; c.lineJoin = 'round';
    if (type === 'runner') {
      c.beginPath(); c.moveTo(-r * 0.32, -r * 0.42); c.lineTo(r * 0.18, 0); c.lineTo(-r * 0.32, r * 0.42); c.stroke();
      c.beginPath(); c.arc(r * 0.38, 0, r * 0.12, 0, 7); c.fill();
    } else if (type === 'warden') {
      c.beginPath(); c.moveTo(-r * 0.4, -r * 0.42); c.lineTo(r * 0.4, -r * 0.42); c.lineTo(r * 0.4, r * 0.02); c.quadraticCurveTo(r * 0.3, r * 0.4, 0, r * 0.52); c.quadraticCurveTo(-r * 0.3, r * 0.4, -r * 0.4, r * 0.02); c.closePath(); c.fill();
    } else if (type === 'skiff') {
      c.beginPath(); c.arc(0, 0, r * 0.4, 0, 7); c.fill();
    }
  }

  drawUnits(c, s, now) {
    const ov = this.ov, sz = this.s;
    const nl = s.round < s.tide.length ? s.tide[s.round] : null;
    const doomed = new Map();
    if (this.doomedInfo) for (const d of this.doomedInfo) doomed.set(d.unitId, d);
    for (const u of s.units) {
      if (u.aboard) continue;
      const p0 = this.unitDisplayPos(u, now);
      const bld = !this.tweens.has(u.id) && s.buildings[u.pos];
      const onTower = bld && bld.type === 'tower';
      // a unit sharing a hex with a capital, beacon, Village or Shipyard sits small in the lower right corner
      const share = bld && !onTower;
      const p = onTower ? { x: p0.x, y: p0.y - sz * 0.22 } : share ? { x: p0.x + sz * 0.3, y: p0.y + sz * 0.3 } : p0;
      const scale = share ? 0.72 : 1;
      const cargo = u.cargo ? s.units.find((x) => x.id === u.cargo) : null;
      const beached = u.type === 'skiff' && s.map.elev[u.pos] > s.tide[s.round - 1];
      if (ov.selected === u.id) {
        c.strokeStyle = '#fff'; c.lineWidth = Math.max(2, sz * 0.12); c.beginPath(); c.arc(p.x, p.y, sz * 0.82 * scale + Math.sin(now / 180) * sz * 0.04, 0, 7); c.stroke();
      }
      const ghost = ov.ghost && ov.ghost.unitId === u.id;
      this.drawToken(c, p.x, p.y, u.type, u.owner, u.hp, { done: u.owner === s.turn && u.done && s.winner < 0, tilt: beached ? 0.21 : 0, cargo: cargo && cargo.type, id: u.id, alpha: ghost ? 0.55 : 1, scale });
      if (ghost) {
        const g = this.hexCenter(ov.ghost.hex), gb = s.buildings[ov.ghost.hex], gs = gb && gb.type !== 'tower';
        this.drawToken(c, g.x + (gs ? sz * 0.3 : 0), g.y + (gs ? sz * 0.3 : gb ? -sz * 0.22 : 0), u.type, u.owner, u.hp, { alpha: 0.75, cargo: cargo && cargo.type, id: u.id, scale: gs ? 0.72 : 1 });
      }
      let d = doomed.get(u.id);
      // while the gauge previews a round, mark every land unit that would be under water then
      if (this.previewLevel != null) d = u.type !== 'skiff' && !landOk(s, u.pos, this.previewLevel) ? { canEscapeThisTurn: true } : null;
      if (d) {
        const blink = !d.canEscapeThisTurn && u.owner === s.turn ? (Math.sin(now / 150) > 0 ? 1 : 0.25) : 1;
        const bx = p.x + sz * 0.5 * scale, by = p.y - sz * 0.52 * scale, r = Math.max(6, sz * 0.26);
        c.globalAlpha = blink; c.fillStyle = PAL.danger; c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.2, sz * 0.05);
        c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill(); c.stroke();
        c.fillStyle = '#fff'; c.font = `bold ${Math.round(r * 1.5)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', bx, by + r * 0.08);
        c.globalAlpha = 1;
      }
    }
  }

  drawFx(c, now) {
    const sz = this.s;
    this.fx = this.fx.filter((f) => now - f.t0 < f.dur);
    for (const f of this.fx) {
      const t = (now - f.t0) / f.dur; if (t < 0) { if (f.kind === 'sink' || f.kind === 'die') { const p = this.hexCenter(f.hex); this.drawToken(c, p.x, p.y, f.unitType, f.owner, 0, {}); } continue; }
      const p = this.hexCenter(f.hex);
      if (f.kind === 'float') {
        c.globalAlpha = 1 - t; c.fillStyle = f.color || '#fff'; c.strokeStyle = PAL.ink; c.lineWidth = 3;
        c.font = `bold ${Math.round(sz * 0.7)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        const y = p.y - sz * 0.6 - t * sz * 1.2; c.strokeText(f.text, p.x, y); c.fillText(f.text, p.x, y); c.globalAlpha = 1;
      } else if (f.kind === 'sink') {
        c.save(); c.beginPath(); c.rect(p.x - sz, p.y - sz * 2, sz * 2, sz * 2 + sz * 0.35); c.clip();
        this.drawToken(c, p.x, p.y + t * sz * 1.1, f.unitType, f.owner, 0, { alpha: 1 - t * 0.6 }); c.restore();
        c.strokeStyle = PAL.foam; c.lineWidth = 1.5;
        for (let k = 0; k < 3; k++) { const bt = (t * 3 + k * 0.3) % 1; c.globalAlpha = 1 - bt; c.beginPath(); c.arc(p.x + (k - 1) * sz * 0.25, p.y - bt * sz * 0.9, sz * (0.06 + 0.05 * k), 0, 7); c.stroke(); }
        c.globalAlpha = 1;
      } else if (f.kind === 'die') {
        this.drawToken(c, p.x, p.y, f.unitType, f.owner, 0, { alpha: 1 - t });
      } else if (f.kind === 'hit') {
        c.strokeStyle = '#fff'; c.globalAlpha = 1 - t; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, sz * (0.5 + t * 0.6), 0, 7); c.stroke(); c.globalAlpha = 1;
      } else if (f.kind === 'ring') {
        c.strokeStyle = f.color; c.globalAlpha = 1 - t; c.lineWidth = 4; c.beginPath(); c.arc(p.x, p.y, sz * (0.4 + t * 1.2), 0, 7); c.stroke(); c.globalAlpha = 1;
      }
    }
  }

  drawDim(c, s, now) {
    const ov = this.ov; const sz = this.s;
    c.save(); c.fillStyle = 'rgba(10,25,32,0.45)'; c.beginPath(); c.rect(0, 0, this.w, this.h);
    const holes = Array.isArray(ov.highlight) ? ov.highlight : (ov.highlight >= 0 ? [ov.highlight] : []);
    for (const h of holes) { const p = this.hexCenter(h); for (let k = 5; k >= 0; k--) { const [a, b] = CORNER[k]; if (k === 5) c.moveTo(p.x + a * sz * 1.05, p.y + b * sz * 1.05); else c.lineTo(p.x + a * sz * 1.05, p.y + b * sz * 1.05); } c.closePath(); }
    c.fill('evenodd'); c.restore();
    for (const h of holes) {
      const p = this.hexCenter(h);
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.globalAlpha = 0.6 + 0.4 * Math.sin(now / 200);
      this.hexPath(c, p, sz * (1.02 + 0.05 * Math.sin(now / 200))); c.stroke(); c.globalAlpha = 1;
    }
  }
}
