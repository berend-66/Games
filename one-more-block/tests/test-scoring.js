// node tests/test-scoring.js
import { check, done } from './_t.js';
import { newScore, onLand, onBank, onFall, multiplier, timeBonus, medal, isOnBeat, nightTicksFor, isPlacedCheckpoint } from '../src/core/scoring.js';
import { CFG } from '../src/config.js';

const blk = (id, y) => ({ id, y });
{ // bank after a 5 m section of 7 off-beat landings: 5 x 100 x 2.05 = 1,025
  const s = newScore(6);
  for (let i = 1; i <= 7; i++) onLand(s, blk(i, 6 + (5 * i) / 7), 30);
  check('section multiplier x2.05', Math.abs(multiplier(s) - 2.05) < 1e-9, String(multiplier(s)));
  const r = onBank(s);
  check('bank after one section pays 1,025', r.points === 1025, String(r.points));
  check('bank resets pending and chain', s.pending === 0 && s.chain === 0 && s.chainVisited.size === 0);
}
{ // skipping one rest: 10 m over 14 landings -> 10 x 100 x 3.1 = 3,100
  const s = newScore(6);
  for (let i = 1; i <= 14; i++) onLand(s, blk(i, 6 + (10 * i) / 14), 30);
  check('skipping a rest pays 3,100', onBank(s).points === 3100);
}
{ // on beat
  const s = newScore(0);
  const r = onLand(s, blk(1, 1), 75 * 3 + 8);
  check('landing within 9 ticks of a beat is on beat and gives +2', r.onBeat && s.chain === 2);
  check('tick 75k+10 is off beat', !isOnBeat(75 * 3 + 10) && isOnBeat(75 * 3 - 9));
  onLand(s, blk(1, 1), 30);
  check('the same block does not grow the chain twice', s.chain === 2);
}
{ // cap
  const s = newScore(0);
  for (let i = 1; i <= 40; i++) onLand(s, blk(i, i), 30);
  check('multiplier is not capped before chain 47', (() => { const t = newScore(0); for (let i = 1; i <= 46; i++) onLand(t, blk(i, i), 30); return multiplier(t) < 8; })());
  check('cap reached after 47 chain steps', (() => { const t = newScore(0); for (let i = 1; i <= 47; i++) onLand(t, blk(i, i), 30); return multiplier(t) === 8; })());
}
{ // forfeited height cannot be re-earned
  const s = newScore(0);
  onLand(s, blk(1, 2), 30); onLand(s, blk(2, 4), 30);
  const lost = onFall(s).lost;
  check('a fall loses the pending points', lost === Math.round(100 * 4 * 1.3) && s.pending === 0, String(lost));
  onLand(s, blk(1, 2), 30); onLand(s, blk(2, 4), 30);
  check('forfeited metres are not credited again (the chain rebuilds)', s.pending === 0 && s.chain === 2);
  onLand(s, blk(3, 5), 30);
  check('only new height counts', Math.abs(s.pending - 1) < 1e-9);
}
{ // review fix: no chain farming down the tower after a bank
  const s = newScore(0);
  for (let i = 1; i <= 8; i++) onLand(s, blk(i, i * 0.6), 30);
  onBank(s, 8 * 0.6);                                   // the Rest beside block 8
  let gained = 0;
  for (let i = 7; i >= 1; i--) gained += onLand(s, blk(i, i * 0.6), 75 * 4).chainGain;   // hop back down, on beat
  check('no chain for blocks at or below the banked height', gained === 0 && s.chain === 0, String(gained));
  onLand(s, blk(9, 9 * 0.6), 30);
  check('the next new block starts the chain again', s.chain === 1);
  onBank(s, 1.0);
  check('the chain floor never goes down (banking at a lower Rest)', s.chainFloor === 8 * 0.6);
}
{ // review fix: take-off on the beat counts, whatever the rise
  const s = newScore(0);
  const r = onLand(s, blk(1, 1), 75 * 2 + 62 - 75, 75);  // jumped exactly on beat 1, landed 62 ticks later
  check('a jump that leaves on the tick is on beat even if it lands early', r.onBeat && r.chainGain === 2);
  const r2 = onLand(s, blk(2, 2), 75 * 3 + 30, 75 * 3 - 30);
  check('off-beat take-off and landing is off beat', !r2.onBeat && r2.chainGain === 1);
}
{ // beat streak: paid into the bank, survives banking, resets on an off-beat landing
  const s = newScore(0);
  const a = onLand(s, blk(1, 1), 75, -1), b = onLand(s, blk(2, 2), 150, -1), c = onLand(s, blk(3, 3), 225, -1);
  check('streak counts on-beat landings', a.streak === 1 && b.streak === 2 && c.streak === 3);
  check('streak pays 10 x streak into banked', s.banked === 10 + 20 + 30 && c.streakPoints === 30, String(s.banked));
  onBank(s, 3);
  const d = onLand(s, blk(4, 4), 300, -1);
  check('banking keeps the streak', d.streak === 4 && s.banked - Math.round(100 * 3 * multiplier({ chain: 6 })) === 100, String(s.banked));
  const e = onLand(s, blk(5, 5), 330, 300 - 20);
  check('an off-beat landing resets the streak', e.streak === 0 && e.streakPoints === 0);
  const t = newScore(0); for (let i = 1; i <= 30; i++) onLand(t, blk(i, i), 75 * i, -1);
  check('streak pay is capped at 16 x 10', t.streakPoints === 10 * (16 * 17 / 2) + 160 * 14, String(t.streakPoints));
  const f = newScore(0); onLand(f, blk(1, 1), 75, -1); onFall(f);
  check('a fall resets the streak', f.streak === 0);
}
check('every 6th placed block is a checkpoint', isPlacedCheckpoint({ role: 'placed', seq: 6 }) && isPlacedCheckpoint({ role: 'placed', seq: 12 })
  && !isPlacedCheckpoint({ role: 'placed', seq: 5 }) && !isPlacedCheckpoint({ role: 'route', seq: 6 }));
check('night grows by 20 s per added block, beyond the cap', nightTicksFor(120 * 99, 10) === 120 * (720 + 200) && nightTicksFor(120 * 50, 1) === 120 * 520);
check('time bonus 20 per whole second left', timeBonus(120 * 500, 120 * 100 + 60) === 20 * 399);
check('medals', medal(100, 50) === 'gold' && medal(101, 50) === 'silver' && medal(175, 50) === 'silver' && medal(176, 50) === 'bronze');
check('night limit from par', nightTicksFor(120 * 50) === 120 * 500 && nightTicksFor(120 * 20) === 120 * 360 && nightTicksFor(120 * 99) === 120 * 720);
done();
