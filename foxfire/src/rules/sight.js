// Sight and reveals (DESIGN 2.4).
import { has, sight } from './derive.js';

export function outsOf(S, node) {
  const outs = node.out.slice();
  if (has(S, 'fox')) for (const x of node.foxOut) if (!outs.includes(x)) outs.push(x);
  return outs;
}
// On arrival at nodeId with brightness b. Returns the ids whose type became known.
export function reveal(S, nodeId, b) {
  const M = S.map.nodes;
  const newly = [];
  const mark = (n) => { if (!n.revealed) { n.revealed = true; newly.push(n.id); } };
  const R = sight(S, b);
  const nextRow = outsOf(S, M[nodeId]).map((id) => M[id]).filter((n) => n.type !== 'waystone' && n.type !== 'threshold');
  let frontier = [M[nodeId]];
  for (let d = 1; d <= R; d++) {
    const ids = new Set();
    for (const n of frontier) for (const id of outsOf(S, n)) ids.add(id);
    frontier = [...ids].map((id) => M[id]).filter((n) => n.type !== 'waystone' && n.type !== 'threshold');
    frontier.forEach(mark);
  }
  if (b === 2) for (const n of nextRow) { mark(n); n.detail = true; }
  // Foxfire on the next row is seen from wherever you stand, so the next step can be the Dim one that gathers it.
  for (const n of nextRow) n.foxSeen = true;
  if (b === 0 && has(S, 'bat')) for (const n of nextRow) if (n.type === 'shade') mark(n);
  return newly;
}
export function revealRegion(S, g) {
  const newly = [];
  for (const row of S.map.regions[g].rows) for (const id of row) {
    const n = S.map.nodes[id];
    if (!n.revealed) newly.push(id);
    n.revealed = true; n.foxSeen = true;
  }
  return newly;
}
export function revealRowZero(S, g) {
  const newly = [];
  for (const id of S.map.regions[g].rows[0]) { const n = S.map.nodes[id]; if (!n.revealed) newly.push(id); n.revealed = true; n.foxSeen = true; }
  if (has(S, 'fox')) foxSeeRegion(S, g);
  return newly;
}
export function foxSeeRegion(S, g) {
  for (const row of S.map.regions[g].rows) for (const id of row) S.map.nodes[id].foxSeen = true;
}

// What a step onto nodeId at light b would show, without changing anything: the nodes whose type would
// become known, the ones that would also show details (Bright), and whether foxfire there would be gathered.
// Only counts are shown to the player, so nothing hidden leaks.
export function revealPreview(S, nodeId, b) {
  const M = S.map.nodes;
  const node = M[nodeId];
  const out = { reveal: [], detail: [], gather: false };
  if (!node || node.type === 'waystone' || node.type === 'threshold') return out;
  const seen = new Set();
  const R = sight(S, b);
  let frontier = [node];
  for (let d = 1; d <= R; d++) {
    const ids = new Set();
    for (const n of frontier) for (const id of outsOf(S, n)) ids.add(id);
    frontier = [...ids].map((id) => M[id]).filter((n) => n.type !== 'waystone' && n.type !== 'threshold');
    for (const n of frontier) if (!n.revealed && !seen.has(n.id)) { seen.add(n.id); out.reveal.push(n.id); }
  }
  const nextRow = outsOf(S, node).map((id) => M[id]).filter((n) => n.type !== 'waystone' && n.type !== 'threshold');
  if (b === 2) for (const n of nextRow) { if (!n.revealed && !seen.has(n.id)) { seen.add(n.id); out.reveal.push(n.id); } if (!n.detail) out.detail.push(n.id); }
  out.bat = b === 0 && has(S, 'bat'); // the Bat would show any shade on the next row (not counted: that would leak it)
  out.gather = !!(node.foxfire && !node.foxTaken && (b === 0 || (b === 1 && S.boons.includes('lens'))));
  return out;
}
