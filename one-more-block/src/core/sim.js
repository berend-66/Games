// The whole game rule loop (DESIGN.md 8.4). Pure: no DOM, clock, randomness or audio.

import { CFG } from '../config.js';
import { pose } from './blocks.js';
import { newPlayer, stepPlayer, nearBlocks } from './physics.js';
import { newScore, onLand, onBank, onFall, multiplier, timeBonus, isOnBeat, isPlacedCheckpoint } from './scoring.js';
import { GhostRecorder } from './ghost.js';

const W = CFG.world;
const PZ = {};

function faceNext(tower, blockId) {
  const b = tower.blocks[blockId];
  const ri = tower.route.indexOf(b.role === 'rest' ? b.junctionOf : blockId);
  const nextId = ri >= 0 && ri + 1 < tower.route.length ? tower.route[ri + 1] : -1;
  if (nextId < 0) return 0;
  const n = tower.blocks[nextId];
  return Math.atan2(n.z - b.z, n.x - b.x);    // world direction angle of (cos, sin) in x/z
}

export function placeOn(run, blockId) {
  const b = run.tower.blocks[blockId];
  const p = pose(b, run.tick, PZ);
  const s = newPlayer(p.x, p.y, p.z, blockId);
  s.prevJump = true;                           // a held jump must be released and pressed again
  run.player = s;
  run.lastSupportY = p.y;
  run.dir = faceNext(run.tower, blockId);
  run.nearAtTick = -1e9;
  run.flightJump = -1;
}

export function newRun(tower, opts = {}) {
  const start = tower.blocks[tower.startId];
  const run = {
    tower, tick: 0, mode: 'play', practice: !!opts.practice,
    player: null, dir: 0, checkpointId: tower.startId, lastSupportY: start.y, falls: 0,
    score: newScore(start.y), maxSection: 1, nearIdxs: [], nearAtTick: -1e9,
    ghost: new GhostRecorder(), yaw: 0, lastInput: null, winTick: -1,
    reachedTop: false,
  };
  placeOn(run, tower.startId);
  run.ghost.record(0, run.player.x, run.player.y, run.player.z, run.dir);
  return run;
}

export function refreshNear(run) {
  const s = run.player;
  run.nearIdxs = nearBlocks(run.tower.blocks, s.x, s.y, s.z);
  run.nearAtTick = run.tick;
}

export function heightOf(run) { return run.player.y - run.tower.blocks[run.tower.startId].y; }
export function bestHeightOf(run) { return run.score.creditedTop - run.tower.blocks[run.tower.startId].y; }

function respawn(run, events, reason) {
  const lost = onFall(run.score).lost;
  run.falls += 1;
  placeOn(run, run.checkpointId);
  events.push({ type: 'fall', lost, reason });
}

// Advance one tick. input: {mx, mz, jump, sprint, restart, yaw}
export function stepRun(run, input) {
  const events = [];
  if (run.mode !== 'play') return events;
  const tower = run.tower;
  run.tick += 1;
  if (typeof input.yaw === 'number') run.yaw = input.yaw;
  if (input.restart) { respawn(run, events, 'restart'); }
  if (run.tick - run.nearAtTick >= W.nearRefreshTicks) refreshNear(run);
  const s = run.player;
  const wasGrounded = s.g >= 0;
  stepPlayer(s, input, tower.blocks, run.nearIdxs, run.tick);
  if (s.jumpedTick === run.tick) { events.push({ type: 'jump', coyote: !wasGrounded }); run.flightJump = run.tick; }
  if (s.landed >= 0) {
    const b = tower.blocks[s.landed];
    run.lastSupportY = s.y;
    const jumpTick = run.flightJump;
    run.flightJump = -1;
    let onBeat = isOnBeat(run.tick) || (jumpTick >= 0 && isOnBeat(jumpTick)), chainGain = 0, metres = 0, streak = 0, streakPoints = 0;
    if (b.role === 'route' || b.role === 'summit' || b.role === 'placed') {
      const r = onLand(run.score, b, run.tick, jumpTick);
      onBeat = r.onBeat; chainGain = r.chainGain; metres = r.metres; streak = r.streak; streakPoints = r.streakPoints;
      if (b.section > run.maxSection) run.maxSection = b.section;
    }
    events.push({ type: 'land', block: b.id, onBeat, degree: b.degree, chainGain, metres, impactVy: s.impactVy,
      mult: multiplier(run.score), streak, streakPoints });
    const isTop = b.id === tower.topId;
    // Rests, the Summit and every 6th added block are checkpoints: they bank and save your place.
    const isCheckpoint = b.role === 'rest' || b.role === 'summit' || isPlacedCheckpoint(b);
    if (isCheckpoint || isTop) {
      const hadPending = run.score.pending > 0 || run.score.chain > 0;
      const r = onBank(run.score, b.y);
      if (hadPending || b.id !== run.checkpointId) events.push({ type: 'bank', points: r.points, mult: r.mult, block: b.id });
      if (isCheckpoint && run.checkpointId !== b.id) { run.checkpointId = b.id; events.push({ type: 'checkpoint', block: b.id }); }
    }
    if (isTop) {
      run.reachedTop = true;
      const bonus = run.practice ? 0 : timeBonus(tower.nightTicks, run.tick);
      run.score.timeBonus = bonus;
      run.score.banked += bonus;
      run.mode = 'won';
      run.winTick = run.tick;
      events.push({ type: 'win', timeBonus: bonus, ticks: run.tick });
    }
  }
  if (run.mode === 'play' && (s.y < run.lastSupportY - W.fallDrop || s.y < W.killY)) respawn(run, events, 'fall');
  run.ghost.record(run.tick, s.x, s.y, s.z, run.yaw);
  if (run.mode === 'play' && !run.practice && run.tick >= tower.nightTicks) {
    run.mode = 'night';
    events.push({ type: 'night' });
  }
  run.lastInput = input;
  return events;
}

// Cheap snapshot of the mutable parts of a run (the tower is shared, not copied).
export function snapshotRun(run) {
  return {
    tick: run.tick, mode: run.mode, player: { ...run.player }, dir: run.dir, checkpointId: run.checkpointId,
    lastSupportY: run.lastSupportY, falls: run.falls, maxSection: run.maxSection,
    score: { ...run.score, chainVisited: new Set(run.score.chainVisited) },
    nearIdxs: run.nearIdxs.slice(), nearAtTick: run.nearAtTick, ghostLen: run.ghost.samples.length,
    yaw: run.yaw, winTick: run.winTick, reachedTop: run.reachedTop, flightJump: run.flightJump,
  };
}
export function restoreRun(run, snap) {
  run.tick = snap.tick; run.mode = snap.mode; run.player = { ...snap.player }; run.dir = snap.dir;
  run.checkpointId = snap.checkpointId; run.lastSupportY = snap.lastSupportY; run.falls = snap.falls;
  run.maxSection = snap.maxSection; run.score = { ...snap.score, chainVisited: new Set(snap.score.chainVisited) };
  run.nearIdxs = snap.nearIdxs.slice(); run.nearAtTick = snap.nearAtTick; run.ghost.samples.length = snap.ghostLen;
  run.yaw = snap.yaw; run.winTick = snap.winTick; run.reachedTop = snap.reachedTop; run.flightJump = snap.flightJump;
}

export function ticksLeft(run) { return run.practice ? Infinity : Math.max(0, run.tower.nightTicks - run.tick); }
export function duskFraction(run) { return Math.min(1, run.tick / run.tower.nightTicks); }
