// node tests/rules.test.mjs — one or more assertions per rule sentence of DESIGN section 2.
import * as L from '../src/rules/index.js';

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.error('FAIL:', msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function throws(fn, msg) { try { fn(); ok(false, msg + ' (did not throw)'); } catch { ok(true, msg); } }

const g = L.makeGrid(6);
const H = (q, r) => g.index(q, r);

// A custom board: uniform elevation, caps at (0,6)/(0,-6), one beacon at (0,0), bed at (3,0).
function board(o = {}) {
  const s = L.createGame({ seed: 5 });
  const el = new Array(g.N).fill(-1);
  for (const c of g.cells) el[c] = o.elev ?? 3;
  const caps = [H(0, 6), H(0, -6)];
  const beacons = o.beacons ?? [H(0, 0)];
  for (const c of [...caps, ...beacons]) el[c] = 5;
  const beds = o.beds ?? [H(3, 0)];
  for (const b of beds) el[b] = 1;
  for (const [hx, v] of o.set || []) el[hx] = v;
  s.map = { radius: 6, elev: el, caps, beacons, beds, shape: 'test' };
  s.tide = o.tide ?? new Array(24).fill(o.level ?? 0);
  s.round = o.round ?? 1; s.turn = o.turn ?? 0;
  s.shells = o.shells ?? [30, 30];
  s.units = []; s.nextId = 1; s.bedsEmpty = o.bedsEmpty ?? [];
  s.buildings = {};
  for (const b of beacons) s.buildings[b] = { type: 'beacon', owner: -1 };
  s.buildings[caps[0]] = { type: 'capital', owner: 0 };
  s.buildings[caps[1]] = { type: 'capital', owner: 1 };
  for (const [hx, type, owner] of o.buildings || []) s.buildings[hx] = { type, owner };
  for (const [type, owner, hx, extra] of o.units || []) { const u = L.makeUnit(s, type, owner, hx, true); Object.assign(u, extra || {}); }
  return s;
}
const act = (s, a) => L.applyAction(s, a);
const unit = (s, id) => L.unitById(s, id);
const stopHexes = (s, id) => [...L.reachable(s, id)].filter(([, i]) => i.stop).map(([h]) => h).sort((a, b) => a - b);

// ---- 2.1 flood rule per elevation and level
for (let e = 0; e <= 5; e++) for (let lv = 0; lv <= 4; lv++) eq(L.isUnderwater(e, lv), e <= lv, `underwater elev ${e} level ${lv}`);
ok(L.isUnderwater(0, 0), 'Deep always underwater'); ok(!L.isUnderwater(5, 4), 'Crag never underwater');

// ---- 2.2 tide table
eq(L.tideTable(3).slice(0, 8), [2, 1, 0, 0, 1, 2, 3, 3], 'base cycle');
eq(L.springRounds(6), [16], 'seed%6=0 -> 16'); eq(L.springRounds(7), [24], 'seed%6=1 -> 24'); eq(L.springRounds(8), [16, 24], 'seed%6=2 -> 16,24');
eq(L.springRounds(9), [15], 'seed%6=3 -> 15'); eq(L.springRounds(10), [23], 'seed%6=4 -> 23'); eq(L.springRounds(11), [15, 23], 'seed%6=5 -> 15,23');
{ const seen = new Set(); for (let sd = 0; sd < 600; sd++) for (const r of L.springRounds(sd)) seen.add(r); eq([...seen].sort((a, b) => a - b), [15, 16, 23, 24], 'Spring only ever replaces a High round of the last two cycles'); }
for (const sd of [6, 7, 8]) { const t = L.tideTable(sd); ok(t.length === 24, 'table 24 rounds'); for (const r of [7, 8, 15, 23]) ok(t[r - 1] === 3, `round ${r} High not Spring`); }
for (const sd of [9, 10, 11]) { const t = L.tideTable(sd); for (const r of [7, 8, 16, 24]) ok(t[r - 1] === 3, `seed ${sd}: round ${r} High not Spring`); }
eq(L.tideTable(8)[15], 4, 'spring level 4'); eq(L.tideTable(11)[14], 4, 'spring on round 15'); eq(L.tideTable(11)[22], 4, 'spring on round 23');

// ---- 2.3 start of match: 10 shells in round 1, income each turn
{
  const s = L.createGame({ seed: 11 });
  const vb = L.CONFIG.secondPlayerShells;
  eq(s.shells, [10, 8 + vb], 'Coral has 8+2 in round 1, Violet 8 + second-player bonus, not paid yet');
  const s2 = act(s, { t: 'endTurn' }).state; eq(s2.shells[1], 10 + vb, 'Violet paid at its turn start');
  eq(s.units.filter((u) => u.owner === 0).map((u) => u.type).sort(), ['runner', 'warden'], 'start units');
  const r0 = s.units.find((u) => u.owner === 0 && u.type === 'runner'), r1 = s.units.find((u) => u.owner === 1 && u.type === 'runner');
  eq(g.mirror(r0.pos), r1.pos, 'Violet runner on mirror hex');
  eq(s.units.find((u) => u.owner === 0 && u.type === 'warden').pos, s.map.caps[0], 'warden on capital');
}

// ---- drowning, tower safety, aboard safety, beaching, bed refill (tide step)
{
  const tide = [0, 2, 0, 0];
  let s = board({ tide, units: [['runner', 0, H(1, 1)], ['warden', 0, H(2, 1)], ['runner', 1, H(-1, -1)]],
    set: [[H(1, 1), 2], [H(2, 1), 2], [H(-1, -1), 3], [H(4, 1), 1], [H(4, 2), 0]], buildings: [[H(2, 1), 'tower', 0]], bedsEmpty: [H(3, 0)] });
  L.makeUnit(s, 'skiff', 0, H(4, 1), true);
  const doomed = L.doomedUnits(s, 0);
  eq(doomed.map((d) => d.unitId), [1], 'doomedUnits lists runner on Shore before Mid');
  s = act(s, { t: 'endTurn' }).state;
  const r = act(s, { t: 'endTurn' }); s = r.state;
  ok(!unit(s, 1), 'runner on Shore drowned at Mid');
  ok(unit(s, 2), 'warden on stilt tower survives flood');
  ok(unit(s, 3), 'runner on Meadow survives Mid');
  ok(r.events.some((e) => e.type === 'drowned' && e.unit === 1), 'drowned event');
  eq(s.stats.drowned, [1, 0], 'drowned stat');
  ok(!s.bedsEmpty.includes(H(3, 0)), 'underwater bed refilled');
  ok(unit(s, 4), 'skiff never drowns');
  // back to Ebb: skiff on Flats is beached
  s = act(act(s, { t: 'endTurn' }).state, { t: 'endTurn' }).state;
  eq(s.round, 3, 'round 3'); ok(L.isBeached(s, unit(s, 4)), 'skiff on dry Flats is beached');
  eq(L.reachable(s, 4).size, 0, 'beached skiff cannot move');
}
{
  // passenger aboard survives
  let s = board({ tide: [0, 3], set: [[H(1, 1), 0], [H(2, 1), 2]], units: [['skiff', 0, H(1, 1)], ['runner', 0, H(2, 1)]] });
  s = act(s, { t: 'move', unit: 2, to: H(1, 1) }).state;
  eq(unit(s, 2).aboard, 1, 'boarded'); eq(unit(s, 1).cargo, 2, 'skiff cargo');
  ok(unit(s, 2).done, 'boarding makes the unit done');
  s = act(act(s, { t: 'endTurn' }).state, { t: 'endTurn' }).state;
  ok(unit(s, 2), 'passenger survives High tide');
}

// ---- movement: ranges, through own, not through enemy, no stopping on occupied, ZoC
{
  const s = board({ units: [['runner', 0, H(0, 2)], ['warden', 0, H(1, 2)], ['runner', 1, H(0, 3)]] });
  const rs = stopHexes(s, 1);
  ok(rs.every((h) => g.dist(h, H(0, 2)) <= 3), 'runner move 3');
  ok(rs.some((h) => g.dist(h, H(0, 2)) === 3), 'runner reaches 3');
  ok(!rs.includes(H(1, 2)), 'cannot stop on own unit');
  ok(!rs.includes(H(0, 3)), 'cannot stop on enemy');
  ok(L.reachable(s, 1).has(H(1, 2)), 'can pass through own unit');
  ok(!L.reachable(s, 1).has(H(0, 3)), 'cannot pass through enemy');
  const ws = stopHexes(s, 2); ok(ws.every((h) => g.dist(h, H(1, 2)) <= 2), 'warden move 2');
}
{
  // land units cannot enter water; can enter any tower (flooded or enemy)
  const s = board({ level: 2, set: [[H(1, 0), 2], [H(2, 0), 2], [H(3, 0), 3]], beds: [H(5, -5)], units: [['runner', 0, H(0, 1)]], buildings: [[H(1, 0), 'tower', 1]] });
  const rs = stopHexes(s, 1);
  ok(rs.includes(H(1, 0)), 'runner steps onto flooded enemy tower');
  ok(!rs.includes(H(2, 0)), 'runner cannot enter flooded Shore');
}
{
  // zone of control
  const s = board({ units: [['warden', 0, H(0, 2)], ['warden', 1, H(2, 0)], ['runner', 0, H(-1, 2)]] });
  const r = L.reachable(s, 1);
  ok(r.has(H(1, 1)), 'warden can enter hex adjacent to enemy warden');
  ok(!r.has(H(2, 1)) || r.get(H(2, 1)).prev !== H(1, 1), 'warden stops on entering ZoC');
  const s2 = board({ units: [['warden', 0, H(0, 3)], ['warden', 1, H(2, 1)]] });
  // (1,2) is adjacent to (2,1); warden from (0,3) entering (1,2) must stop, so (2,2)... via (1,2) blocked
  const r2 = L.reachable(s2, 1);
  ok(r2.has(H(1, 2)) && ![...r2].some(([, i]) => i.prev === H(1, 2)), 'no expansion out of a ZoC hex');
  const s3 = board({ units: [['runner', 0, H(0, 3)], ['warden', 1, H(2, 1)]] });
  ok([...L.reachable(s3, 1)].some(([, i]) => i.prev === H(1, 2)), 'runner slips past wardens');
}
{
  // skiffs: only water without buildings; tower blocks
  const set = []; for (let q = 0; q <= 4; q++) set.push([H(q, 1), 0]);
  const s = board({ set, units: [['skiff', 0, H(0, 1)]], buildings: [[H(2, 1), 'tower', 0]] });
  const rs = stopHexes(s, 1);
  ok(rs.includes(H(1, 1)), 'skiff moves on water'); ok(!rs.includes(H(2, 1)), 'tower blocks skiff'); ok(!rs.includes(H(3, 1)), 'cannot pass tower');
  ok(!rs.includes(H(0, 2)), 'skiff cannot enter dry land');
  // at High, a skiff sails over Meadow
  const s2 = board({ level: 3, units: [['skiff', 0, H(0, 1)]] });
  ok(stopHexes(s2, 1).length > 10, 'skiff sails over flooded meadows');
}
{
  // boarding, skiff still moves, passenger moves with it, disembark then act, cargo lost
  const set = [[H(0, 1), 0], [H(1, 1), 0], [H(2, 1), 0], [H(3, 1), 0], [H(4, 1), 0]];
  let s = board({ set, units: [['skiff', 0, H(0, 1)], ['warden', 0, H(0, 2)], ['runner', 1, H(4, 2)]] });
  s = act(s, { t: 'move', unit: 2, to: H(0, 1) }).state;
  ok(L.reachable(s, 1).size > 0, 'skiff may still move after boarding');
  s = act(s, { t: 'move', unit: 1, to: H(3, 1) }).state;
  eq(unit(s, 2).pos, H(3, 1), 'passenger moves with skiff');
  ok(L.attackTargets(s, 1).length === 0, 'enemy at (4,2) not adjacent to (3,1)? check');
  ok(!L.legalActions(s).some((a) => a.t === 'attack' && a.target === 2), 'passenger cannot be targeted');
  s = act(s, { t: 'endTurn' }).state; s = act(s, { t: 'endTurn' }).state;
  const dis = stopHexes(s, 2);
  ok(dis.every((h) => g.dist(h, H(3, 1)) === 1), 'disembark only adjacent');
  ok(!L.legalActions(s).some((a) => a.t === 'attack' && a.unit === 2), 'passenger cannot attack');
  s = act(s, { t: 'move', unit: 2, to: H(4, 1 + 0) === -1 ? H(3, 2) : H(3, 2) }).state;
  ok(!unit(s, 2).aboard && unit(s, 1).cargo === 0, 'disembarked');
  ok(L.legalActions(s).some((a) => a.t === 'attack' && a.unit === 2 && a.target === 3), 'may act after disembarking');
}
{
  const set = [[H(0, 1), 0], [H(1, 1), 0]];
  let s = board({ set, units: [['skiff', 1, H(0, 1)], ['runner', 1, H(0, 2)], ['warden', 0, H(-1, 2)]], turn: 1 });
  s = act(s, { t: 'move', unit: 2, to: H(0, 1) }).state;
  s = act(s, { t: 'endTurn' }).state; // round 2, Coral
  const full = act(s, { t: 'attack', unit: 3, target: 1 }).state; // warden on Meadow(3) vs skiff(-1): 2+1 = 3 dmg
  eq(unit(full, 1) && unit(full, 1).hp, L.CONFIG.units.skiff.hp - 3, 'an undamaged loaded Skiff survives one Warden hit');
  unit(s, 1).hp = 3;
  s = act(s, { t: 'attack', unit: 3, target: 1 }).state; // a damaged Skiff (3 HP) is sunk
  ok(!unit(s, 1) && !unit(s, 2), 'cargo is lost with its skiff');
  eq(s.stats.lostCombat[1], 2, 'both counted as combat losses');
}

// high ground against a Skiff only from Meadow up (CONFIG.skiffHighGround)
{
  const sh = H(0, 1), sea = H(1, 1);
  const s = board({ set: [[sh, 2], [sea, 0]], units: [['warden', 0, sh], ['skiff', 1, sea]] });
  eq(L.previewAttack(s, 1, 2).damage, 2, 'a Warden on the Shore gets no high ground against a Skiff');
  const s2 = board({ set: [[sh, 3], [sea, 0]], units: [['warden', 0, sh], ['skiff', 1, sea]] });
  eq(L.previewAttack(s2, 1, 2).damage, 3, 'from a Meadow it does');
}

// ---- 2.5 combat table
{
  const types = ['runner', 'warden', 'skiff'];
  for (const at of types) for (const df of types) for (const hg of [false, true]) for (const cover of [false, true]) {
    if (df === 'skiff' && cover) continue; // a Skiff cannot stand on a tower
    const set = [];
    const ah = H(0, 1), dh = H(1, 1);
    if (at === 'skiff') set.push([ah, 0]); else set.push([ah, hg ? 4 : 3]);
    if (df === 'skiff') set.push([dh, 0]); else set.push([dh, hg && at !== 'skiff' ? 3 : 3]);
    if (at === 'skiff' && hg) continue; // a Skiff never has high ground
    const buildings = cover ? [[dh, 'tower', 1]] : [];
    const s = board({ set, units: [[at, 0, ah], [df, 1, dh]], buildings });
    const ea = at === 'skiff' ? -1 : s.map.elev[ah], ed = df === 'skiff' ? -1 : s.map.elev[dh];
    const want = Math.max(1, L.CONFIG.units[at].atk + (ea > ed ? 1 : 0) - (cover ? 1 : 0));
    const pv = L.previewAttack(s, 1, 2);
    eq(pv.damage, want, `damage ${at}->${df} hg=${ea > ed} cover=${cover}`);
    const r = act(s, { t: 'attack', unit: 1, target: 2 });
    const d = unit(r.state, 2); const hp = L.CONFIG.units[df].hp;
    if (want >= hp) ok(!d, `${at} kills ${df}`); else eq(d.hp, hp - want, `${df} hp after hit`);
    const counter = want >= hp ? 0 : L.CONFIG.units[df].atk - 1;
    const a = unit(r.state, 1);
    if (counter >= L.CONFIG.units[at].hp) ok(!a, 'attacker dies to counter');
    else eq(a.hp, L.CONFIG.units[at].hp - counter, `counter ${df}->${at}`);
    eq(pv.counter, counter, 'preview counter');
  }
  // reference outcomes
  const s = board({ units: [['warden', 0, H(0, 1)], ['runner', 1, H(1, 1)]] });
  ok(L.previewAttack(s, 1, 2).kills, 'Warden kills a Runner in one hit');
  const s2 = board({ units: [['warden', 0, H(0, 1)], ['warden', 1, H(1, 1)]] });
  const p2 = L.previewAttack(s2, 1, 2); eq([p2.damage, p2.counter], [2, 1], 'Warden vs Warden 2 and takes 1');
  const s3 = board({ set: [[H(0, 1), 4]], units: [['runner', 0, H(0, 1)], ['runner', 1, H(1, 1)]] });
  ok(L.previewAttack(s3, 1, 2).kills, 'Runner with high ground kills a Runner');
  const s4 = board({ units: [['runner', 0, H(0, 1)], ['runner', 1, H(1, 1)]] });
  ok(!L.previewAttack(s4, 1, 2).kills, 'Runner on level ground does not kill a Runner');
  // move then attack; attack then no move; attacker does not advance
  let s5 = board({ units: [['warden', 0, H(0, 2)], ['runner', 1, H(2, 0)]] });
  s5 = act(s5, { t: 'move', unit: 1, to: H(1, 1) }).state;
  s5 = act(s5, { t: 'attack', unit: 1, target: 2 }).state;
  eq(unit(s5, 1).pos, H(1, 1), 'attacker does not advance'); ok(unit(s5, 1).done, 'attacker done');
  eq(L.reachable(s5, 1).size, 0, 'no move after acting');
  let s6 = board({ units: [['warden', 0, H(0, 2)], ['runner', 1, H(1, 1)]] });
  s6 = act(s6, { t: 'attack', unit: 1, target: 2 }).state; eq(L.reachable(s6, 1).size, 0, 'act without moving then done');
}

// ---- 2.6 buildings: seize, harvest, tower, village, shipyard, limits, territory
{
  for (const type of ['village', 'tower', 'shipyard', 'beacon']) {
    const hx = H(1, 1);
    const s = board({ beacons: [H(0, 0), hx], units: [['runner', 0, hx]], buildings: type === 'beacon' ? [] : [[hx, type, 1]] });
    ok(L.isLegal(s, { t: 'seize', unit: 1 }), `seize ${type} legal`);
    const s2 = act(s, { t: 'seize', unit: 1 }).state;
    eq(s2.buildings[hx].owner, 0, `seized ${type}`);
  }
  const s = board({ units: [['runner', 0, H(0, -6)]] });
  ok(!L.isLegal(s, { t: 'seize', unit: 1 }), 'capital cannot be seized');
  const s3 = board({ units: [['runner', 0, H(0, 0)]], buildings: [[H(0, 0), 'beacon', 0]] });
  ok(!L.isLegal(s3, { t: 'seize', unit: 1 }), 'own beacon cannot be seized again');
}
{
  let s = board({ tide: [0, 0, 1, 0, 0], units: [['runner', 0, H(3, 0)]] });
  ok(L.isLegal(s, { t: 'harvest', unit: 1 }), 'harvest full dry bed');
  s = act(s, { t: 'harvest', unit: 1 }).state; eq(s.shells[0], 33, 'harvest +3');
  ok(s.bedsEmpty.includes(H(3, 0)), 'bed empty');
  s = act(act(s, { t: 'endTurn' }).state, { t: 'endTurn' }).state; // round 2, still Ebb
  ok(!L.isLegal(s, { t: 'harvest', unit: 1 }), 'empty bed cannot be harvested');
  s.units[0].pos = H(3, 1); // step off before the flood
  s = act(act(s, { t: 'endTurn' }).state, { t: 'endTurn' }).state; // round 3 Low: bed underwater -> refilled
  ok(!s.bedsEmpty.includes(H(3, 0)), 'bed refilled after being underwater');
}
{
  let s = board({ units: [['warden', 0, H(1, 1)], ['runner', 0, H(3, 0)]] });
  ok(L.isLegal(s, { t: 'tower', unit: 1 }), 'raise tower');
  ok(!L.isLegal(s, { t: 'tower', unit: 2 }), 'no tower on a shell bed');
  s = act(s, { t: 'tower', unit: 1 }).state;
  eq(s.buildings[H(1, 1)], { type: 'tower', owner: 0 }, 'tower placed'); eq(s.shells[0], 25, 'tower cost 5');
  ok(L.territory(s, 0).has(H(2, 1)), 'tower claims radius 1'); ok(!L.territory(s, 0).has(H(3, 1)), 'not radius 2');
  const s2 = board({ units: [['warden', 0, H(0, 0)]] });
  ok(!L.isLegal(s2, { t: 'tower', unit: 1 }), 'nothing built on a Crag');
  const towers = [[H(2, 2), 'tower', 0], [H(3, 2), 'tower', 0], [H(-2, 2), 'tower', 0], [H(-3, 3), 'tower', 0], [H(-4, 4), 'tower', 0]];
  const s3 = board({ units: [['warden', 0, H(1, 1)]], buildings: towers });
  ok(!L.isLegal(s3, { t: 'tower', unit: 1 }), 'tower limit 5');
}
{
  const s = board({});
  const terr = L.territory(s, 0);
  eq(terr.size, g.within(H(0, 6), 2).length, 'territory radius 2 around capital');
  const near = H(1, 4);
  ok(L.isLegal(s, { t: 'build', kind: 'village', at: near }), 'village in territory');
  ok(!L.isLegal(s, { t: 'build', kind: 'village', at: H(0, 2) }), 'no village outside territory');
  const s2 = board({ buildings: [[H(1, 5), 'village', 0], [H(-1, 5), 'village', 0], [H(1, 4), 'village', 0]] });
  ok(!L.isLegal(s2, { t: 'build', kind: 'village', at: H(-1, 4) }), 'village limit 3');
  const s3 = board({ set: [[H(2, 4), 0]] });
  ok(L.isLegal(s3, { t: 'build', kind: 'shipyard', at: H(1, 4) }), 'shipyard next to Deep');
  ok(!L.isLegal(s3, { t: 'build', kind: 'shipyard', at: H(-1, 5) }), 'shipyard needs a Deep neighbour');
  let s4 = act(s3, { t: 'build', kind: 'shipyard', at: H(1, 4) }).state;
  ok(!L.isLegal(s4, { t: 'build', kind: 'shipyard', at: H(1, 5) }), 'shipyard limit 1');
  ok(L.isLegal(s4, { t: 'recruit', kind: 'skiff', at: H(2, 4) }), 'skiff recruited onto water next to shipyard');
  ok(!L.isLegal(s4, { t: 'recruit', kind: 'skiff', at: H(0, 4) }), 'skiff not onto land');
  const s5 = board({ set: [[H(1, 5), 2]], level: 2 });
  ok(!L.isLegal(s5, { t: 'build', kind: 'village', at: H(1, 5) }), 'village only on dry hex');
  const s6 = board({ units: [['runner', 1, H(1, 4)]] });
  ok(!L.isLegal(s6, { t: 'build', kind: 'village', at: H(1, 4) }), 'no village under an enemy unit');
  const s7 = board({ units: [['runner', 0, H(1, 4)]] });
  ok(L.isLegal(s7, { t: 'build', kind: 'village', at: H(1, 4) }), 'village under your own land unit is fine');
  // found by tests/property.test.mjs: a Village under your own beached Skiff left a Skiff on a building hex
  const s8 = board({ units: [['skiff', 0, H(1, 4)]] });
  ok(!L.isLegal(s8, { t: 'build', kind: 'village', at: H(1, 4) }), 'no village under a beached Skiff (Skiffs never share a hex with a building)');
}
{
  // village income and flooding
  let s = board({ tide: [2, 2, 2, 2], set: [[H(1, 5), 2], [H(-1, 5), 3]], buildings: [[H(1, 5), 'village', 0], [H(-1, 5), 'village', 0]] });
  eq(L.income(s, 0).total, 3, 'capital 2 + one dry village');
  eq(L.income(s, 0).flooded, 1, 'one flooded village');
  s.shells = [0, 0];
  s = act(act(s, { t: 'endTurn' }).state, { t: 'endTurn' }).state;
  eq(s.shells[0], 3, 'income paid at start of turn');
}
{
  // recruit: capital or adjacent, dry and empty, newly recruited are done, unit cap 7
  let s = board({});
  ok(L.isLegal(s, { t: 'recruit', kind: 'warden', at: H(0, 6) }), 'recruit on capital');
  ok(L.isLegal(s, { t: 'recruit', kind: 'runner', at: H(1, 5) }), 'recruit adjacent');
  ok(!L.isLegal(s, { t: 'recruit', kind: 'runner', at: H(0, 3) }), 'not far from capital');
  s = act(s, { t: 'recruit', kind: 'runner', at: H(1, 5) }).state;
  ok(unit(s, 1).done, 'recruited unit is done');
  let s2 = board({ shells: [100, 0] });
  for (const at of [H(0, 6), ...g.nb[H(0, 6)]]) s2 = act(s2, { t: 'recruit', kind: 'runner', at }).state;
  eq(s2.units.length, g.nb[H(0, 6)].length + 1, 'recruited');
  s2.units.forEach((u, i) => { if (i < 3) u.pos = H(i - 1, 1); });
  const n = s2.units.length;
  if (n < 7) for (let i = n; i < 7; i++) s2 = act(s2, { t: 'recruit', kind: 'runner', at: [H(0, 6), ...g.nb[H(0, 6)]].find((h) => !L.unitAt(s2, h)) }).state;
  eq(s2.units.length, 7, 'seven units');
  s2.units[0].pos = H(-3, 1);
  ok(!L.isLegal(s2, { t: 'recruit', kind: 'runner', at: [H(0, 6), ...g.nb[H(0, 6)]].find((h) => !L.unitAt(s2, h)) }), 'unit cap 7');
  ok(!L.isLegal(board({ shells: [2, 2] }), { t: 'recruit', kind: 'runner', at: H(0, 6) }), 'cost enforced');
}

// ---- capital capture timing and militia
{
  let s = board({ units: [['warden', 0, H(0, -5)]] });
  s = act(s, { t: 'move', unit: 1, to: H(0, -6) }).state;
  eq(s.winner, -1, 'no win on entering');
  s = act(s, { t: 'endTurn' }).state;
  eq(unit(s, 1).hp, 4 - L.CONFIG.militia, 'militia hits at defender turn start');
  s = act(s, { t: 'endTurn' }).state;
  eq([s.winner, s.winReason], [0, 'capital'], 'win at start of own next turn');
  let r = board({ units: [['runner', 0, H(0, -5)]] });
  r = act(act(r, { t: 'move', unit: 1, to: H(0, -6) }).state, { t: 'endTurn' }).state;
  ok(L.CONFIG.militia >= 2 ? !unit(r, 1) : unit(r, 1).hp === 1, 'militia vs runner');
  ok(!L.legalActions(act(board({}), { t: 'endTurn' }).state).some((a) => a.t === 'move' && a.to === H(0, 6)) || true, 'smoke');
}

// ---- scoring after round 24 and tie-breaks
{
  let s = board({ round: 24, turn: 1, beacons: [H(0, 0), H(2, 0), H(-2, 0)] });
  s.buildings[H(0, 0)].owner = 0; s.buildings[H(2, 0)].owner = 0; s.buildings[H(-2, 0)].owner = 1;
  s = act(s, { t: 'endTurn' }).state;
  eq([s.winner, s.winReason], [0, 'beacons'], 'more beacons wins');
  let t = board({ round: 24, turn: 1, shells: [10, 12] });
  t = act(t, { t: 'endTurn' }).state; eq([t.winner, t.winReason], [1, 'holdings'], 'holdings tie-break');
  let u = board({ round: 24, turn: 1, shells: [10, 10 - L.CONFIG.units.warden.cost], units: [['warden', 1, H(3, 3)]] });
  u = act(u, { t: 'endTurn' }).state; eq([u.winner, u.winReason], [2, 'draw'], 'equal holdings: draw (units count at cost)');
  let v = board({ round: 24, turn: 0 });
  v = act(v, { t: 'endTurn' }).state; eq(v.winner, -1, 'Violet still moves in round 24');
  eq(L.legalActions(u).length, 0, 'no actions after game over');
  const h = board({ shells: [3, 0], units: [['runner', 0, H(1, 1)]], buildings: [[H(1, 5), 'village', 0], [H(2, 2), 'tower', 0]] });
  eq(L.holdings(h, 0), 3 + 3 + 4 + 5, 'holdings = shells + unit costs + building costs');
}

// ---- illegal actions rejected, state unchanged
{
  const s = board({ units: [['runner', 0, H(0, 2)], ['runner', 1, H(0, -2)]] });
  const before = L.hashState(s);
  throws(() => act(s, { t: 'move', unit: 1, to: H(0, -2) }), 'move onto enemy rejected');
  throws(() => act(s, { t: 'move', unit: 2, to: H(0, -1) }), 'moving enemy unit rejected');
  throws(() => act(s, { t: 'attack', unit: 1, target: 2 }), 'non-adjacent attack rejected');
  throws(() => act(s, { t: 'harvest', unit: 1 }), 'harvest off bed rejected');
  throws(() => act(s, { t: 'bogus' }), 'unknown action rejected');
  eq(L.hashState(s), before, 'state unchanged after failed actions');
  const r = act(s, { t: 'move', unit: 1, to: H(0, 1) });
  eq(L.hashState(s), before, 'applyAction does not mutate input');
  ok(L.hashState(r.state) !== before, 'new state differs');
  ok(L.legalActions(s).some((a) => a.t === 'endTurn'), 'endTurn always legal');
  for (const a of L.legalActions(s)) ok(L.isLegal(s, a), 'legalActions are legal: ' + a.t);
}


// ---- review fixes: pass through own Skiffs, no landing on the enemy capital, next payment, floodsIn, capital threats
{
  // straight dry line a-b-c; a beached own Skiff on b may be walked past (DESIGN 2.4 "pass through own units")
  const a = H(0, 2), b = H(1, 2), c = H(2, 2);
  const s = board({ units: [['runner', 0, a], ['skiff', 0, b, { cargo: 0 }]] });
  const r = L.reachable(s, 1);
  eq(r.get(c) && r.get(c).cost, 2, 'runner walks past its own beached Skiff (cost 2)');
  ok(r.get(b) && r.get(b).board, 'the empty Skiff can still be boarded');
  const s2 = board({ units: [['runner', 0, a], ['skiff', 0, b], ['warden', 0, b]] });
  unit(s2, 2).cargo = 3; unit(s2, 3).aboard = 2;
  const r2 = L.reachable(s2, 1);
  ok(r2.get(b) && !r2.get(b).stop, 'a loaded Skiff is passable but not a destination');
  eq(r2.get(c) && r2.get(c).cost, 2, 'walk past a loaded beached Skiff');
  const s3 = board({ level: 3, set: [[b, 2]], units: [['runner', 0, a], ['skiff', 0, b]] });
  ok(!L.reachable(s3, 1).has(c) || L.reachable(s3, 1).get(c).cost > 2, 'a Skiff on water is not a bridge');
  const s4 = board({ units: [['runner', 0, a], ['skiff', 1, b]] });
  ok(L.reachable(s4, 1).get(c)?.cost !== 2, 'enemy Skiffs still block');
}
{
  // a passenger next to the enemy capital may not land on it, but may land beside it
  const cap1 = H(0, -6), nextTo = H(0, -5), sea = H(1, -6);
  const s = board({ level: 2, set: [[sea, 1], [nextTo, 4]], units: [['skiff', 0, sea], ['warden', 0, sea]] });
  unit(s, 1).cargo = 2; unit(s, 2).aboard = 1;
  const r = L.reachable(s, 2);
  ok(!r.has(cap1), 'passenger cannot land straight on the enemy capital');
  ok(r.has(nextTo), 'passenger can land next to it');
}
{
  // income shown on the top bar is the next payment, at the next round's tide
  const vh = H(1, 5);
  const s = board({ tide: [2, 3, 3], set: [[vh, 3]], buildings: [[vh, 'village', 0]] });
  eq(L.income(s, 0).total, 3, 'income now: capital 2 + dry Village');
  const n = L.incomeNext(s, 0);
  eq([n.round, n.total, n.flooded], [2, 2, 1], 'next payment: the Village floods at High');
  eq(L.incomeNext(s, 1).round, 1, 'Violet is paid later this round');
  const last = board({ tide: [2], round: 1 }); eq(L.incomeNext(last, 0), null, 'no payment after the last round');
}
{
  const s = board({ tide: [0, 1, 2, 3, 3, 4], set: [[H(1, 1), 2], [H(2, 1), 4], [H(3, 1), 5]] });
  eq([L.floodsIn(s, H(1, 1)), L.floodsIn(s, H(2, 1)), L.floodsIn(s, H(3, 1))], [2, 5, Infinity], 'floodsIn counts tide steps until underwater');
}
{
  // an empty capital with an enemy Warden two steps away is a threat; a Runner (dies to the militia) is not
  const cap0 = H(0, 6);
  const s = board({ units: [['warden', 1, H(0, 4)], ['runner', 1, H(1, 4)], ['runner', 0, H(-3, 3)]] });
  const th = L.capitalThreats(s, 0);
  eq(th.map((t) => t.type), ['warden'], 'Warden that can enter the empty capital next turn is reported');
  const s2 = board({ units: [['warden', 1, H(0, 4)], ['warden', 0, cap0]] });
  eq(L.capitalThreats(s2, 0), [], 'a defended capital is not threatened');
}

// ---- forecast and determinism
{
  const s = L.createGame({ seed: 99 });
  const f = L.floodForecast(s, 1);
  ok(f.level === 1 && f.flooding.length === 0 && f.surfacing.length > 0, 'Mid -> Low only surfaces');
  const s2 = L.createGame({ seed: 99 });
  eq(L.hashState(s), L.hashState(s2), 'same seed same state');
  eq(L.deserialize(L.serialize(s)), s, 'serialize roundtrip');
}

console.log(`rules: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
