// The Threshold forecast against an exact search through the real engine (applyAction on the Long Dark
// standoff, every action except the luck-based Slip). Also the winnability assertions for the finale.
//   node tests/forecast.test.js
import { newRun, applyAction, legalActions } from '../src/rules/engine.js';
import { startStandoff } from '../src/rules/standoff.js';
import { recap } from '../src/rules/core.js';
import { thresholdForecast, bossActionValues } from '../src/rules/forecast.js';
import { SPIRIT_IDS } from '../src/rules/spirits.js';
import { generator, xmur3 } from '../src/rules/rng.js';
import { C } from '../src/rules/constants.js';
import { check, done } from './lib.js';

function base(pacts, { oil = 20, capBase = C.startCap, mercy = 0, boons = [], ghost = null, disc = 0, threads = 0 } = {}) {
  const S = newRun('fc-test');
  S.phase = 'map'; S.encounter = null; S.region = 4; S.pacts = pacts.slice(); S.boons = boons.slice(); S.ghostPact = ghost;
  S.capBase = capBase; recap(S); S.oil = oil; S.mercy = mercy; S.threads = threads;
  S.discoveries = Array.from({ length: disc }, (_, i) => ({ id: 'd' + i, label: 'd', step: 0 }));
  S.map = { nodes: {}, regions: [] }; // the standoff never reads the map; keeps the oracle fast
  return S;
}
// exact engine search: 0 dead, 1 outlast, 2 banish
function engineValue(S0, b) {
  const S = JSON.parse(JSON.stringify(S0));
  S.brightness = b;
  startStandoff(S, 'longdark', { boss: true }, []);
  const memo = new Map();
  const go = (T) => {
    if (T.phase === 'won') return T.darkBanished ? 2 : 1;
    if (T.phase === 'lost') return 0;
    const st = T.standoff;
    const k = [st.dread, st.turn, st.i, T.oil, st.firstFlareFree, st.forcedIntent, T.charges.screech, T.charges.lastBlaze, T.threads, st.salt, T.mercy].join();
    if (memo.has(k)) return memo.get(k);
    let best = 0;
    for (const a of legalActions(T)) {
      if (a.act === 'slip' || a.act === 'feint') continue;
      best = Math.max(best, go(applyAction(T, { type: 'standoff', act: a.act }).state));
      if (best === 2) break;
    }
    memo.set(k, best);
    return best;
  };
  return go(S);
}
function engineNeed(S0, b, want = 1) {
  for (let oil = 1; oil <= 70; oil++) {
    const S = { ...S0, oil, cap: Math.max(S0.cap, oil) };
    if (engineValue(S, b) >= want) return oil;
  }
  return null;
}

// 1. forecast == engine on a spread of builds
{
  const r = generator(xmur3('fc'));
  const cases = [[[], {}], [['stag'], {}], [['owl', 'toad', 'hare'], {}], [['moth', 'boar', 'heron'], {}], [['spider'], { threads: 6 }],
    [['wolf'], {}], [['crow', 'otter', 'fox'], { mercy: 1 }], [[], { mercy: 1 }], [['heron'], { boons: ['salt', 'wick'] }],
    [['owl'], { ghost: { id: 'lastBlaze' } }], [['bat', 'toad'], { disc: 9 }]];
  for (let i = 0; i < 6; i++) cases.push([r.shuffle(SPIRIT_IDS).slice(0, 1 + r.int(3)), { mercy: r.int(2), disc: r.int(12) }]);
  let ok = true, why = '';
  for (const [pacts, o] of cases) {
    const S = base(pacts, o);
    S.cap = 70; // let the search see needs above the lantern
    const f = thresholdForecast(S);
    for (const b of [0, 1, 2]) {
      const e = engineNeed(S, b, 1), eb = engineNeed(S, b, 2);
      if (e !== f.need[b] || eb !== f.banish[b]) { ok = false; why = `${pacts.join('+') || 'none'} ${JSON.stringify(o)} b${b}: forecast ${f.need[b]}/${f.banish[b]} engine ${e}/${eb}`; }
    }
    if (!ok) break;
  }
  check(`forecast: survive and banish oil match an exact engine search on ${cases.length} builds x 3 lights`, ok, why);
}
// 2. the finale is winnable from a full starting lantern
{
  const S = base([], { oil: C.startCap });
  const f = thresholdForecast(S);
  check('a full lantern at the starting capacity with no pacts has a surviving line', f.best !== null && f.best <= C.startCap, JSON.stringify(f.need));
  let bad = [];
  // (the Spider arrives with Threads: one per node entered, so at least half its maximum after region 5)
  for (const p of SPIRIT_IDS) { const T = base([p], { oil: C.startCap, threads: p === 'spider' ? C.threadMax / 2 : 0 }); const g = thresholdForecast(T); if (!(g.best !== null && g.best <= T.cap)) bad.push(p); }
  check('...and so does every single pact', bad.length === 0, bad.join(', '));
  const full = base(['moth', 'boar', 'heron'], { oil: C.startCap });
  const h = thresholdForecast(full);
  check('three fighting pacts can banish it from a full lantern at Bright', h.banish[2] !== null && h.banish[2] <= C.startCap, JSON.stringify(h.banish));
}
// 3. bossActionValues agrees with the search from the arrival state
{
  const S = base(['owl'], { oil: 18, mercy: 0 });
  S.brightness = 1; startStandoff(S, 'longdark', { boss: true }, []);
  const v = bossActionValues(S);
  const best = Math.max(...Object.values(v));
  const e = engineValue(base(['owl'], { oil: 18 }), 1);
  check('bossActionValues: the best action matches the engine search', best === e, JSON.stringify(v) + ' engine ' + e);
}
// 4. the forecast is a cheap call (it is shown on the HUD)
{
  const t0 = Date.now();
  for (let i = 0; i < 40; i++) thresholdForecast(base([SPIRIT_IDS[i % 13]], { oil: 10 + i, disc: i % 9, mercy: i % 2 }));
  const ms = (Date.now() - t0) / 40;
  check('forecast: under 60 ms per uncached build', ms < 60, ms.toFixed(1) + ' ms');
}
done();
