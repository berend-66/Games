// Characters, spirits, shades, landmarks and map glyphs, all drawn with paths (DESIGN 8.4).
import { SPIRIT } from '../rules/spirits.js';
import { hueSprite, sprites } from './scene.js';

const TAU = Math.PI * 2;

// ---------------- wanderer ----------------
// (x, y) = feet. Returns the lantern's position.
// The bounce of the walk: o.walkEnv (0..1, 0 at both ends of a step) scales it so it starts and stops
// smoothly; plain o.walking is full strength.
const walkBob = (o, s) => (o.walkEnv ?? (o.walking ? 1 : 0)) * Math.abs(Math.sin((o.time || 0) * 10)) * 1.5 * s;
// Where drawWanderer hangs the lantern's flame, without drawing anything, so the map's lighting and the
// fireflies can use this frame's lantern rather than the last frame's.
export function lanternPoint(x, y, s, o = {}) {
  const t = o.time || 0, low = o.low || 0;
  const top = y - (36 - low * 8) * s - walkBob(o, s);
  const hx = x + 11 * s, hy = top + 13 * s;
  const ang = (o.reduced ? 0 : Math.sin(t * 2.1) * 0.1) + (o.swing || 0);
  return { x: hx + Math.sin(ang) * 7 * s, y: hy + Math.cos(ang) * 7 * s + 5 * s };
}
export function drawWanderer(ctx, x, y, s, o = {}) {
  const t = o.time || 0;
  const low = o.low || 0; // 0..1 crouch for slip
  ctx.save();
  ctx.globalAlpha = (o.alpha ?? 1) * (1 - 0.4 * low);
  const bob = walkBob(o, s);
  const sway = Math.sin(t * 1.6) * 1 * s;
  const top = y - (36 - low * 8) * s - bob;
  const cloak = o.ghost ? 'rgba(200,215,240,0.55)' : '#4a5684';
  const hat = o.ghost ? 'rgba(220,230,250,0.6)' : '#2e3658';
  // staff
  ctx.strokeStyle = o.ghost ? 'rgba(220,230,250,0.5)' : '#4a3b2c';
  ctx.lineWidth = 2 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 10 * s, top + 2 * s); ctx.lineTo(x - 12 * s, y + 1); ctx.stroke();
  // cloak
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.quadraticCurveTo(x + 9 * s, top + 8 * s, x + 13 * s + sway, y - bob * 0.3);
  ctx.quadraticCurveTo(x, y + 2 * s, x - 13 * s + sway, y - bob * 0.3);
  ctx.quadraticCurveTo(x - 9 * s, top + 8 * s, x, top);
  ctx.fill();
  // rim light: warm on the lantern side, a cool edge on the other, so the cloak reads against the night
  if (!o.ghost) {
    ctx.strokeStyle = 'rgba(150,170,220,0.45)'; ctx.lineWidth = 1 * s;
    ctx.beginPath(); ctx.moveTo(x - 1 * s, top + 1 * s); ctx.quadraticCurveTo(x - 9 * s, top + 8 * s, x - 13 * s + sway, y - bob * 0.3); ctx.stroke();
  }
  if (!o.ghost && o.lit !== false) {
    const warm = 0.55 + 0.35 * (o.glow ?? 1);
    ctx.strokeStyle = `rgba(255,190,120,${warm.toFixed(2)})`; ctx.lineWidth = 1.8 * s; ctx.beginPath(); ctx.moveTo(x + 1 * s, top + 1 * s); ctx.quadraticCurveTo(x + 9 * s, top + 8 * s, x + 13 * s + sway, y - bob * 0.3); ctx.stroke();
    ctx.fillStyle = 'rgba(255,170,90,0.16)';
    ctx.beginPath(); ctx.moveTo(x + 2 * s, top + 4 * s); ctx.quadraticCurveTo(x + 9 * s, top + 9 * s, x + 12 * s + sway, y - bob * 0.3 - 1); ctx.lineTo(x + 4 * s, y - 2 * s); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = o.ghost ? 'rgba(255,255,255,0.25)' : '#1a2036';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath(); ctx.moveTo(x + 2 * s, top + 8 * s); ctx.quadraticCurveTo(x + 4 * s, y - 12 * s, x + 2 * s + sway, y - 1); ctx.stroke();
  // face
  ctx.fillStyle = o.ghost ? 'rgba(255,255,255,0.7)' : '#e8d9c0';
  ctx.beginPath(); ctx.ellipse(x + 1.5 * s, top + 3.5 * s, 3 * s, 2.4 * s, 0, 0, TAU); ctx.fill();
  // hat: brim + bent crown
  ctx.fillStyle = hat;
  ctx.beginPath(); ctx.ellipse(x, top + 0.5 * s, 12 * s, 3.2 * s, -0.05, 0, TAU); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 6 * s, top);
  ctx.quadraticCurveTo(x - 2 * s, top - 10 * s, x + 4 * s + Math.sin(t * 1.2) * 0.8 * s, top - 16 * s);
  ctx.quadraticCurveTo(x + 2 * s, top - 7 * s, x + 6 * s, top);
  ctx.closePath(); ctx.fill();
  if (!o.ghost && o.lit !== false) { ctx.strokeStyle = 'rgba(255,200,140,0.6)'; ctx.lineWidth = 1.1 * s; ctx.beginPath(); ctx.ellipse(x, top + 0.5 * s, 12 * s, 3.2 * s, -0.05, -0.3, 1.4); ctx.stroke(); }
  // lantern on a line from the right hand
  const hx = x + 11 * s, hy = top + 13 * s;
  const ang = (o.reduced ? 0 : Math.sin(t * 2.1) * 0.1) + (o.swing || 0);
  const lx = hx + Math.sin(ang) * 7 * s, ly = hy + Math.cos(ang) * 7 * s;
  ctx.strokeStyle = o.ghost ? 'rgba(255,255,255,0.4)' : '#6b5a44'; ctx.lineWidth = 1 * s;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(lx, ly); ctx.stroke();
  ctx.fillStyle = o.ghost ? 'rgba(180,190,210,0.6)' : '#3d3226';
  roundRect(ctx, lx - 4 * s, ly, 8 * s, 10 * s, 2 * s); ctx.fill();
  if (!o.ghost && o.lit !== false) {
    ctx.fillStyle = o.gutter ? '#ffcf7a' : '#fff3c4';
    ctx.beginPath(); ctx.ellipse(lx, ly + 5 * s, 2.2 * s, 3 * s * (o.gutter ? 0.6 + 0.4 * Math.abs(Math.sin(t * 9)) : 1), 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
  return { x: lx, y: ly + 5 * s };
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

// ---------------- spirits ----------------
// Each shape is drawn in a 60-unit box centred on (0,0), feet near y=+24.
const SHAPES = {
  fox(p) {
    p.ellipse(0, 6, 11, 16, 0, 0, TAU);
    p.moveTo(-9, -12); p.lineTo(-11, -28); p.lineTo(-3, -17); p.lineTo(3, -17); p.lineTo(11, -28); p.lineTo(9, -12);
    p.quadraticCurveTo(0, -2, -9, -12);
    p.moveTo(8, 18); p.bezierCurveTo(30, 22, 34, -4, 22, -10); p.bezierCurveTo(30, 2, 24, 14, 6, 12); p.closePath();
  },
  owl(p) {
    p.ellipse(0, 2, 16, 21, 0, 0, TAU);
    p.moveTo(-13, -12); p.lineTo(-15, -24); p.lineTo(-6, -16); p.closePath();
    p.moveTo(13, -12); p.lineTo(15, -24); p.lineTo(6, -16); p.closePath();
  },
  moth(p) {
    p.ellipse(-13, -8, 14, 11, -0.5, 0, TAU); p.ellipse(13, -8, 14, 11, 0.5, 0, TAU);
    p.ellipse(-10, 9, 9, 8, 0.4, 0, TAU); p.ellipse(10, 9, 9, 8, -0.4, 0, TAU);
    p.ellipse(0, 0, 3, 13, 0, 0, TAU);
  },
  toad(p) {
    p.moveTo(-24, 18); p.quadraticCurveTo(-24, -6, 0, -6); p.quadraticCurveTo(24, -6, 24, 18); p.closePath();
    p.arc(-10, -6, 6, 0, TAU); p.moveTo(16, -6); p.arc(10, -6, 6, 0, TAU);
  },
  stag(p) {
    p.moveTo(-6, -4); p.lineTo(6, -4); p.lineTo(4, 18); p.quadraticCurveTo(0, 24, -4, 18); p.closePath();
    for (const sgn of [-1, 1]) {
      p.moveTo(sgn * 4, -4); p.lineTo(sgn * 10, -16); p.lineTo(sgn * 8, -28); p.lineTo(sgn * 11, -28); p.lineTo(sgn * 13, -18);
      p.lineTo(sgn * 20, -26); p.lineTo(sgn * 22, -24); p.lineTo(sgn * 15, -14); p.lineTo(sgn * 24, -14); p.lineTo(sgn * 24, -11); p.lineTo(sgn * 12, -10); p.lineTo(sgn * 7, -2); p.closePath();
    }
  },
  heron(p) {
    p.ellipse(4, 2, 14, 8, -0.3, 0, TAU);
    p.moveTo(-6, 0); p.bezierCurveTo(-14, -6, 2, -14, -6, -22); p.lineTo(-3, -24); p.bezierCurveTo(6, -14, -8, -8, -2, -2); p.closePath();
    p.moveTo(-6, -23); p.lineTo(-20, -20); p.lineTo(-5, -20); p.closePath();
    p.rect(1, 8, 1.6, 18); p.rect(7, 8, 1.6, 18);
  },
  bat(p) {
    p.moveTo(0, -6);
    p.quadraticCurveTo(-14, -18, -28, -10); p.quadraticCurveTo(-24, 0, -20, 4); p.quadraticCurveTo(-16, -2, -12, 6); p.quadraticCurveTo(-8, 0, -4, 8);
    p.lineTo(4, 8); p.quadraticCurveTo(8, 0, 12, 6); p.quadraticCurveTo(16, -2, 20, 4); p.quadraticCurveTo(24, 0, 28, -10); p.quadraticCurveTo(14, -18, 0, -6);
    p.moveTo(-5, -6); p.lineTo(-4, -13); p.lineTo(-1, -8); p.lineTo(1, -8); p.lineTo(4, -13); p.lineTo(5, -6); p.closePath();
  },
  hare(p) {
    p.ellipse(0, 10, 11, 14, 0, 0, TAU); p.ellipse(0, -8, 7, 7, 0, 0, TAU);
    p.ellipse(-4, -24, 3, 11, -0.15, 0, TAU); p.ellipse(4, -24, 3, 11, 0.15, 0, TAU);
  },
  boar(p) {
    p.moveTo(-24, 6); p.quadraticCurveTo(-18, -14, 6, -12); p.lineTo(22, 0); p.lineTo(18, 10); p.lineTo(-20, 12); p.closePath();
    p.rect(-16, 10, 4, 10); p.rect(8, 10, 4, 10);
    p.moveTo(18, 4); p.quadraticCurveTo(26, 2, 26, -8); p.quadraticCurveTo(22, 0, 16, 1); p.closePath();
  },
  spider(p) {
    p.rect(-0.6, -30, 1.2, 22);
    p.ellipse(0, -2, 6, 7, 0, 0, TAU); p.ellipse(0, 9, 8, 9, 0, 0, TAU);
  },
  otter(p) {
    p.moveTo(-24, 4); p.bezierCurveTo(-18, -12, 12, -14, 22, -2); p.quadraticCurveTo(26, 4, 20, 6);
    p.bezierCurveTo(10, -4, -10, -2, -18, 10); p.closePath();
    p.ellipse(22, -4, 5, 4, 0, 0, TAU);
    p.moveTo(-22, 6); p.quadraticCurveTo(-30, 10, -28, 16); p.quadraticCurveTo(-24, 10, -19, 9); p.closePath();
  },
  wolf(p) {
    p.moveTo(-12, 22); p.lineTo(-6, -8); p.lineTo(-8, -24); p.lineTo(-2, -14); p.lineTo(2, -14); p.lineTo(8, -24); p.lineTo(6, -8);
    p.lineTo(4, 0); p.lineTo(12, 22); p.closePath();
    p.moveTo(-2, -12); p.lineTo(0, -2); p.lineTo(2, -12);
    p.moveTo(10, 20); p.quadraticCurveTo(22, 18, 20, 6); p.quadraticCurveTo(18, 14, 8, 15); p.closePath();
  },
  crow(p) {
    p.ellipse(0, 2, 13, 10, -0.3, 0, TAU); p.ellipse(-10, -8, 7, 7, 0, 0, TAU);
    p.moveTo(-15, -10); p.lineTo(-28, -6); p.lineTo(-15, -4); p.closePath();
    p.moveTo(10, 4); p.lineTo(26, 12); p.lineTo(22, 4); p.closePath();
    p.rect(-2, 10, 1.5, 8); p.rect(3, 10, 1.5, 8); p.rect(-12, 18, 26, 2);
  },
};
const CORE = {
  owl: (ctx) => { ctx.beginPath(); ctx.arc(-6, -6, 4.5, 0, TAU); ctx.moveTo(10.5, -6); ctx.arc(6, -6, 4.5, 0, TAU); ctx.stroke(); },
  moth: (ctx) => { ctx.beginPath(); ctx.arc(-14, -8, 3.5, 0, TAU); ctx.moveTo(17.5, -8); ctx.arc(14, -8, 3.5, 0, TAU); ctx.stroke(); },
  toad: (ctx) => { ctx.beginPath(); ctx.arc(-10, -6, 2.2, 0, TAU); ctx.moveTo(12.2, -6); ctx.arc(10, -6, 2.2, 0, TAU); ctx.moveTo(-14, 6); ctx.quadraticCurveTo(0, 12, 14, 6); ctx.moveTo(-18, 18); ctx.lineTo(-22, 22); ctx.moveTo(18, 18); ctx.lineTo(22, 22); ctx.stroke(); },
  fox: (ctx) => { ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(-3, -11); ctx.moveTo(5, -12); ctx.lineTo(3, -11); ctx.moveTo(22, -8); ctx.quadraticCurveTo(28, 0, 24, 8); ctx.stroke(); },
  spider: (ctx) => { ctx.beginPath(); for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const a = -0.9 + k * 0.6; ctx.moveTo(0, 2); ctx.quadraticCurveTo(s * 12, -6 + k * 6, s * (16 + Math.cos(a) * 4), 4 + k * 5); } ctx.stroke(); },
};

export function drawSpirit(ctx, id, x, y, size, o = {}) {
  const sp = SPIRIT[id];
  const hue = o.color || (sp ? sp.hue : '#ffffff');
  const t = o.time || 0;
  const u = size / 60;
  const by = o.reduced ? 0 : Math.sin(t * 1.4 + (id || '').length) * 3 * u;
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  // halo
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(hueSprite(hue), x - size * 1.1, y - size * 1.1 + by, size * 2.2, size * 2.2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.translate(x, y + by); ctx.scale(u, u);
  const p = new Path2D();
  (SHAPES[id] || SHAPES.fox)(p);
  ctx.fillStyle = hue; ctx.globalAlpha = (o.alpha ?? 1) * 0.92;
  ctx.fill(p);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2; ctx.globalAlpha = (o.alpha ?? 1) * 0.6;
  ctx.stroke(p);
  if (CORE[id]) { ctx.strokeStyle = id === 'spider' ? hue : '#ffffff'; ctx.lineWidth = id === 'spider' ? 2 : 1.6; ctx.globalAlpha = o.alpha ?? 1; CORE[id](ctx); }
  ctx.restore();
  // motes
  if (!o.noMotes) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 6; k++) {
      const a = t * 0.7 + k * (TAU / 6);
      const mx = x + Math.cos(a) * size * 0.62, my = y + by + Math.sin(a) * size * 0.3 - size * 0.05;
      ctx.globalAlpha = (o.alpha ?? 1) * (0.4 + 0.4 * Math.sin(t * 3 + k));
      ctx.drawImage(hueSprite(hue), mx - 4, my - 4, 8, 8);
    }
    ctx.restore();
  }
}

// ---------------- shades ----------------
const SHADE_SHAPES = {
  gloamling(p) { p.moveTo(-26, 30); p.quadraticCurveTo(-30, -4, -14, -12); p.lineTo(-18, -30); p.lineTo(-6, -16); p.quadraticCurveTo(0, -18, 6, -16); p.lineTo(18, -30); p.lineTo(14, -12); p.quadraticCurveTo(30, -4, 26, 30); p.closePath(); },
  thornshade(p) { for (let k = 0; k < 9; k++) { const a = k * 0.7; p.moveTo(0, 0); p.lineTo(Math.cos(a) * 40, Math.sin(a) * 30); p.lineTo(Math.cos(a + 0.25) * 18, Math.sin(a + 0.25) * 14); } p.ellipse(0, 4, 24, 22, 0, 0, TAU); },
  mirelurker(p) { p.moveTo(-50, 30); p.quadraticCurveTo(-40, -10, 0, -12); p.quadraticCurveTo(40, -10, 50, 30); p.closePath(); for (let k = -4; k <= 4; k++) { p.moveTo(k * 9 - 2, -8); p.lineTo(k * 10, -34 - Math.abs(k) * -2); p.lineTo(k * 9 + 2, -8); } },
  falselantern(p) { p.moveTo(-8, 40); p.lineTo(-6, -20); p.quadraticCurveTo(0, -34, 6, -20); p.lineTo(8, 40); p.closePath(); p.ellipse(0, -30, 7, 9, 0, 0, TAU); p.moveTo(5, -6); p.lineTo(24, -2); p.lineTo(24, 2); p.lineTo(5, 0); p.closePath(); },
  sentinel(p) { p.moveTo(-18, 42); p.lineTo(-16, -4); p.lineTo(-26, -16); p.lineTo(-20, -26); p.lineTo(20, -26); p.lineTo(26, -16); p.lineTo(16, -4); p.lineTo(18, 42); p.closePath(); p.rect(-26, 42, 52, 8); },
  echo(p) { p.moveTo(0, -30); p.quadraticCurveTo(12, -18, 20, 36); p.quadraticCurveTo(0, 40, -20, 36); p.quadraticCurveTo(-12, -18, 0, -30); p.ellipse(0, -30, 18, 5, 0, 0, TAU); p.moveTo(-8, -32); p.quadraticCurveTo(-2, -44, 6, -50); p.quadraticCurveTo(2, -40, 8, -32); p.closePath(); },
  galewraith(p) { for (let k = 0; k < 5; k++) { const y = -24 + k * 12; p.moveTo(-14, y); p.bezierCurveTo(10, y - 8, 30, y + 6, 56, y - 2 + k); p.lineTo(56, y + 3 + k); p.bezierCurveTo(30, y + 12, 10, y, -14, y + 7); p.closePath(); } p.ellipse(-14, -4, 14, 26, 0, 0, TAU); },
  stalker(p) { p.ellipse(0, -18, 12, 10, 0, 0, TAU); for (const s of [-1, 1]) { p.moveTo(s * 6, -12); p.lineTo(s * 26, 6); p.lineTo(s * 30, 46); p.lineTo(s * 27, 46); p.lineTo(s * 22, 8); p.lineTo(s * 4, -8); p.closePath(); p.moveTo(s * 2, -10); p.lineTo(s * 10, 18); p.lineTo(s * 12, 46); p.lineTo(s * 9, 46); p.lineTo(s * 6, 20); p.lineTo(0, -6); p.closePath(); } },
  hound(p) { p.moveTo(-40, -4); p.quadraticCurveTo(-10, -16, 20, -8); p.lineTo(30, -22); p.lineTo(34, -18); p.lineTo(44, -12); p.lineTo(40, -4); p.lineTo(26, 0); p.quadraticCurveTo(10, 8, -30, 8); p.closePath(); for (const x of [-30, -20, 14, 22]) p.rect(x, 4, 4, 26); p.moveTo(-40, -4); p.quadraticCurveTo(-52, -10, -54, -22); p.quadraticCurveTo(-48, -10, -38, 2); p.closePath(); },
  unlit(p) { p.ellipse(0, 0, 40, 46, 0, 0, TAU); },
  longdark(p) { p.moveTo(-200, -120); p.lineTo(200, -120); p.lineTo(200, 0); p.bezierCurveTo(120, 40, 60, -10, 0, 30); p.bezierCurveTo(-60, -10, -120, 40, -200, 0); p.closePath(); },
};
const EYES = { gloamling: [[-8, 0], [8, 0]], thornshade: [[-7, 0], [7, 0]], mirelurker: [[-10, 2], [10, 2]], falselantern: [[-3, -31], [3, -31]],
  sentinel: null, echo: [[-4, -20], [4, -20]], galewraith: [[-19, -12], [-9, -12]], stalker: [[-4, -19], [4, -19]], hound: [[30, -12], [36, -12]], unlit: null, longdark: null };

export function drawShade(ctx, id, x, y, size, o = {}) {
  const t = o.time || 0;
  const u = size / 100;
  const scale = (o.loom ? 1.25 : 1) * (o.great ? 1.25 : 1);
  const jit = o.waver && !o.reduced ? Math.sin(t * 31) * 2 : 0;
  const p = new Path2D();
  (SHADE_SHAPES[id] || SHADE_SHAPES.gloamling)(p);
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.translate(x + jit, y + (o.reduced ? 0 : Math.sin(t * 1.1) * 2));
  ctx.scale(u * scale, u * scale);
  if (id === 'echo') ctx.scale(-1, 1);
  // soft edge: a larger copy at half alpha, then the crisp body
  ctx.save(); ctx.scale(1.08, 1.08); ctx.globalAlpha = (o.alpha ?? 1) * 0.5; ctx.fillStyle = '#05060c'; ctx.fill(p); ctx.restore();
  ctx.fillStyle = '#05060c'; ctx.fill(p);
  if (id === 'hound') { ctx.strokeStyle = 'rgba(232,240,255,0.7)'; ctx.lineWidth = 1.5 / (u * scale); ctx.stroke(p); }
  if (id === 'falselantern') { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(hueSprite('#9be08a'), 14, -16, 28, 28); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#b9ff9a'; ctx.fillRect(25, -4, 4, 6); }
  if (o.waver) { // cracks of sky colour
    ctx.strokeStyle = o.crack || 'rgba(120,150,210,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(-2, 0); ctx.lineTo(-8, 10); ctx.lineTo(0, 22); ctx.moveTo(8, -14); ctx.lineTo(4, -2); ctx.lineTo(12, 6); ctx.stroke();
  }
  const eyes = EYES[id];
  if (eyes) {
    ctx.fillStyle = '#e8f0ff';
    const blink = Math.sin(t * 0.7) > 0.97 ? 0.2 : 1;
    for (const [ex, ey] of eyes) { ctx.beginPath(); ctx.ellipse(ex, ey, 2.6, 2.2 * blink, 0, 0, TAU); ctx.fill(); }
  }
  if (o.great) {
    ctx.fillStyle = '#bfc8e6';
    ctx.beginPath(); ctx.moveTo(-16, -40); ctx.lineTo(-12, -52); ctx.lineTo(-6, -44); ctx.lineTo(0, -56); ctx.lineTo(6, -44); ctx.lineTo(12, -52); ctx.lineTo(16, -40); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Banish: 12 fragments that fade upward.
export function drawFragments(ctx, x, y, size, p) {
  ctx.save();
  ctx.fillStyle = '#05060c';
  for (let k = 0; k < 12; k++) {
    const a = k * 0.52;
    const fx = x + Math.cos(a) * size * 0.25 * (1 + p * 2), fy = y + Math.sin(a) * size * 0.2 - p * size * 0.9 * (0.5 + (k % 3) * 0.25);
    ctx.globalAlpha = Math.max(0, 1 - p);
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + 8, fy + 3); ctx.lineTo(fx + 2, fy + 10); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ---------------- landmarks ----------------
export function drawLandmark(ctx, kind, x, y, size, o = {}) {
  const u = size / 60, t = o.time || 0;
  ctx.save(); ctx.translate(x, y); ctx.scale(u, u);
  if (kind === 'well') {
    ctx.fillStyle = '#2a3142'; ctx.beginPath(); ctx.ellipse(0, 10, 26, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#0b1220'; ctx.beginPath(); ctx.ellipse(0, 8, 19, 6.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(220,230,255,0.8)'; ctx.beginPath(); ctx.ellipse(-4, 8, 5, 2, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a4256'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-20, 8); ctx.lineTo(-20, -18); ctx.lineTo(20, -18); ctx.lineTo(20, 8); ctx.stroke();
  } else if (kind === 'shrine') {
    ctx.fillStyle = '#2c2a33'; ctx.fillRect(-3, -6, 6, 30);
    ctx.fillStyle = '#3a3540'; ctx.fillRect(-12, -20, 24, 16);
    ctx.fillStyle = '#1c1a22'; ctx.beginPath(); ctx.moveTo(-18, -20); ctx.lineTo(0, -32); ctx.lineTo(18, -20); ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(hueSprite('#ffb648'), -16, -28, 32, 32); ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffd28a'; ctx.fillRect(-3, -16, 6, 8);
  } else if (kind === 'waystone' || kind === 'gate') {
    ctx.fillStyle = '#2b3242';
    ctx.beginPath(); ctx.moveTo(-12, 24); ctx.lineTo(-10, -26); ctx.quadraticCurveTo(0, -34, 10, -24); ctx.lineTo(13, 24); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(160,175,205,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); for (let a = 0; a < 12; a += 0.3) ctx.lineTo(Math.cos(a) * a * 0.7, -8 + Math.sin(a) * a * 0.7); ctx.stroke();
    ctx.fillStyle = '#11151f'; ctx.fillRect(-4, -22, 8, 8);
    if (o.lit) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(hueSprite('#ffb648'), -18, -36, 36, 36); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#ffe2a0'; ctx.fillRect(-2, -20, 4, 5); }
  } else if (kind === 'threshold') {
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(sprites.sun, -26, -40, 52, 60); ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#d8dce4'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-18, 26); ctx.quadraticCurveTo(-20, -36, 4, -30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18, 26); ctx.quadraticCurveTo(20, -36, -4, -30); ctx.stroke();
    ctx.strokeStyle = '#2a2e38'; ctx.lineWidth = 1.5;
    for (const yy of [10, -6, -18]) { ctx.beginPath(); ctx.moveTo(-20, yy); ctx.lineTo(-16, yy); ctx.moveTo(16, yy); ctx.lineTo(20, yy); ctx.stroke(); }
  }
  ctx.restore();
}

// ---------------- map glyphs (2-colour, radius ~12) ----------------
export function drawGlyph(ctx, type, x, y, r, o = {}) {
  ctx.save(); ctx.translate(x, y);
  const pale = o.color || '#e9e4d4';
  ctx.fillStyle = pale; ctx.strokeStyle = pale; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const k = r / 12;
  ctx.scale(k, k);
  switch (type) {
    case 'tale':
      ctx.beginPath(); ctx.moveTo(0, -5); ctx.quadraticCurveTo(-5, -8, -10, -6); ctx.lineTo(-10, 6); ctx.quadraticCurveTo(-5, 4, 0, 7);
      ctx.quadraticCurveTo(5, 4, 10, 6); ctx.lineTo(10, -6); ctx.quadraticCurveTo(5, -8, 0, -5); ctx.lineTo(0, 7); ctx.stroke(); break;
    case 'shade':
      ctx.fillStyle = '#0a0b12'; ctx.beginPath(); ctx.moveTo(-8, 9); ctx.quadraticCurveTo(-10, -2, -5, -4); ctx.lineTo(-8, -11); ctx.lineTo(-2, -6); ctx.lineTo(2, -6); ctx.lineTo(8, -11); ctx.lineTo(5, -4); ctx.quadraticCurveTo(10, -2, 8, 9); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(232,240,255,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#e8f0ff'; ctx.fillRect(-4, -1, 2.5, 2); ctx.fillRect(1.5, -1, 2.5, 2); break;
    case 'well':
      ctx.beginPath(); ctx.ellipse(0, 3, 10, 5, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, 3, 5, 2.4, 0, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-8, 1); ctx.lineTo(-8, -8); ctx.lineTo(8, -8); ctx.lineTo(8, 1); ctx.stroke(); break;
    case 'shrine':
      ctx.beginPath(); ctx.moveTo(-9, -3); ctx.lineTo(0, -10); ctx.lineTo(9, -3); ctx.stroke(); ctx.strokeRect(-6, -3, 12, 8); ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, 10); ctx.stroke();
      ctx.fillStyle = '#ffb648'; ctx.fillRect(-2, -1, 4, 4); break;
    case 'spirit':
      ctx.fillStyle = o.hue || '#cfd6ff';
      ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 4 : 10; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); break;
    case 'waystone':
      ctx.beginPath(); ctx.moveTo(-5, 10); ctx.lineTo(-4, -9); ctx.quadraticCurveTo(0, -12, 4, -8); ctx.lineTo(6, 10); ctx.closePath(); ctx.stroke(); ctx.fillStyle = '#ffb648'; ctx.fillRect(-1.5, -5, 3, 3); break;
    case 'threshold':
      ctx.strokeStyle = '#ffe2a8'; ctx.beginPath(); ctx.moveTo(-8, 10); ctx.quadraticCurveTo(-9, -12, 1, -10); ctx.moveTo(8, 10); ctx.quadraticCurveTo(9, -12, -1, -10); ctx.stroke(); break;
    default:
      ctx.font = 'bold 15px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha *= o.strong ? 0.95 : 0.6; ctx.fillText('?', 0, 1); break;
  }
  ctx.restore();
}

// Small portrait canvas for DOM cards.
export function spiritPortrait(id, size = 64, time = 0) {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = size * dpr; c.style.width = c.style.height = size + 'px';
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  drawSpirit(g, id, size / 2, size / 2 + 2, size * 0.62, { time, noMotes: true });
  return c;
}

// A small prop for a tale scene, chosen by the tale's subject.
const PROP = {
  lamp: ['treelamp', 'waysidelamp', 'skyplatform', 'lamproom', 'beacon', 'glasssaint'],
  stone: ['tally', 'stair', 'goattrack'],
  signpost: ['signpost'],
  cairn: ['cairn'],
  gate: ['chainedgate', 'dryshaft'],
  bell: ['ferry', 'windharp'],
  kiln: ['kiln'],
  camp: ['coldcamp'],
  cart: ['pedlar', 'scribe'],
  water: ['mirrorpool', 'sunkenroad', 'drownedshrine', 'frogs', 'marshlights', 'frostmeadow'],
  tree: ['windfall', 'struck', 'birchfaces', 'birdsong', 'whitedeer'],
  figure: ['leechwife', 'otherwanderer', 'tollshade', 'sleepingspirit', 'mothtoll', 'fireflycourt'],
};
export const PROP_KINDS = Object.keys(PROP);
export function propKind(taleId) { return Object.keys(PROP).find((k) => PROP[k].includes(taleId)) || 'stone'; }
// Tale props stand on the stage ground and catch the lantern from the left (where the wanderer stands).
export function drawTaleProp(ctx, taleId, x, y, size, o = {}) {
  const kind = propKind(taleId);
  const u = size / 60, t = o.time || 0;
  ctx.save(); ctx.translate(x, y); ctx.scale(u, u); ctx.globalAlpha = o.alpha ?? 1;
  ctx.fillStyle = 'rgba(8,10,18,0.55)';
  ctx.beginPath(); ctx.ellipse(4, 27, 34, 6, 0, 0, TAU); ctx.fill();
  const body = ctx.createLinearGradient(-30, 0, 30, 0);
  body.addColorStop(0, '#4a4650'); body.addColorStop(0.45, '#2c3346'); body.addColorStop(1, '#1b2132');
  ctx.fillStyle = body;
  const rim = ctx.createLinearGradient(-30, 0, 30, 0);
  rim.addColorStop(0, 'rgba(255,196,130,0.85)'); rim.addColorStop(0.5, 'rgba(255,196,130,0.25)'); rim.addColorStop(1, 'rgba(170,185,220,0.25)');
  ctx.strokeStyle = rim; ctx.lineWidth = 1.6;
  const shape = (f) => { ctx.beginPath(); f(); ctx.fill(); ctx.stroke(); };
  if (kind === 'lamp') {
    shape(() => { ctx.rect(-2, -20, 4, 46); ctx.rect(-2, -20, 14, 3); });
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(hueSprite('#ffb648'), -2, -26, 28, 28); ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffe2a0'; ctx.fillRect(9, -16, 5, 7);
  } else if (kind === 'stone') {
    shape(() => { ctx.moveTo(-14, 26); ctx.lineTo(-11, -4); ctx.quadraticCurveTo(-4, -16, 6, -12); ctx.lineTo(13, -2); ctx.lineTo(15, 26); ctx.closePath(); });
    ctx.strokeStyle = 'rgba(255,200,150,0.35)'; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-7 + k * 3, 4); ctx.lineTo(-7 + k * 3, 13); ctx.stroke(); }
  } else if (kind === 'signpost') {
    shape(() => { ctx.rect(-2.5, -26, 5, 52); });
    shape(() => { ctx.moveTo(-22, -22); ctx.lineTo(10, -24); ctx.lineTo(16, -19); ctx.lineTo(10, -14); ctx.lineTo(-22, -13); ctx.closePath(); });
    shape(() => { ctx.moveTo(20, -8); ctx.lineTo(-10, -10); ctx.lineTo(-16, -5); ctx.lineTo(-10, 0); ctx.lineTo(20, 0); ctx.closePath(); });
  } else if (kind === 'cairn') {
    for (const [cx, cy, rx, ry] of [[-10, 20, 12, 7], [9, 21, 11, 6], [0, 10, 13, 6], [-2, 0, 10, 5], [1, -8, 7, 4], [0, -14, 4, 3]]) shape(() => ctx.ellipse(cx, cy, rx, ry, 0.1, 0, TAU));
  } else if (kind === 'gate') {
    shape(() => { ctx.rect(-24, -18, 6, 44); ctx.rect(18, -18, 6, 44); });
    ctx.strokeStyle = 'rgba(255,200,150,0.5)'; ctx.lineWidth = 1.8;
    for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-17 + k * 8.5, -12); ctx.lineTo(-17 + k * 8.5, 26); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-18, -12); ctx.quadraticCurveTo(0, -22, 18, -12); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,205,215,0.7)'; ctx.setLineDash([3, 2]);
    ctx.beginPath(); ctx.moveTo(-18, 4); ctx.quadraticCurveTo(0, 12, 18, 2); ctx.stroke(); ctx.setLineDash([]);
  } else if (kind === 'bell') {
    shape(() => { ctx.rect(-3, -26, 6, 52); ctx.rect(-3, -26, 22, 4); });
    const sw = Math.sin(t * 1.4) * 0.15;
    ctx.save(); ctx.translate(15, -22); ctx.rotate(sw);
    shape(() => { ctx.moveTo(-6, 4); ctx.quadraticCurveTo(-6, -2, 0, -2); ctx.quadraticCurveTo(6, -2, 6, 4); ctx.lineTo(8, 12); ctx.lineTo(-8, 12); ctx.closePath(); });
    ctx.restore();
  } else if (kind === 'kiln') {
    shape(() => { ctx.moveTo(-24, 26); ctx.quadraticCurveTo(-24, -12, 0, -14); ctx.quadraticCurveTo(24, -12, 24, 26); ctx.closePath(); });
    ctx.fillStyle = '#120c08'; ctx.beginPath(); ctx.ellipse(0, 18, 8, 8, 0, Math.PI, 0); ctx.rect(-8, 18, 16, 8); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = (o.alpha ?? 1) * (0.6 + 0.2 * Math.sin(t * 5)); ctx.drawImage(hueSprite('#ff7a3a'), -14, 6, 28, 24); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = o.alpha ?? 1;
    ctx.fillStyle = 'rgba(200,205,215,0.12)'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(4 + k * 3 + Math.sin(t + k) * 2, -20 - k * 8 - (t * 6 % 8), 4 + k, 0, TAU); ctx.fill(); }
  } else if (kind === 'camp') {
    // a cold camp: a rolled bedroll, a ring of stones round dead black sticks, a lantern on its side, unlit
    shape(() => { ctx.ellipse(-14, 18, 15, 6, -0.08, 0, TAU); });
    ctx.strokeStyle = 'rgba(255,200,150,0.35)'; for (const bx of [-22, -14, -6]) { ctx.beginPath(); ctx.moveTo(bx, 13); ctx.lineTo(bx + 1, 23); ctx.stroke(); }
    ctx.fillStyle = '#3a3d48'; for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; ctx.beginPath(); ctx.ellipse(14 + Math.cos(a) * 10, 22 + Math.sin(a) * 3.5, 3, 2, 0, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#151518'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(8, 22); ctx.lineTo(20, 18); ctx.moveTo(9, 18); ctx.lineTo(19, 23); ctx.stroke();
    ctx.fillStyle = 'rgba(200,205,215,0.10)'; ctx.beginPath(); ctx.arc(15 + Math.sin(t) * 1.5, 10 - (t * 3 % 8), 3, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(28, 20); ctx.rotate(1.35); ctx.fillStyle = '#2c3346'; ctx.strokeStyle = 'rgba(170,185,220,0.45)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-4, -6, 8, 10); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -8, 3, Math.PI, 0); ctx.stroke(); ctx.restore();
  } else if (kind === 'cart') {
    shape(() => { ctx.rect(-26, -6, 40, 18); ctx.moveTo(-26, -6); ctx.quadraticCurveTo(-6, -26, 14, -6); ctx.closePath(); });
    ctx.strokeStyle = 'rgba(255,200,150,0.55)'; ctx.lineWidth = 1.6;
    for (const wx of [-16, 6]) { ctx.beginPath(); ctx.arc(wx, 18, 8, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.moveTo(wx - 8, 18); ctx.lineTo(wx + 8, 18); ctx.moveTo(wx, 10); ctx.lineTo(wx, 26); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(14, 6); ctx.lineTo(30, 14); ctx.stroke();
  } else if (kind === 'water') {
    const g = ctx.createLinearGradient(0, 14, 0, 30); g.addColorStop(0, '#2e4570'); g.addColorStop(1, '#0b1220');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 22, 30, 8, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(230,236,255,0.5)'; ctx.beginPath(); ctx.ellipse(0, 22, 18 + Math.sin(t * 2) * 3, 4, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(255,214,160,0.5)'; ctx.fillRect(-20, 21, 9, 1.4);
    for (let k = -3; k <= 3; k += 2) { ctx.fillStyle = '#2a3346'; ctx.fillRect(-30 + (k + 3) * 2, 6 - Math.abs(k) * 2, 1.6, 18); }
  } else if (kind === 'tree') {
    shape(() => { ctx.moveTo(-8, 26); ctx.lineTo(-5, -14); ctx.lineTo(-14, -26); ctx.lineTo(-3, -18); ctx.lineTo(2, -30); ctx.lineTo(4, -16); ctx.lineTo(14, -22); ctx.lineTo(6, -10); ctx.lineTo(9, 26); ctx.closePath(); });
  } else {
    // a seated or standing stranger: a cloaked shape with a pale face
    shape(() => { ctx.moveTo(0, -14); ctx.quadraticCurveTo(14, 0, 16, 26); ctx.lineTo(-16, 26); ctx.quadraticCurveTo(-14, 0, 0, -14); });
    shape(() => ctx.ellipse(0, -16, 12, 3, 0, 0, TAU));
    ctx.fillStyle = 'rgba(232,220,200,0.85)'; ctx.beginPath(); ctx.ellipse(-2, -11, 3, 2.4, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
