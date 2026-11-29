// Static evaluation (DESIGN 9.2), mine minus theirs.
import { CONFIG } from '../rules/config.js';
import { makeGrid } from '../rules/hex.js';

const UPTIME = [0, 0, 0.55, 0.8, 1.0, 1.0];
// Objective pull is shared out: each objective (beacon, enemy Village, enemy capital) gives its full pull to one
// unit only, the closest; other units heading for the same objective get SHARE of their best pull. Without this,
// every unit near an unlit beacon "owned" its pull, so seizing the beacon lost more pull than the beacon was worth
// and the AI parked units beside beacons instead of lighting them (review finding: Hard passive on seed 5092).
const SHARE0 = 0.35, MAXU = 16, MAXO = 24;
const PV = new Float64Array(2 * MAXU * MAXO), PB = new Float64Array(2 * MAXU), PN = [0, 0];
export const WIN_SCORE = 100000;
// Optional weight multipliers (profile.w); the shipped profiles use none of them (all 1).
const W1 = Object.freeze({ beacon: 1, village: 1, tower: 1, shipyard: 1, shells: 1, unit: 1, pullBeacon: 1, pullVillage: 1, pullCapital: 1, skiff: 1 });

// ctx: { eta: EtaContext, profile, rnd, evals, check() }
export function evaluate(s, me, ctx) {
  if (ctx) { ctx.evals++; if ((ctx.evals & 255) === 0 && ctx.check) ctx.check(); }
  if (s.winner >= 0) {
    if (s.winner === 2) return 0;
    return s.winner === me ? WIN_SCORE : -WIN_SCORE;
  }
  const prof = ctx.profile, E = ctx.eta, g = makeGrid(s.map.radius), W = prof.w || W1, SHARE = prof.share ?? SHARE0;
  const elev = s.map.elev, rounds = s.tide.length, round = s.round;
  const roundsLeft = rounds - round;
  const lvlNext = round < rounds ? s.tide[round] : null;
  const B = s.buildings;
  let score = 0;
  const beaconW = (9 + 3 * Math.max(0, 6 - roundsLeft)) * W.beacon;
  // beacons held per side; a side short of a majority late in the match pulls harder towards beacons
  const bc = [0, 0]; for (const h of s.map.beacons) { const o = B[h] ? B[h].owner : -1; if (o >= 0) bc[o]++; }
  const need = Math.floor(s.map.beacons.length / 2) + 1;
  const pullB = [0, 1].map((p) => (roundsLeft <= 10 && bc[p] < need ? 5 : 3) * W.pullBeacon);
  const villageW = (2 + 0.6 * Math.min(roundsLeft, 8)) * W.village;
  // objectives per owner
  const objs = [[], []];
  for (const k in B) {
    const b = B[k], sg = b.owner === me ? 1 : b.owner === 1 - me ? -1 : 0, h = +k;
    switch (b.type) {
      case 'beacon':
        score += sg * beaconW;
        if (b.owner !== 0) objs[0].push(h, pullB[0]);
        if (b.owner !== 1) objs[1].push(h, pullB[1]);
        break;
      case 'village': score += sg * villageW * UPTIME[elev[h]]; objs[1 - b.owner].push(h, 1.5 * W.pullVillage); break;
      case 'tower': score += sg * 2.5 * W.tower; break;
      case 'shipyard': score += sg * W.shipyard * (prof.yardValue && roundsLeft >= 6 && roundsLeft <= 18 ? prof.yardValue : roundsLeft >= 4 ? 2.8 : 2); break;
      case 'capital': objs[1 - b.owner].push(h, 1.2 * W.pullCapital); break;
    }
  }
  // shells: full value up to 10 (a recruit or a building), little beyond — a hoard wins nothing
  const shellV = (x) => 0.45 * Math.min(x, 10) + 0.1 * Math.max(0, x - 10);
  score += (shellV(s.shells[me]) - shellV(s.shells[1 - me])) * W.shells;
  const lateGame = prof.lastCrossing && roundsLeft <= 5;
  let skiffSoon = false;
  if (prof.skiffs) for (let r = round; r < Math.min(rounds, round + 4); r++) if (s.tide[r] >= 2) { skiffSoon = true; break; }
  const caps = s.map.caps;
  PN[0] = 0; PN[1] = 0;
  const nObj = [Math.min(MAXO, objs[0].length >> 1), Math.min(MAXO, objs[1].length >> 1)];
  // the next Spring tide within 6 rounds: land units must be on a Crag or a tower by then (two-step lookahead)
  let springR = 0;
  if (prof.strand) for (let r = round + 1; r <= Math.min(rounds, round + 6); r++) if (s.tide[r - 1] >= CONFIG.springLevel) { springR = r; break; }
  const springT = springR ? E.springSafe() : null;
  const skiffSeen = [0, 0];
  const capThreat = [false, false];
  const capHeld = [false, false];
  for (let ui = 0; ui < s.units.length; ui++) {
    const u = s.units[ui];
    const st = CONFIG.units[u.type];
    const sg = u.owner === me ? 1 : -1;
    let v = (st.cost * (0.5 + 0.5 * u.hp / st.hp) + 1) * W.unit;
    const ownerMoves = u.owner === s.turn || (u.owner === 1 && s.turn === 0);
    const fresh = ownerMoves && (u.owner !== s.turn || (!u.moved && !u.done));
    const tStart = fresh ? round : round + 1;
    let pos = u.pos, etaType = u.type, etaExtra = 0;
    if (u.aboard) {
      // passenger: ETA = skiff ETA to a hex next to the objective + 1
      etaType = 'skiffFerry'; etaExtra = 1;
    } else if (u.type !== 'skiff' && lvlNext !== null) {
      const safeNext = elev[pos] > lvlNext || (B[pos] && B[pos].type === 'tower');
      if (!safeNext) {
        v *= fresh ? 0.6 : -0.2;
        score += sg * v;
        continue;
      }
      if (prof.strand && !fresh && round + 1 < rounds && !E.escape(u.type, round + 1)[pos]) v *= 0.3;
      else if (springT && springT.length && !(B[pos] && B[pos].type === 'tower') && elev[pos] <= CONFIG.springLevel && E.eta(u.type, springT, tStart, pos) > springR - tStart) v *= 0.3;
    }
    if (u.type === 'skiff') {
      if (skiffSoon && skiffSeen[u.owner]++ === 0) v += 1.5 * W.skiff;
    } else {
      // objective pull
      const list = objs[u.owner];
      let best = 0;
      const slot = PN[u.owner] < MAXU ? PN[u.owner]++ : -1, base = (u.owner * MAXU + slot) * MAXO;
      for (let k = 0; k < list.length && (k >> 1) < MAXO; k += 2) {
        const o = list[k]; let w = list[k + 1];
        let eta;
        if (prof.etaMode === 'dist') eta = Math.ceil(g.dist(pos, o) / st.move);
        else if (etaType === 'skiffFerry') eta = E.eta('skiff', g.nb[o], tStart, pos) + etaExtra;
        else eta = E.eta(u.type, [o], tStart, pos);
        if (lateGame && (w === pullB[0] || w === pullB[1]) && eta > roundsLeft) w = 0;
        const e2 = Math.min(8, eta + 0.08 * g.dist(pos, o));
        const val = w * 0.22 * (8 - e2);
        if (slot >= 0) PV[base + (k >> 1)] = val;
        if (val > best) best = val;
      }
      if (slot >= 0) PB[u.owner * MAXU + slot] = best; else v += best * SHARE;
      if (!u.aboard) {
        if (pos === caps[1 - u.owner]) v += 12;
        else if (pos === caps[u.owner]) { v += 0.3; capHeld[u.owner] = true; }
        // threat: this unit can step onto the enemy capital on its next move
        if (prof.capitalDefence && !capThreat[1 - u.owner] && E.eta(u.type, [caps[1 - u.owner]], tStart, pos) <= 1) capThreat[1 - u.owner] = true;
        const b = B[pos];
        if (b && b.type === 'beacon' && b.owner === u.owner) v += lateGame ? 2 : 0.5;
      }
    }
    score += sg * v;
  }
  // hand out objective pulls: units in order of their best pull each take their best unclaimed objective
  for (let p = 0; p < 2; p++) {
    const n = PN[p], sg = p === me ? 1 : -1;
    const order = [];
    for (let i = 0; i < n; i++) order.push(i);
    order.sort((a, b) => PB[p * MAXU + b] - PB[p * MAXU + a]);
    let claimed = 0;
    for (const i of order) {
      const base = (p * MAXU + i) * MAXO, best = PB[p * MAXU + i];
      let take = best * SHARE, tk = -1;
      for (let k = 0; k < nObj[p]; k++) if (!(claimed & (1 << k)) && PV[base + k] > take) { take = PV[base + k]; tk = k; }
      if (tk >= 0) claimed |= 1 << tk;
      score += sg * take;
    }
  }
  if (prof.capitalDefence) for (let p = 0; p < 2; p++) if (capThreat[p] && !capHeld[p]) score += (p === me ? -1 : 1) * 7;
  if (prof.noise && ctx.rnd) score += ctx.rnd() * prof.noise;
  return score;
}
