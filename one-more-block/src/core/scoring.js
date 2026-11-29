// Push-your-luck scoring (DESIGN.md 2.6, 2.7). Pure functions over a plain score object.

import { CFG } from '../config.js';

const SC = CFG.scoring;

export function newScore(startTopY) {
  return { banked: 0, pending: 0, chain: 0, creditedTop: startTopY, chainVisited: new Set(), timeBonus: 0,
    chainFloor: startTopY, streak: 0, bestStreak: 0, streakPoints: 0 };
}

export function multiplier(score) { return Math.min(SC.multMax, 1 + SC.chainStep * score.chain); }

export function isOnBeat(tick) {
  const m = ((tick % CFG.tick.perBeat) + CFG.tick.perBeat) % CFG.tick.perBeat;
  return Math.min(m, CFG.tick.perBeat - m) <= SC.onBeatTicks;
}

export function pendingPoints(score) { return Math.round(SC.pointsPerMetre * score.pending * multiplier(score)); }

// Landing on a route, summit or placed block. Returns {onBeat, chainGain, metres, streak, streakPoints}.
// A landing is on the beat when the take-off OR the landing is within onBeatTicks of a beat: air time
// shrinks with the rise, so the landing alone would punish jumping on the tick (review fix).
// The chain only grows for blocks higher than the highest platform banked so far, once each per stretch
// between banks/falls: hopping back down the tower after a bank earns nothing (review fix).
export function onLand(score, block, tick, jumpTick = -1) {
  const onBeat = isOnBeat(tick) || (jumpTick >= 0 && isOnBeat(jumpTick));
  let chainGain = 0, metres = 0, streakPoints = 0;
  const eligible = block.y > score.chainFloor + 1e-9 && !score.chainVisited.has(block.id);
  if (eligible) {
    score.chainVisited.add(block.id);
    chainGain = onBeat ? 2 : 1;
    score.chain += chainGain;
    score.streak = onBeat ? score.streak + 1 : 0;
    if (score.streak > score.bestStreak) score.bestStreak = score.streak;
  }
  if (block.y > score.creditedTop + 1e-9) {
    metres = block.y - score.creditedTop;
    score.pending += metres;
    score.creditedTop = block.y;
    // Beat streak: paid straight into the bank, so rhythm pays even for players who bank every Rest.
    if (onBeat && score.streak > 0) {
      streakPoints = SC.streakPoints * Math.min(score.streak, SC.streakCap);
      score.banked += streakPoints; score.streakPoints += streakPoints;
    }
  }
  return { onBeat, chainGain, metres, streak: score.streak, streakPoints };
}

// floorY: the height of the platform banked on; the chain floor never goes down.
export function onBank(score, floorY = -Infinity) {
  const mult = multiplier(score);
  const points = Math.round(SC.pointsPerMetre * score.pending * mult);
  score.banked += points;
  score.pending = 0; score.chain = 0; score.chainVisited.clear();
  if (floorY > score.chainFloor) score.chainFloor = floorY;
  return { points, mult };
}

export function onFall(score) {
  const lost = pendingPoints(score);
  score.pending = 0; score.chain = 0; score.chainVisited.clear(); score.streak = 0;
  return { lost };
}

export function timeBonus(nightTicks, tick) {
  return SC.timeBonusPerSecond * Math.max(0, Math.floor((nightTicks - tick) / CFG.tick.hz));
}

export function medal(ticks, parTicks) {
  if (ticks <= SC.goldPar * parTicks) return 'gold';
  if (ticks <= SC.silverPar * parTicks) return 'silver';
  return 'bronze';
}

export function nightTicksFor(parTicks, placedCount = 0) {
  const parSeconds = parTicks / CFG.tick.hz;
  const s = Math.min(SC.nightMaxSeconds, Math.max(SC.nightMinSeconds, Math.round(SC.nightParFactor * parSeconds / 10) * 10));
  // Every added block buys more light, beyond the cap: a growing tower must stay winnable (review fix).
  return CFG.tick.hz * (s + SC.nightPerPlacedSeconds * placedCount);
}

// A placed block is a checkpoint (it banks like a Rest) every placedCheckpointEvery blocks.
export function isPlacedCheckpoint(b) { return b.role === 'placed' && b.seq > 0 && b.seq % SC.placedCheckpointEvery === 0; }
