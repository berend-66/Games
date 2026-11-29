// node tests/storage.test.mjs — what the game reads back from localStorage is validated (autosave, difficulty,
// daily records). Runs src/ui/storage.js against an in-memory localStorage.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};
const quiet = console.info; console.info = () => {};
const { storage, validDifficulty, saveProblem, validDaily } = await import('../src/ui/storage.js');
const L = await import('../src/rules/index.js');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
const put = (k, v) => mem.set('lowtide.' + k, typeof v === 'string' ? v : JSON.stringify(v));

// a real mid-game state: a few turns of random legal play
let s = L.createGame({ seed: 77 });
const rnd = L.mulberry32(5);
while (s.round < 4) { const a = L.legalActions(s); s = L.applyAction(s, a[Math.floor(rnd() * a.length)]).state; }
const good = { v: 1, state: s, difficulty: 'medium', dateKey: null, savedAt: 1 };
const clone = (x) => JSON.parse(JSON.stringify(x));

// difficulty names
for (const d of ['easy', 'medium', 'hard']) ok(validDifficulty(d), `difficulty ${d} valid`);
for (const d of ['banana', '__proto__', 'constructor', 'toString', '', null, undefined, 3]) ok(!validDifficulty(d), `difficulty ${String(d)} rejected`);

// a good save survives and resumes
storage.save = good;
ok(storage.save && storage.save.state.round === s.round, 'a valid save reads back');
ok(saveProblem(clone(good)) === null, 'saveProblem(valid) is null');
const daily = clone(good); daily.state = L.createGame({ seed: 1862621639, mode: 'daily' }); daily.dateKey = '2026-11-28';
ok(saveProblem(daily) === null, 'a daily save with its date key is valid');

// broken saves are rejected and deleted
const cases = {
  badDiff: (x) => { x.difficulty = 'banana'; },
  protoDiff: (x) => { x.difficulty = '__proto__'; },
  oldVersion: (x) => { delete x.state.stats; },
  saveVersion: (x) => { x.v = 0; },
  stateVersion: (x) => { x.state.v = 2; },
  noUnits: (x) => { delete x.state.units; },
  hugeUnits: (x) => { x.state.units = new Array(500).fill(x.state.units[0]); },
  badPos: (x) => { x.state.units[0].pos = 1e9; },
  badHp: (x) => { x.state.units[0].hp = 99; },
  dupId: (x) => { x.state.units[1].id = x.state.units[0].id; },
  badType: (x) => { x.state.units[0].type = 'dragon'; },
  wrongMap: (x) => { x.state.map.elev[5] = 9; },
  truncatedElev: (x) => { x.state.map.elev = x.state.map.elev.slice(0, 20); },
  badRound: (x) => { x.state.round = 99; },
  badTurn: (x) => { x.state.turn = 2; },
  badShells: (x) => { x.state.shells = ['a', 1]; },
  hugeHistory: (x) => { x.state.stats.beaconHistory = new Array(10000).fill([0, 0]); },
  badMode: (x) => { x.state.mode = 'tutorial'; },
  badBuilding: (x) => { x.state.buildings[x.state.map.beacons[0]] = { type: 'castle', owner: 0 }; },
  noCapital: (x) => { delete x.state.buildings[x.state.map.caps[0]]; },
  badDate: (x) => { x.dateKey = { y: 1 }; },
  stateNull: (x) => { x.state = null; },
};
for (const [name, f] of Object.entries(cases)) {
  const x = clone(good); f(x);
  put('save', x);
  ok(storage.save === null, `${name}: broken save reads as none`);
  ok(!mem.has('lowtide.save'), `${name}: broken save deleted`);
}
put('save', '{"v":1,"state":{"map"'); ok(storage.save === null && !mem.has('lowtide.save'), 'truncated JSON rejected');
put('save', '[1,2,3]'); ok(storage.save === null, 'array rejected');

// remembered difficulty
put('difficulty', 'banana'); ok(storage.difficulty === 'easy', 'unknown remembered difficulty falls back to easy');
put('difficulty', '__proto__'); ok(storage.difficulty === 'easy', '__proto__ remembered difficulty falls back');
put('hasWin', true); put('difficulty', 'constructor'); ok(storage.difficulty === 'medium', 'fallback is medium after a win');
storage.difficulty = 'nonsense'; ok(mem.get('lowtide.difficulty') === 'constructor', 'invalid difficulty is never written');
storage.difficulty = 'hard'; ok(storage.difficulty === 'hard', 'valid difficulty stored');

// daily records
put('daily.2026-11-29', { outcome: 5, diff: 'easy', reason: 'x' }); ok(storage.daily('2026-11-29') === null, 'daily with a numeric outcome rejected');
put('daily.2026-11-29', '"win"'); ok(storage.daily('2026-11-29') === null, 'daily stored as a string rejected');
put('daily.2026-11-29', { outcome: 'win', diff: '__proto__', reason: 'x' }); ok(storage.daily('2026-11-29') === null, 'daily with a bad difficulty rejected');
put('daily.2026-11-29', 'not json'); ok(storage.daily('2026-11-29') === null, 'daily that is not JSON rejected');
storage.setDaily('2026-11-29', { outcome: 'loss', diff: 'easy', diffRank: 0, reason: 'beacons 1–3' });
ok(validDaily(storage.daily('2026-11-29')) && storage.daily('2026-11-29').outcome === 'loss', 'setDaily overwrites a corrupt record');
storage.setDaily('2026-11-29', { outcome: 'win', diff: 'easy', diffRank: 0, reason: 'capital' });
storage.setDaily('2026-11-29', { outcome: 'loss', diff: 'hard', diffRank: 2, reason: 'capital' });
ok(storage.daily('2026-11-29').outcome === 'win', 'the best daily result is kept');

// blocked storage: every access is guarded
const real = globalThis.localStorage;
globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
let threw = false;
try { void storage.save; storage.save = good; void storage.difficulty; storage.clearSave(); void storage.daily('x'); void storage.autoZoom; } catch { threw = true; }
ok(!threw, 'blocked localStorage never throws');
globalThis.localStorage = real;

console.info = quiet;
console.log(`storage: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
