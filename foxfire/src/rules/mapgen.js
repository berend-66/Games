// Map generator (DESIGN 11.2). Pure function of the seed string.
import { C } from './constants.js';
import { generator, makeStream } from './rng.js';
import { REGION_SHADES } from './shades.js';
import { TALES } from './tales.js';
import { BOON_IDS } from './boons.js';
import { SPIRIT_IDS } from './spirits.js';

export const nodeId = (region, row, lane) => `n${region}_${row}_${lane}`;
export const wayId = (region) => `w${region}`;

// Fewest shades on any path from row 0 to the waystone, and one such path (DESIGN 15: fairness).
export function leastShadePath(rows, nodes) {
  const best = {}, via = {};
  for (let row = rows.length - 1; row >= 0; row--) for (const n of rows[row]) {
    const s = n.type === 'shade' ? 1 : 0;
    if (row === rows.length - 1) { best[n.id] = s; via[n.id] = null; continue; }
    let m = null;
    for (const o of n.out) if (m === null || best[o] < best[m]) m = o;
    best[n.id] = s + best[m]; via[n.id] = m;
  }
  let start = rows[0][0];
  for (const n of rows[0]) if (best[n.id] < best[start.id]) start = n;
  const path = [];
  for (let id = start.id; id; id = via[id]) path.push(nodes[id]);
  return { shades: best[start.id], path };
}
function limitForcedShades(rows, all, nodes, g, r) {
  const limit = C.maxForcedShades[g];
  for (let guard = 0; guard < 12; guard++) {
    const { shades, path } = leastShadePath(rows, nodes);
    if (shades <= limit) break;
    const s = path.find((n) => n.type === 'shade' && !n.great) || path.find((n) => n.type === 'shade');
    if (s.great) {
      s.great = false;
      const others = all.filter((n) => n.type === 'shade' && n.row >= 2 && n !== s && !path.includes(n));
      if (others.length) r.pick(others).great = true;
      else {
        const t = all.filter((n) => n.type === 'tale' && n.row >= 2 && !path.includes(n));
        const c = pickOr(r, t.length ? t : all.filter((n) => n.row >= 2 && n !== s && !essential(all, n) && !path.includes(n)));
        if (c) { c.type = 'shade'; c.shadeId = REGION_SHADES[g][r() < 0.5 ? 0 : 1]; c.great = true; }
        else { s.great = true; break; } // nowhere else to put it: it stays
      }
    }
    s.type = 'tale'; delete s.shadeId;
  }
  // keep the region's minimum shade count, adding shades only off the least-shade path
  const { path } = leastShadePath(rows, nodes);
  for (let guard = 0; guard < 20 && all.filter((n) => n.type === 'shade').length < C.minShades[g]; guard++) {
    const c = all.filter((n) => n.type === 'tale' && !path.includes(n) && !(g === 0 && n.row === 0) &&
      !(g < 3 && rows[n.row].filter((m) => m !== n).every((m) => m.type === 'shade')));
    if (!c.length) break;
    const n = r.pick(c); n.type = 'shade'; n.shadeId = REGION_SHADES[g][r() < 0.5 ? 0 : 1];
  }
}

const pickOr = (r, list) => (list.length ? r.pick(list) : null);
// The only well, shrine or spirit of its region, or the Great shade: never converted.
function essential(all, n) {
  if (n.great) return true;
  if (['well', 'shrine', 'spirit'].includes(n.type)) return all.filter((m) => m.type === n.type).length <= 1;
  return false;
}
// Last type-changing pass. Restores every region invariant that earlier passes may have broken:
// a well, shrine and spirit; the minimum shade count (shades added only off the least-shade path);
// at least one tale, but never more tales than the pools hold; in the last region a well in rows 3-5.
function repairRegion(rows, all, nodes, g, r, talesLeft) {
  const count = (t) => all.filter((n) => n.type === t).length;
  const spare = (n) => !essential(all, n) && !(n.type === 'shade' && count('shade') <= C.minShades[g]) && !(n.type === 'tale' && count('tale') <= 1);
  const become = (n, t) => { n.type = t; if (t !== 'shade') { delete n.shadeId; n.great = false; } };
  for (let pass = 0; pass < 4; pass++) {
    for (const need of ['well', 'shrine', 'spirit']) if (!count(need)) {
      const c = pickOr(r, all.filter((n) => n.row >= 1 && (n.type === 'tale' || n.type === 'shade') && spare(n)));
      if (c) become(c, need);
    }
    if (g === C.regions - 1 && !all.some((n) => n.type === 'well' && n.row >= 2)) {
      const c = pickOr(r, all.filter((n) => n.row >= 2 && n.type !== 'well' && spare(n) && !rows[n.row].some((m) => m.type === 'well')));
      if (c) become(c, 'well');
    }
    if (!count('tale')) {
      const c = pickOr(r, all.filter((n) => n.type !== 'tale' && spare(n) && !(g === 0 && n.row === 0 && n.type === 'shade')));
      if (c) become(c, 'tale');
    }
    for (let k = 0; k < 6 && count('shade') < C.minShades[g]; k++) {
      // any spare node may hold a shade, as long as the fairest path still meets at most the limit
      const ok = (n) => n.type !== 'shade' && spare(n) && !(g === 0 && n.row === 0) &&
        !(g < 3 && rows[n.row].filter((m) => m !== n).every((m) => m.type === 'shade'));
      const cands = r.shuffle(all.filter(ok));
      let done = false;
      for (const c of cands) {
        const keep = c.type;
        c.type = 'shade';
        if (leastShadePath(rows, nodes).shades <= C.maxForcedShades[g]) { become(c, 'shade'); c.shadeId = REGION_SHADES[g][r() < 0.5 ? 0 : 1]; done = true; break; }
        c.type = keep;
      }
      if (!done) break;
    }
    // more tales than stories left: the extra ones become other small stops
    const tales = all.filter((n) => n.type === 'tale');
    for (const n of tales.slice(Math.max(1, talesLeft))) {
      const kinds = ['spirit', 'shrine', 'well'].filter((t) => t !== 'well' || !rows[n.row].some((m) => m.type === 'well'));
      become(n, kinds[r.int(kinds.length)]);
    }
  }
}

// The first night: region 1 teaches the loop. Every node of its second row holds foxfire, and every node
// of its third row is a weak Gloamling, shown in advance (so it is a lesson, not an ambush). Later rows of
// the region hold no other shade, and the region keeps its well, shrine and spirit.
function shapeFirstRun(rows, all) {
  const r1 = rows[1], r2 = rows[2];
  const later = rows.slice(3).flat();
  // move any well / shrine / spirit out of rows 1-2 to a later tale or shade, so rows 1-2 can be reshaped
  const count = (t) => all.filter((m) => m.type === t).length;
  for (const n of r2) {
    if (!['well', 'shrine', 'spirit'].includes(n.type)) continue;
    // a spare spot later in the region, else a duplicate stop later on, else a tale on the foxfire row
    const spot = later.find((m) => m.type === 'tale' || m.type === 'shade')
      || later.find((m) => ['well', 'shrine', 'spirit'].includes(m.type) && m.type !== n.type && count(m.type) > 1)
      || r1.find((m) => m.type === 'tale' || m.type === 'shade');
    if (spot) { spot.type = n.type; delete spot.shadeId; spot.great = false; }
    n.type = 'tale';
  }
  for (const n of r1) { if (n.type === 'shade') { n.type = 'tale'; delete n.shadeId; } n.foxfire = true; }
  for (const n of r2) { n.type = 'shade'; n.shadeId = 'gloamling'; n.great = false; n.foxfire = false; n.revealed = true; n.detail = true; n.lesson = true; }
  for (const n of later) if (n.type === 'shade') { n.type = 'tale'; delete n.shadeId; n.great = false; }
  for (const n of rows[0]) if (n.type === 'shade') { n.type = 'tale'; delete n.shadeId; }
  for (const n of all) if (n.type === 'well' && n.row !== 1) n.foxfire = false;
}

export function generateMap(seed, opts = {}) {
  const r = generator(makeStream(seed, 'map'));
  const nodes = {};
  const regions = [];
  const talePools = [0, 1, 2, 3, 4].map((g) => TALES.filter((t) => t.region === g).map((t) => t.id));
  const anyPool = TALES.filter((t) => t.region === 'any').map((t) => t.id);
  let spiritPool = SPIRIT_IDS.slice();

  for (let g = 0; g < C.regions; g++) {
    const rows = [];
    for (let row = 0; row < C.rows; row++) {
      const lanes = [0, 1, 2];
      if (r() > 0.6) lanes.splice(r.int(3), 1);
      rows.push(lanes.map((lane) => {
        const n = { id: nodeId(g, row, lane), region: g, row, lane, type: null, out: [], foxOut: [], foxfire: false,
          revealed: false, detail: false, foxSeen: false, visited: false };
        nodes[n.id] = n;
        return n;
      }));
    }
    const all = rows.flat();
    const shadeW = C.shadeWeight[g];
    const W = [['shade', shadeW], ['tale', 72 - shadeW], ['well', 10], ['shrine', 9], ['spirit', 9]];
    const pickType = () => { let t = r() * 100, acc = 0; for (const [k, w] of W) { acc += w; if (t < acc) return k; } return 'tale'; };
    for (const n of all) {
      n.type = pickType();
      if (g === 0 && n.row === 0 && n.type === 'shade') n.type = 'tale';
    }
    for (const need of ['well', 'shrine', 'spirit']) {
      if (!all.some((n) => n.type === need)) {
        const c = all.filter((n) => n.row >= 1 && (n.type === 'tale' || n.type === 'shade'));
        r.pick(c).type = need;
      }
    }
    for (const row of rows) {
      const wells = row.filter((n) => n.type === 'well');
      for (let i = 1; i < wells.length; i++) wells[i].type = 'tale';
      if (g < 3 && row.every((n) => n.type === 'shade')) r.pick(row).type = 'tale';
    }
    const minShades = C.minShades[g];
    let guard = 0;
    while (all.filter((n) => n.type === 'shade').length < minShades && guard++ < 50) {
      const c = all.filter((n) => n.type === 'tale' && !(g === 0 && n.row === 0) &&
        !(g < 3 && rows[n.row].filter((m) => m !== n).every((m) => m.type === 'shade')));
      if (!c.length) break;
      r.pick(c).type = 'shade';
    }
    for (const n of all) if (n.type !== 'well' && r() < C.foxfireRate) n.foxfire = true;
    for (const n of all) if (n.type === 'shade') n.shadeId = REGION_SHADES[g][r() < 0.5 ? 0 : 1];
    if (g >= 2) {
      let s = all.filter((n) => n.type === 'shade' && n.row >= 2);
      if (!s.length) {
        const t = all.filter((n) => n.row >= 2 && n.type === 'tale');
        const pickFrom = t.length ? t : all.filter((n) => n.row >= 2 && !essential(all, n));
        const conv = r.pick(pickFrom);
        conv.type = 'shade';
        conv.shadeId = REGION_SHADES[g][r() < 0.5 ? 0 : 1];
        s = [conv];
      }
      r.pick(s).great = true;
    }

    // edges
    for (let row = 0; row < C.rows - 1; row++)
      for (const n of rows[row]) n.out = rows[row + 1].filter((m) => Math.abs(m.lane - n.lane) <= 1).map((m) => m.id);
    const indeg = (id, row) => rows[row].filter((x) => x.out.includes(id)).length;
    for (let row = 0; row < C.rows - 1; row++) {
      const diag = [];
      for (const n of rows[row]) for (const id of n.out) if (nodes[id].lane !== n.lane) diag.push([n, id]);
      for (const [n, id] of r.shuffle(diag)) {
        if (r() < C.edgePrune && n.out.length > 1 && indeg(id, row) > 1) n.out = n.out.filter((x) => x !== id);
      }
      // crossing diagonals: a->b and c->d cross when lanes swap
      for (const n of rows[row]) for (const id of n.out.slice()) {
        const m = nodes[id];
        if (m.lane === n.lane) continue;
        const crossSrc = rows[row].find((x) => x.lane === m.lane);
        if (!crossSrc) continue;
        const crossTgt = crossSrc.out.find((y) => nodes[y].lane === n.lane);
        if (!crossTgt || !n.out.includes(id)) continue;
        const options = r.shuffle([[n, id], [crossSrc, crossTgt]]);
        for (const [src, tgt] of options) {
          if (src.out.length > 1 && indeg(tgt, row) > 1) { src.out = src.out.filter((x) => x !== tgt); break; }
        }
      }
    }
    const way = { id: wayId(g), region: g, row: C.rows, lane: 1, type: g === C.regions - 1 ? 'threshold' : 'waystone',
      out: [], foxOut: [], foxfire: false, revealed: true, detail: true, foxSeen: false, visited: false };
    nodes[way.id] = way;
    for (const n of rows[C.rows - 1]) n.out = [way.id];
    limitForcedShades(rows, all, nodes, g, r);
    repairRegion(rows, all, nodes, g, r, talePools[g].length + anyPool.length);
    if (g === 0 && opts.firstRun) {
      shapeFirstRun(rows, all);
      // more tales than stories left: the extra ones become other small stops (as repairRegion does)
      const left = talePools[g].length + anyPool.length;
      const tales = all.filter((n) => n.type === 'tale');
      for (const n of tales.slice(Math.max(1, left))) n.type = rows[n.row].some((m) => m.type === 'well') ? 'spirit' : 'well';
    }

    // fox-paths: an outer-lane node reaching the opposite outer lane of the next row
    const foxCand = all.filter((n) => n.row <= C.rows - 2 && n.lane !== 1 &&
      rows[n.row + 1].some((m) => m.lane === 2 - n.lane));
    for (const n of r.shuffle(foxCand).slice(0, 2)) n.foxOut = [nodeId(g, n.row + 1, 2 - n.lane)];

    // content
    for (const n of all) {
      if (n.type === 'shrine') n.boons = r.shuffle(BOON_IDS).slice(0, 3);
      if (n.type === 'tale') {
        const union = talePools[g].concat(anyPool);
        if (!union.length) throw new Error('mapgen: tale pool exhausted (repairRegion should have capped tales)');
        const id = r.pick(union);
        n.taleId = id;
        talePools[g] = talePools[g].filter((x) => x !== id);
        const ai = anyPool.indexOf(id); if (ai >= 0) anyPool.splice(ai, 1);
      }
      if (n.type === 'spirit') {
        if (!spiritPool.length) spiritPool = SPIRIT_IDS.slice();
        n.spiritId = r.pick(spiritPool);
        spiritPool = spiritPool.filter((x) => x !== n.spiritId);
      }
    }
    regions.push({ id: g, rows: rows.map((row) => row.map((n) => n.id)), waystone: way.id });
  }
  return { regions, nodes };
}
