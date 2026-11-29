// Axial pointy-top hex grid. Index i = (r+R)*(2R+1) + (q+R).
// Neighbour order [+1,0] [+1,-1] [0,-1] [-1,0] [-1,+1] [0,+1].
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const cache = new Map();

export function makeGrid(R) {
  if (cache.has(R)) return cache.get(R);
  const W = 2 * R + 1, N = W * W;
  const Q = new Int8Array(N), Rr = new Int8Array(N), valid = new Uint8Array(N);
  const cells = [];
  const inMap = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= R;
  for (let r = -R; r <= R; r++) for (let q = -R; q <= R; q++) {
    const i = (r + R) * W + (q + R); Q[i] = q; Rr[i] = r;
    if (inMap(q, r)) { valid[i] = 1; cells.push(i); }
  }
  const index = (q, r) => (inMap(q, r) ? (r + R) * W + (q + R) : -1);
  const nb = new Array(N);
  const nbDir = new Array(N); // 6 entries, -1 off-map
  for (let i = 0; i < N; i++) {
    nb[i] = []; nbDir[i] = [-1, -1, -1, -1, -1, -1];
    if (!valid[i]) continue;
    DIRS.forEach(([dq, dr], d) => { const j = index(Q[i] + dq, Rr[i] + dr); if (j >= 0) { nb[i].push(j); nbDir[i][d] = j; } });
  }
  const distTab = new Uint8Array(N * N);
  for (const a of cells) for (const b of cells) {
    const dq = Q[a] - Q[b], dr = Rr[a] - Rr[b];
    distTab[a * N + b] = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  const dist = (a, b) => distTab[a * N + b];
  const mirror = (i) => index(-Q[i], -Rr[i]);
  function line(a, b) {
    const n = dist(a, b), out = [];
    const ax = Q[a], az = Rr[a], bx = Q[b], bz = Rr[b];
    for (let k = 0; k <= n; k++) {
      const t = n ? k / n : 0;
      const x = ax + (bx - ax) * t + 1e-6, z = az + (bz - az) * t + 2e-6, y = -x - z;
      let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
      const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
      if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
      out.push(index(rx, rz));
    }
    return out;
  }
  const ring = (c, k) => cells.filter((i) => dist(c, i) === k);
  const within = (c, k) => cells.filter((i) => dist(c, i) <= k);
  const g = { R, W, N, Q, R_: Rr, valid, cells, nb, nbDir, index, dist, mirror, line, ring, within };
  g.q = (i) => Q[i]; g.r = (i) => Rr[i];
  cache.set(R, g);
  return g;
}

export const hexName = (g, i) => `(${g.Q[i]},${g.R_[i]})`;
