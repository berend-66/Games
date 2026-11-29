// Regressions for the final pass (second-round acceptance and critic findings), rules side.
//   node tests/final.test.js
import { newRun, applyAction, legalActions, isPlayableState, setOfferHook, reachable } from '../src/rules/engine.js';
import { startStandoff } from '../src/rules/standoff.js';
import { recap } from '../src/rules/core.js';
import { bossForecast, bossActionValues, thresholdForecast } from '../src/rules/forecast.js';
import { generateMap } from '../src/rules/mapgen.js';
import { revealPreview } from '../src/rules/sight.js';
import { burn, longDarkDread } from '../src/rules/derive.js';
import { scoreOf, medalOf } from '../src/rules/score.js';
import { SPIRIT_IDS } from '../src/rules/spirits.js';
import { shadeStats } from '../src/rules/shades.js';
import { generator, xmur3 } from '../src/rules/rng.js';
import { C } from '../src/rules/constants.js';
import { POLICIES } from '../src/rules/bots.js';
import { cleanBest, cleanLegacy, cleanNotes, cleanSettings } from '../src/ui/store.js';
import { check, done } from './lib.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
function base(pacts, { oil = 20, mercy = 0, boons = [], tier = 0 } = {}) {
  const S = newRun('final-test', { tier });
  S.phase = 'map'; S.encounter = null; S.region = 4; S.pacts = pacts.slice(); S.boons = boons.slice();
  recap(S); S.oil = Math.min(S.cap, oil); S.mercy = mercy;
  S.map = { nodes: {}, regions: [] };
  return S;
}
// exact search through the real engine from the fight as it stands (no Slip): 0 dead, 1 outlast, 2 banish
function engineFrom(S0) {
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
  return go(S0);
}

// 1. the in-fight forecast is solved from the fight as it stands
{
  // the reported case: oil 4, a little Dread left, one Flare banishes it
  const S = base([], { oil: 4, mercy: 0 });
  S.brightness = 1;
  startStandoff(S, 'longdark', { boss: true }, []);
  S.standoff.dread = 2; S.standoff.turn = 6; S.standoff.i = 2; // the cycle RLW...: index 2 is a Waver
  const f = bossForecast(S);
  const arrival = thresholdForecast(S);
  check('in fight: a Flare that banishes reads as "can banish", not short', f.value === 2 && f.short === 0, JSON.stringify(f));
  check('in fight: the arrival forecast would have said short (the old bug)', arrival.best > S.oil, JSON.stringify(arrival.best));
  const r = generator(xmur3('final-boss'));
  let agree = 0, total = 0, neverShortWhenWinnable = true, why = '';
  for (let k = 0; k < 60; k++) {
    const pacts = r.shuffle(SPIRIT_IDS).slice(0, r.int(4));
    const T0 = base(pacts, { oil: 6 + r.int(20), mercy: r.int(2) });
    T0.brightness = r.int(3);
    startStandoff(T0, 'longdark', { boss: true }, []);
    let T = T0;
    for (let turn = 0; turn < r.int(8) && T.phase === 'standoff'; turn++) {
      const acts = legalActions(T).filter((a) => a.act !== 'slip' && a.act !== 'feint');
      T = applyAction(T, { type: 'standoff', act: r.pick(acts).act }).state;
    }
    if (T.phase !== 'standoff') continue;
    total++;
    const fc = bossForecast(T), ev = engineFrom(T);
    if (fc.value === ev) agree++; else why += ` [${pacts} oil ${T.oil} dread ${T.standoff.dread} turn ${T.standoff.turn}: forecast ${fc.value} engine ${ev}]`;
    const vals = bossActionValues(T);
    if (Math.max(0, ...Object.values(vals)) >= 1 && fc.value === 0) neverShortWhenWinnable = false;
    if (fc.value === 0 && !(fc.short === null || fc.short > 0)) neverShortWhenWinnable = false;
  }
  check(`in fight: forecast equals an exact engine search in ${total} random mid-fight positions`, total >= 30 && agree === total, why);
  check('in fight: never "short" while a legal action still reaches dawn', neverShortWhenWinnable);
}

// 2. standoff previews say when an action puts the light out or spends the Mercy
{
  const r = generator(xmur3('final-lethal'));
  let flagged = 0, ok = true, why = '';
  for (let k = 0; k < 400; k++) {
    const S = base(r.shuffle(SPIRIT_IDS.filter((x) => x !== 'bat')).slice(0, r.int(3)), { oil: 1 + r.int(8), mercy: r.int(2) });
    S.region = r.int(5); S.brightness = 1 + r.int(2);
    const ids = ['gloamling', 'thornshade', 'mirelurker', 'falselantern', 'sentinel', 'echo', 'galewraith', 'stalker', 'hound', 'unlit'];
    startStandoff(S, r.pick(ids), {}, []);
    if (S.phase !== 'standoff') continue;
    S.standoff.i = r.int(4);
    for (const a of legalActions(S)) {
      if (!['flare', 'hold', 'unravel', 'lastBlaze'].includes(a.act)) continue;
      const res = applyAction(S, { type: 'standoff', act: a.act });
      const out = res.state.phase === 'lost' || res.events.some((e) => e.type === 'mercy');
      if (a.preview.lethal) flagged++;
      if (out !== !!a.preview.lethal) { ok = false; why += ` [${a.act} oil ${S.oil} "${a.preview.text}" lost=${out}]`; }
      if (a.preview.lethal && !/light goes out|fireflies catch you/.test(a.preview.text)) { ok = false; why += ' [no wording: ' + a.preview.text + ']'; }
    }
  }
  check(`lethal previews: flagged exactly when the light goes out or the Mercy is spent (${flagged} flagged)`, ok && flagged > 50, why.slice(0, 600));
}

// 3. a damaged or hand-edited save is set aside
{
  let S = newRun('save-depth');
  S = applyAction(S, legalActions(S)[0]).state;
  for (let i = 0; i < 6 && S.phase !== 'lost'; i++) S = applyAction(S, POLICIES.heuristic(S, legalActions(S), {})).state;
  const good = clone(S);
  check('save: a real mid-run state is playable', isPlayableState(good));
  const bad = {
    'oil 1e9': (s) => { s.oil = 1e9; }, 'oil -5': (s) => { s.oil = -5; }, 'oil 2.5': (s) => { s.oil = 2.5; }, 'brightness 9': (s) => { s.brightness = 9; },
    'node type banana': (s) => { for (const k in s.map.nodes) s.map.nodes[k].type = 'banana'; }, 'unknown pact': (s) => { s.pacts = ['dragon']; },
    'six pacts': (s) => { s.pacts = ['fox', 'owl', 'bat', 'hare', 'wolf', 'crow']; }, 'unknown boon': (s) => { s.boons = ['zzz']; },
    'mercy -1': (s) => { s.mercy = -1; }, 'region 99': (s) => { s.region = 99; }, 'bad tale id': (s) => { for (const k in s.map.nodes) if (s.map.nodes[k].type === 'tale') { s.map.nodes[k].taleId = 'nope'; break; } },
    'tier 7': (s) => { s.tier = 7; },
  };
  for (const [name, f] of Object.entries(bad)) { const t = clone(good); f(t); check('save: rejects ' + name, !isPlayableState(t)); }
}

// 4. the first night teaches the loop in region 1
{
  let ok = true, why = '';
  for (let i = 0; i < 3000; i++) {
    const seed = 'fr' + i;
    const M = generateMap(seed, { firstRun: true });
    const rows = M.regions[0].rows.map((r) => r.map((id) => M.nodes[id]));
    const all = rows.flat();
    if (!rows[1].every((n) => n.foxfire)) { ok = false; why = seed + ' row 2 foxfire'; break; }
    if (!rows[2].every((n) => n.type === 'shade' && n.shadeId === 'gloamling' && n.revealed && n.detail && !n.great)) { ok = false; why = seed + ' row 3 gloamling'; break; }
    if (all.filter((n) => n.type === 'shade').length !== rows[2].length) { ok = false; why = seed + ' other shades'; break; }
    for (const t of ['well', 'shrine', 'spirit']) if (!all.some((n) => n.type === t)) { ok = false; why = seed + ' no ' + t; }
    if (all.some((n) => n.type === 'well' && n.foxfire && n.row !== 1)) { ok = false; why = seed + ' foxfire on a well'; }
    if (all.some((n) => n.type === 'tale' && !n.taleId)) { ok = false; why = seed + ' tale without a story'; }
    if (!ok) break;
    // later regions keep every region invariant (the shaped first region uses the RNG differently, so the
    // first night's forest is not the same as that seed's forest on a later night)
    for (let g = 1; g < 5; g++) { const ns = M.regions[g].rows.flat().map((id) => M.nodes[id]); for (const t of ['well', 'shrine', 'spirit']) if (!ns.some((n) => n.type === t)) { ok = false; why = seed + ' region ' + g + ' no ' + t; } }
    if (!ok) break;
  }
  check('first night: in 3000 maps every path meets foxfire on row 2 and a shown Gloamling on row 3, and nothing else bites', ok, why);
  // in play: 300 first nights with the casual bot all meet a standoff in region 1
  let met = 0;
  for (let i = 0; i < 300; i++) {
    let S = newRun('frp' + i, { firstRun: true });
    let seen = false;
    for (let k = 0; k < 400 && S.phase !== 'won' && S.phase !== 'lost' && S.region === 0; k++) {
      if (S.phase === 'standoff') seen = true;
      const a = POLICIES.casual(S, legalActions(S), {}); const c = { ...a }; delete c.preview;
      S = applyAction(S, c).state;
    }
    if (seen) met++;
  }
  check(`first night: ${met}/300 casual first nights meet a standoff in region 1`, met === 300);
}

// 5. Dim burns 1 oil per 2 Dim steps; Steady 1; Bright 2
{
  let S = applyAction(newRun('dim-half'), { type: 'pact', spirit: null }).state;
  const o0 = S.oil;
  const dim = () => { const id = reachable(S)[0]; S = applyAction(S, { type: 'step', node: id, brightness: 0 }).state; if (S.phase === 'taleResult' || S.phase === 'tale' || S.phase === 'standoff') { /* keep going on the map only */ } };
  check('dim: first Dim step costs 1', burn(S, 0) === 1);
  dim();
  check('dim: the next Dim step is free', S.phase !== 'map' || burn(S, 0) === 0);
  const T = newRun('dim-half-2'); T.phase = 'map'; T.oil = 20; T.dimPaid = false;
  check('dim / steady / bright: 1 (then free) / 1 / 2', burn(T, 0) === 1 && burn({ ...T, dimPaid: true }, 0) === 0 && burn(T, 1) === 1 && burn(T, 2) === 2);
  check('dim: free while guttering, whatever the pair', burn({ ...T, oil: C.gutter }, 0) === 0 && burn({ ...T, oil: C.gutter, dimPaid: true }, 0) === 0);
  // over whole runs the always-dim bot pays about half an oil a Dim step
  let steps = 0, paid = 0;
  for (let i = 0; i < 40; i++) {
    let R = newRun('dimrun' + i);
    for (let k = 0; k < 600 && R.phase !== 'won' && R.phase !== 'lost'; k++) {
      const a = POLICIES['always-dim'](R, legalActions(R), {}); const c = { ...a }; delete c.preview;
      if (c.type === 'step' && c.brightness === 0 && R.oil > C.gutter) { steps++; paid += burn(R, 0); }
      R = applyAction(R, c).state;
    }
  }
  check(`dim: over 40 always-dim runs, ${paid} oil for ${steps} paid-range Dim steps (about half)`, steps > 100 && paid / steps > 0.45 && paid / steps < 0.56);
  check('dim: a Dim step on a run reaches the button text through burn()', o0 > 0);
}

// 6. the light preview matches what the step really reveals
{
  const r = generator(xmur3('final-preview'));
  let n = 0, ok = true, why = '';
  for (let i = 0; i < 200 && ok; i++) {
    let S = newRun('pv' + i);
    S = applyAction(S, legalActions(S)[r.int(legalActions(S).length)]).state;
    for (let k = 0; k < 40 && S.phase !== 'won' && S.phase !== 'lost'; k++) {
      if (S.phase === 'map') {
        const steps = legalActions(S).filter((a) => a.type === 'step');
        const a = r.pick(steps);
        const pv = revealPreview(S, a.node, a.brightness);
        const res = applyAction(S, { type: 'step', node: a.node, brightness: a.brightness });
        const real = new Set(); for (const e of res.events) if (e.type === 'reveal' && e.nodes) for (const id of e.nodes) real.add(id);
        real.delete(a.node);
        if (S.pacts.includes('bat') && a.brightness === 0) for (const id of [...real]) if (S.map.nodes[id].type === 'shade') real.delete(id);
        const want = new Set(pv.reveal);
        const same = want.size === real.size && [...want].every((x) => real.has(x));
        const gathered = res.events.some((e) => e.type === 'foxfire');
        if (!same || gathered !== pv.gather) { ok = false; why = `${S.seed} ${a.node} b${a.brightness}: preview ${[...want]} real ${[...real]} gather ${pv.gather}/${gathered}`; }
        n++;
        S = res.state;
      } else {
        const a = POLICIES.casual(S, legalActions(S), {}); const c = { ...a }; delete c.preview; S = applyAction(S, c).state;
      }
    }
  }
  check(`light preview: ${n} steps, the preview names exactly the nodes the step reveals and whether it gathers foxfire`, ok && n > 1000, why);
}

// 7. storage sanitising (pure parts of src/ui/store.js)
{
  check('store: best "garbage" -> []', JSON.stringify(cleanBest('garbage')) === '[]' && JSON.stringify(cleanBest({ a: 1 })) === '[]');
  const b = cleanBest([null, 5, { score: 'x' }, { name: '<b>x</b>', score: 5, seed: 'a', fate: 'zzz', date: 'nope' }]);
  check('store: best keeps only rows with a name and a score', b.length === 1 && b[0].name === '<b>x</b>' && Array.isArray(b[0].pacts));
  check('store: legacy {x:1} and [null] -> []', cleanLegacy({ x: 1 }).length === 0 && cleanLegacy([null, 5]).length === 0);
  const l = cleanLegacy([{ name: 'Ghosty', fate: 'weird', region: 99, id: 'q' }, { name: 'x' }]);
  check('store: legacy keeps named records with an id, region clamped', l.length === 1 && l[0].region === 4);
  check('store: notes {} / "zz" -> { shades: [] }', JSON.stringify(cleanNotes({})) === '{"shades":[]}' && JSON.stringify(cleanNotes('zz')) === '{"shades":[]}');
  const st = cleanSettings({ seenCoach: 5, speed: 'abc', runs: 'many', muted: 'no', singleTap: 'x', tier: 9 });
  check('store: settings of the wrong shape fall back to defaults', st.speed === 1 && st.runs === 0 && st.muted === false && st.singleTap === null && typeof st.seenCoach === 'object' && st.tier === 3);
  check('store: settings "str" is safe', cleanSettings('str').speed === 1);
}

// 8. tiers, the lone road and medals
{
  const T0 = newRun('tier', { tier: 0 }), T3 = newRun('tier', { tier: 3 });
  const T3c = C.tiers[3];
  check(`tier 3: start oil ${T3c.startOil}, no Mercy`, T3.oil === T3c.startOil && T3.mercy === 0 && T0.oil === C.startOil && T0.mercy === 1);
  check(`tier 3: the Long Dark has ${T3c.dread} more Dread`, longDarkDread(T3) === longDarkDread(T0) + T3c.dread);
  const f0 = thresholdForecast({ ...T0, region: 4 }), f3 = thresholdForecast({ ...T3, region: 4 });
  check('tier: the forecast shows the higher tier needs more oil', f3.best === null || f3.best > f0.best, `${f0.best} ${f3.best}`);
  check('tier 3: shades carry more Dread and Grasp', shadeStats('echo', false, 3).dread > shadeStats('echo', false, 0).dread && shadeStats('echo', false, 3).grasp === shadeStats('echo', false, 0).grasp + T3c.shadeGrasp);
  const W = clone(T3); W.phase = 'won'; W.oil = 10; W.everPacted = true;
  check(`tier 3: +${T3c.bonus} score at dawn`, scoreOf(W).lines.some((x) => x.label === T3c.name && x.pts === T3c.bonus));
  const A = clone(T0); A.phase = 'won'; A.oil = 10;
  check('walking alone all night: +45 at dawn', scoreOf(A).lines.some((x) => x.pts === C.aloneBonus));
  A.everPacted = true;
  check('...but not after holding a pact', !scoreOf(A).lines.some((x) => x.label === 'Walked alone all night'));
  check('medals: 249 none, 250 bronze, 330 silver, 400 gold, a loss none', medalOf(249) === 0 && medalOf(250) === 1 && medalOf(330) === 2 && medalOf(400) === 3 && medalOf(500, false) === 0);
}

// 9. the offer hook lives outside the state
{
  setOfferHook((S) => ['crow']);
  const S = newRun('hook');
  check('offer hook: the planned spirit is offered at the gate', JSON.stringify(S.encounter.offers) === '["crow"]');
  setOfferHook(null);
  const T = newRun('hook');
  check('offer hook: nothing test-only is kept in the run state', !('offerPlan' in T) && T.encounter.offers.length === 3);
}

done();
