// Node graph layout, drawing and hit-testing (DESIGN 8.3).
import { drawGlyph, drawLandmark } from './actors.js';
import { sprites } from './scene.js';
import { SPIRIT } from '../rules/spirits.js';
import { shadeStats } from '../rules/shades.js';

const LANES = [0.22, 0.5, 0.78];

export function mapLayout(S, g, geom) {
  const region = Math.min(S.region, 4);
  const R = S.map.regions[region];
  const usable = geom.bottom - geom.top;
  const spacing = Math.min(86, (usable - 40) / 6.2);
  const yOf = (k) => geom.bottom - 26 - (k + 1) * spacing;
  const pos = {};
  R.rows.forEach((row, k) => row.forEach((id) => { const n = S.map.nodes[id]; pos[id] = { x: geom.colX + geom.colW * LANES[n.lane], y: yOf(k) }; }));
  pos[R.waystone] = { x: geom.colX + geom.colW * 0.5, y: yOf(5) - 6 };
  const start = { x: geom.colX + geom.colW * 0.5, y: yOf(-1) + 8 };
  return { region, pos, start, spacing, startId: region === 0 ? null : 'w' + (region - 1) };
}

export function nodeXY(L, id) {
  if (id === null || id === undefined || id === L.startId || !L.pos[id]) return L.start;
  return L.pos[id];
}

// Region tints for the map: a faint wash behind the nodes so the five regions read apart.
const TINT = ['rgba(255,150,80,0.05)', 'rgba(90,170,150,0.06)', 'rgba(170,160,200,0.06)', 'rgba(150,180,230,0.06)', 'rgba(230,235,240,0.06)'];
// The wash only changes from top to bottom, so it is painted once per region into a strip one pixel wide
// and stretched over the map (much less work than filling a gradient on every frame).
const washStrips = [];
function washStrip(region) {
  if (!washStrips[region]) {
    const c = document.createElement('canvas');
    c.width = 1; c.height = 64;
    const g = c.getContext('2d');
    const wash = g.createLinearGradient(0, 0, 0, 64);
    wash.addColorStop(0, 'rgba(0,0,0,0)'); wash.addColorStop(0.5, TINT[region]); wash.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = wash; g.fillRect(0, 0, 1, 64);
    washStrips[region] = c;
  }
  return washStrips[region];
}
// How lit a point is by the lantern: 1 inside the glow, falling off to 0 outside it.
function litAt(o, p) {
  if (!o.lantern || !o.glow) return 0;
  const d = Math.hypot(p.x - o.lantern.x, p.y - o.lantern.y);
  return Math.max(0, Math.min(1, 1.25 - d / (o.glow * 1.4)));
}
function dotted(ctx, a, b, color, width, gap = 6) {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.setLineDash([2, gap]);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.setLineDash([]);
}

export function drawMap(ctx, S, L, o) {
  const N = S.map.nodes;
  const R = S.map.regions[L.region];
  const reach = new Set(o.reachable || []);
  const fox = S.pacts.includes('fox');
  const cur = S.pos && S.map.nodes[S.pos] && S.map.nodes[S.pos].region === L.region ? S.pos : null;
  // on a very short screen the rows close up: the node discs shrink with them so they never stack
  const k = Math.max(0.55, Math.min(1, L.spacing / 54));
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.lineCap = 'round';
  // region wash
  const top = L.pos[R.waystone].y - 40, bot = L.start.y + 30;
  ctx.drawImage(washStrip(L.region), L.start.x - 260, top, 520, bot - top);
  const edgeA = (a, b) => 0.32 + 0.4 * Math.max(litAt(o, a), litAt(o, b)); // brighter inside the lantern's reach
  // edges from the start point
  for (const id of R.rows[0]) {
    const on = reach.has(id) && !cur;
    const vis = N[id].visited;
    dotted(ctx, L.start, L.pos[id], vis ? 'rgba(255,214,150,0.8)' : on ? 'rgba(240,234,218,0.75)' : `rgba(170,180,205,${edgeA(L.start, L.pos[id]).toFixed(2)})`, vis ? 2.4 : 2);
  }
  for (const row of R.rows) for (const id of row) {
    const n = N[id];
    for (const t of n.out) {
      const vis = n.visited && N[t].visited;
      const on = id === cur && reach.has(t);
      const hi = o.selected === t && id === cur;
      const q = L.pos[t] || nodeXY(L, t);
      dotted(ctx, L.pos[id], q, hi ? 'rgba(255,214,150,0.95)' : vis ? 'rgba(255,214,150,0.8)' : on ? 'rgba(240,234,218,0.78)' : `rgba(170,180,205,${edgeA(L.pos[id], q).toFixed(2)})`, hi || vis ? 2.6 : 2);
    }
    if (fox) for (const t of n.foxOut) {
      const on = id === cur && reach.has(t);
      dotted(ctx, L.pos[id], L.pos[t], on ? 'rgba(255,154,74,0.95)' : 'rgba(255,154,74,0.4)', on ? 2.4 : 1.6, 4);
    }
  }
  // waystone / threshold
  const w = N[R.waystone];
  const wp = L.pos[R.waystone];
  drawLandmark(ctx, w.type === 'threshold' ? 'threshold' : 'waystone', wp.x, wp.y, 46, { time: o.time, lit: w.visited });
  if (reach.has(R.waystone)) ringPulse(ctx, wp.x, wp.y + 6, 28, o.time, o.selected === R.waystone);
  // start marker
  if (L.region === 0) drawLandmark(ctx, 'gate', L.start.x, L.start.y - 8, 30, { time: o.time, lit: true });
  else drawLandmark(ctx, 'waystone', L.start.x, L.start.y - 8, 30, { time: o.time, lit: true });
  // nodes
  for (const row of R.rows) for (const id of row) {
    const n = N[id];
    const p = L.pos[id];
    if (n.foxSeen && n.foxfire && !n.foxTaken) {
      const pulse = 0.75 + 0.25 * Math.sin(o.time * 3 + n.lane);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (o.alpha ?? 1) * pulse;
      ctx.drawImage(sprites.fox, p.x - 40 * k, p.y - 34 * k, 80 * k, 68 * k);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = o.alpha ?? 1;
    }
    const dim = n.visited && id !== cur;
    const lit = litAt(o, p);
    ctx.globalAlpha = (o.alpha ?? 1) * (dim ? 0.45 : 1);
    ctx.fillStyle = n.revealed ? 'rgba(14,19,34,0.92)' : 'rgba(10,13,24,0.9)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 22 * k, 15 * k, 0, 0, Math.PI * 2); ctx.fill();
    if (lit > 0.05) { ctx.fillStyle = `rgba(255,190,120,${(0.12 * lit).toFixed(3)})`; ctx.fill(); }
    ctx.strokeStyle = n.revealed ? `rgba(215,220,235,${(0.65 + 0.3 * lit).toFixed(2)})` : `rgba(110,124,160,${(0.75 + 0.25 * lit).toFixed(2)})`; ctx.lineWidth = 1.6;
    ctx.stroke();
    if (n.revealed) {
      const hue = n.type === 'spirit' && n.detail && n.spiritId ? SPIRIT[n.spiritId].hue : undefined;
      drawGlyph(ctx, n.type, p.x, p.y, 11 * k, { hue });
      if (n.type === 'shade' && n.great) {
        ctx.fillStyle = '#bfc8e6';
        ctx.beginPath(); ctx.moveTo(p.x - 7, p.y - 14); ctx.lineTo(p.x - 5, p.y - 20); ctx.lineTo(p.x - 2, p.y - 16); ctx.lineTo(p.x, p.y - 22); ctx.lineTo(p.x + 2, p.y - 16); ctx.lineTo(p.x + 5, p.y - 20); ctx.lineTo(p.x + 7, p.y - 14); ctx.closePath(); ctx.fill();
      }
      if (n.type === 'shade' && n.detail) {
        const d = shadeStats(n.shadeId, n.great, S.tier).dread;
        badge(ctx, p.x + 19 * k, p.y - 11 * k, String(d));
      }
    } else drawGlyph(ctx, '?', p.x, p.y, 11 * k, { color: lit > 0.3 ? '#c4cadb' : '#9aa3b8', strong: true });
    ctx.globalAlpha = o.alpha ?? 1;
    if (reach.has(id)) ringPulse(ctx, p.x, p.y, 25 * k, o.time, o.selected === id);
  }
  // light preview: the nodes the chosen light would reveal from the selected path (dashed warm rings),
  // and the ones Bright would also show in detail (a second ring)
  if (o.preview) {
    const pv = o.preview;
    ctx.save();
    ctx.setLineDash([4, 4]); ctx.lineDashOffset = -o.time * 8;
    for (const id of pv.reveal) { const p = L.pos[id]; if (!p) continue; ctx.strokeStyle = 'rgba(255,214,150,0.85)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(p.x, p.y, 28 * k, 20 * k, 0, 0, Math.PI * 2); ctx.stroke(); }
    for (const id of pv.detail) { const p = L.pos[id]; if (!p) continue; ctx.strokeStyle = 'rgba(255,240,200,0.6)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(p.x, p.y, 33 * k, 24 * k, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]);
    if (pv.gather) { const p = L.pos[pv.node]; if (p) { ctx.strokeStyle = 'rgba(125,255,176,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(p.x, p.y, 31 * k, 22 * k, 0, 0, Math.PI * 2); ctx.stroke(); } }
    ctx.restore();
  }
  ctx.restore();
}

function badge(ctx, x, y, text) {
  ctx.fillStyle = '#2a1416'; ctx.strokeStyle = '#ff8a7a'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffd6cf'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

function ringPulse(ctx, x, y, r, t, sel) {
  const a = sel ? 0.95 : 0.35 + 0.3 * Math.sin(t * 3.2);
  ctx.strokeStyle = sel ? `rgba(255,214,150,${a})` : `rgba(255,214,150,${a})`;
  ctx.lineWidth = sel ? 2.6 : 1.6;
  ctx.beginPath(); ctx.ellipse(x, y, r + (sel ? 3 : 0), r * 0.7 + (sel ? 2 : 0), 0, 0, Math.PI * 2); ctx.stroke();
}
