// The pure rules engine: newRun, legalActions, applyAction, snapshot.
import { C, REGIONS, BRIGHT_NAMES } from './constants.js';
import { makeStream, roll } from './rng.js';
import { generateMap, wayId } from './mapgen.js';
import { SPIRIT, SPIRIT_IDS, FIRST_RUN_TRIO } from './spirits.js';
import { GHOST } from './ghosts.js';
import { SHADES, REGION_SHADES } from './shades.js';
import { BOON } from './boons.js';
import { TALE, choiceCost } from './tales.js';
import { nameFromSeed } from './names.js';
import {
  has, owns, burn, canStepAt, guttering, wellResult, restResult, foxfireGain, boonCost, taleRiskChance,
} from './derive.js';
import { gain, setOil, lose1, hurt, discover, recap, log, regionName, finish } from './core.js';
import { reveal, revealRegion, revealRowZero, foxSeeRegion, outsOf } from './sight.js';
import { startStandoff, standoffOptions, applyStandoff } from './standoff.js';
import { scoreOf } from './score.js';
import { pickGhost } from './legacy.js';

export const VERSION = '1.2.0';
export const STATE_V = 2; // bump when the saved state's shape changes; older saves are discarded
const clone = (x) => JSON.parse(JSON.stringify(x));

// An injection point for simulations (tests/harness.js uses it to steer offers toward a planned build
// through the game's own encounters). The game itself never sets it. hook(S) -> [spirit ids] | null.
let offerHook = null;
export function setOfferHook(fn) { offerHook = typeof fn === 'function' ? fn : null; }
const planned = (S) => (offerHook ? offerHook(S) || null : null);

function drawSpirits(S, n, exclude = []) {
  let pool = SPIRIT_IDS.filter((id) => !S.pacts.includes(id) && !exclude.includes(id));
  const out = [];
  const plan = planned(S);
  if (plan) for (const id of plan) if (out.length < n && pool.includes(id) && S.pacts.length < C.maxPacts) { out.push(id); pool = pool.filter((x) => x !== id); }
  while (out.length < n && pool.length) {
    const id = pool[Math.floor(roll(S, 'offer') * pool.length)];
    out.push(id);
    pool = pool.filter((x) => x !== id);
  }
  return out;
}

export function newRun(seed, opts = {}) {
  seed = String(seed);
  const tier = Math.max(0, Math.min(C.tiers.length - 1, opts.tier | 0));
  const T = C.tiers[tier];
  const S = {
    v: STATE_V, seed, mode: opts.mode || 'random', name: nameFromSeed(seed), version: VERSION, tier,
    rng: { tale: makeStream(seed, 'tale'), standoff: makeStream(seed, 'standoff'), offer: makeStream(seed, 'offer'), legacy: makeStream(seed, 'legacy') },
    phase: 'gate', oil: T.startOil, capBase: C.startCap, cap: C.startCap, mercy: T.mercy, steps: 0, brightness: 1, dimPaid: false, everPacted: false,
    pos: null, region: 0, row: -1, pacts: [], ghostPact: null, boons: [], weaken: 0, threads: 0,
    charges: { feint: 1, screech: 1, lastBlaze: 1 }, regionCounters: { dimSteps: 0, shadeNodes: 0 },
    discoveries: [], met: { spirits: [], shades: [] }, map: generateMap(seed, { firstRun: !!opts.firstRun }),
    encounter: null, standoff: null, log: [], death: null, result: null, darkBanished: false,
    ghostPlan: null, legacyLostName: null, firstRun: !!opts.firstRun, grace: {},
  };
  const legacy = Array.isArray(opts.legacy) ? opts.legacy : [];
  if (legacy.length) S.legacyLostName = legacy[legacy.length - 1].name || null;
  S.ghostPlan = pickGhost(S, legacy);
  const plan = planned(S);
  S.encounter = { kind: 'gate', offers: plan ? plan.slice(0, 1) : opts.firstRun ? FIRST_RUN_TRIO.slice() : drawSpirits(S, 3) };
  log(S, `${S.name} lights the lantern at the Dusk Gate.`);
  return S;
}

export function reachable(S) {
  if (S.phase !== 'map') return [];
  if (S.pos === null) return S.map.regions[0].rows[0].slice();
  const n = S.map.nodes[S.pos];
  if (n.type === 'waystone') return S.map.regions[n.region + 1].rows[0].slice();
  return outsOf(S, n);
}

// What the UI shows for a tale: every choice, enabled or not, with the reason.
export function taleView(S) {
  if (!S.encounter || S.encounter.kind !== 'tale') return null;
  const t = TALE[S.encounter.taleId];
  return {
    id: t.id, title: t.title, text: t.text,
    choices: t.choices.map((c, i) => {
      const cost = effCost(S, c);
      let reason = null;
      if (c.gate === 'dim' && S.brightness !== 0) reason = 'Needs Dim light';
      else if (c.gate === 'bright' && S.brightness !== 2) reason = 'Needs Bright light';
      else if (c.gate && c.gate.startsWith('spirit:') && !has(S, c.gate.slice(7))) reason = 'Needs the ' + SPIRIT[c.gate.slice(7)].name + ' pact';
      else if (c.gate === 'low' && !guttering(S)) reason = 'Only when your lantern gutters';
      else if (c.gate === 'ghost' && !S.ghostPact) reason = 'Needs a ghost pact';
      else if (cost > 0 && S.oil <= cost) reason = 'Not enough oil';
      return { i, label: c.label, gate: c.gate, effects: c.effects, cost, enabled: !reason, reason, otter: has(S, 'otter') };
    }),
  };
}
function effCost(S, c) { const k = choiceCost(c); return k > 0 && has(S, 'otter') ? k - 1 : k; }

export function legalActions(S) {
  const A = [];
  const E = S.encounter;
  switch (S.phase) {
    case 'gate':
      for (const id of E.offers) A.push({ type: 'pact', spirit: id });
      // walking alone is the hard road; it is not offered on a first night
      if (!S.firstRun) A.push({ type: 'pact', spirit: null, preview: { text: `+${C.walkAloneOil} oil` } });
      break;
    case 'map':
      for (const node of reachable(S))
        for (const b of [0, 1, 2]) if (canStepAt(S, b)) {
          const n = burn(S, b);
          A.push({ type: 'step', node, brightness: b, preview: { burn: n, after: S.oil - n, text: `${S.oil} -> ${S.oil - n}` } });
        }
      break;
    case 'standoff':
      for (const o of standoffOptions(S)) A.push({ type: 'standoff', act: o.act, preview: { text: o.preview, cost: o.cost, chance: o.chance, lethal: !!o.lethal } });
      break;
    case 'tale':
      for (const c of taleView(S).choices) if (c.enabled) A.push({ type: 'tale', choice: c.i, preview: { text: c.label } });
      break;
    case 'taleResult':
      A.push({ type: 'continue' });
      break;
    case 'well':
      A.push({ type: 'well', choice: 'fill', preview: { after: wellResult(S) } });
      A.push({ type: 'well', choice: 'scry', preview: { after: Math.min(S.cap, S.oil + C.scry) } });
      break;
    case 'shrine':
      for (const id of E.boons) { const k = boonCost(S, id); if (S.oil > k && !owns(S, id)) A.push({ type: 'shrine', boon: id, preview: { cost: k } }); }
      A.push({ type: 'shrine', boon: null });
      break;
    case 'spirit':
      pushAccepts(S, A, (release) => ({ type: 'spirit', accept: true, ...(release ? { release } : {}) }));
      A.push({ type: 'spirit', accept: false, preview: { text: `+${C.declineOil} oil` } });
      break;
    case 'waystone':
      A.push({ type: 'waystone', choice: 'rest', preview: { after: restResult(S) } });
      A.push({ type: 'waystone', choice: 'trim', preview: { cap: S.cap + C.trimCap } });
      for (const id of E.offers) pushAccepts(S, A, (release) => ({ type: 'waystone', choice: 'commune', spirit: id, ...(release ? { release } : {}) }));
      A.push({ type: 'waystone', choice: 'commune', spirit: null });
      break;
    case 'threshold':
      // the light you face the Long Dark with is chosen here, for free; the one you walked in with first
      for (const b of [S.brightness, ...[0, 1, 2].filter((x) => x !== S.brightness)]) A.push({ type: 'threshold', choice: 'face', brightness: b });
      if (S.pacts.length && !E.gaveBack) A.push({ type: 'threshold', choice: 'giveback', preview: { text: `+${C.givebackOil * S.pacts.length} oil, lose ${S.pacts.length} pact${S.pacts.length > 1 ? 's' : ''}` } });
      break;
    case 'ghost':
      A.push({ type: 'ghost', choice: 'accept' });
      if (S.oil > C.ghostRest) A.push({ type: 'ghost', choice: 'rest' });
      A.push({ type: 'ghost', choice: 'leave' });
      break;
    default:
      break;
  }
  return A;
}
function pushAccepts(S, A, make) {
  if (S.pacts.length < C.maxPacts) A.push(make(null));
  else for (const p of S.pacts) A.push(make(p));
}

const KEYS = ['type', 'spirit', 'node', 'brightness', 'act', 'choice', 'boon', 'accept', 'release'];
function same(a, b) { return KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null)); }

export function applyAction(state, action) {
  if (!action || !legalActions(state).some((a) => same(a, action))) {
    throw new Error('Illegal action in phase ' + state.phase + ': ' + JSON.stringify(action));
  }
  const S = clone(state);
  const ev = [];
  const E = S.encounter;
  switch (action.type) {
    case 'pact':
      if (action.spirit) addPact(S, action.spirit, null, ev);
      else { gain(S, C.walkAloneOil, ev, 'alone'); log(S, 'You walk alone. The lantern is fuller for it.'); }
      enterRegion(S, 0, ev);
      break;
    case 'step': doStep(S, action.node, action.brightness, ev); break;
    case 'standoff': applyStandoff(S, action.act, ev); break;
    case 'tale': doTale(S, action.choice, ev); break;
    case 'continue': {
      const pend = E.pending;
      S.encounter = null; S.phase = 'map';
      if (pend === 'offer') openSpirit(S, drawSpirits(S, 1)[0], ev);
      else if (pend === 'standoff') startStandoff(S, REGION_SHADES[Math.min(S.region, 4)][0], { nodeId: S.pos }, ev);
      break;
    }
    case 'well':
      if (action.choice === 'fill') { setOil(S, wellResult(S), ev, 'well'); log(S, 'You fill the lantern at the well.'); }
      else { gain(S, C.scry, ev, 'scry'); ev.push({ type: 'reveal', nodes: revealRegion(S, S.region) }); log(S, 'In the well\'s face you see the whole of ' + regionName(S.region) + '.'); }
      S.phase = 'map'; S.encounter = null;
      break;
    case 'shrine':
      if (action.boon) {
        const k = boonCost(S, action.boon);
        S.oil -= k; ev.push({ type: 'oil', delta: -k, why: 'shrine' });
        S.boons.push(action.boon);
        if (action.boon === 'reservoir') { S.capBase += 8; recap(S); }
        if (action.boon === 'seed') S.mercy++;
        ev.push({ type: 'boon', id: action.boon });
        log(S, `You leave ${k} oil at the shrine and take the ${BOON[action.boon].name}.`);
      } else log(S, 'You bow to the shrine and walk on.');
      S.phase = 'map'; S.encounter = null;
      break;
    case 'spirit':
      if (action.accept) addPact(S, E.spiritId, action.release || null, ev);
      else { gain(S, C.declineOil, ev, 'decline'); log(S, `You decline the ${SPIRIT[E.spiritId].name}. It leaves you a little light anyway.`); }
      S.phase = 'map'; S.encounter = null;
      break;
    case 'waystone':
      settleWaystone(S, action, ev);
      break;
    case 'threshold':
      if (action.choice === 'giveback') {
        const n = S.pacts.length;
        for (const p of S.pacts) ev.push({ type: 'release', id: p });
        S.pacts = [];
        recap(S);
        gain(S, C.givebackOil * n, ev, 'giveback');
        E.gaveBack = true;
        ev.push({ type: 'giveback', n });
        log(S, `You give the forest back its light. ${n === 1 ? 'The spirit goes' : 'The spirits go'} out into the trees, and leave the oil behind.`);
      } else {
        S.brightness = action.brightness;
        startStandoff(S, 'longdark', { boss: true, nodeId: S.pos }, ev);
      }
      break;
    case 'ghost': {
      const rec = E.record;
      if (action.choice === 'accept') {
        S.ghostPact = { id: S.ghostPlan.ghostId, shadeId: rec.shadeId || null, fromName: rec.name };
        S.everPacted = true;
        if (S.ghostPact.id === 'grudge' && !S.ghostPact.shadeId) S.ghostPact.shadeId = REGION_SHADES[Math.min(rec.region | 0, 4)][0];
        recap(S);
        S.charges.lastBlaze = 1;
        ev.push({ type: 'pact', id: S.ghostPact.id, ghost: true });
        log(S, `You take up ${rec.name}'s pact: ${GHOST[S.ghostPact.id].name}.`);
      } else if (action.choice === 'rest') {
        S.oil -= C.ghostRest; ev.push({ type: 'oil', delta: -C.ghostRest, why: 'ghost' });
        ev.push({ type: 'atRest', recordId: rec.id });
        discover(S, 'rest:' + rec.id, 'Laid to rest: ' + rec.name, ev);
        log(S, `You light ${rec.name}'s lantern. They go on ahead, and do not come back.`);
      } else log(S, `You nod to ${rec.name} and walk on.`);
      openWaystone(S, ev, E.demands);
      break;
    }
    default: throw new Error('Unknown action ' + action.type);
  }
  return { state: S, events: ev };
}

function addPact(S, id, release, ev) {
  if (release) {
    S.pacts = S.pacts.filter((p) => p !== release);
    ev.push({ type: 'release', id: release });
    log(S, `You release the ${SPIRIT[release].name}.`);
  }
  S.pacts.push(id);
  S.everPacted = true;
  recap(S);
  // a pact taken mid-region starts asking at the next region's waystone
  if (S.phase === 'spirit') { S.grace = S.grace || {}; S.grace[id] = S.region; }
  else if (S.grace) delete S.grace[id];
  // spirit nodes further on that hold this spirit now show the one you will really meet there
  for (const n of Object.values(S.map.nodes)) {
    if (n.type === 'spirit' && !n.visited && n.spiritId === id) n.spiritId = drawSpirits(S, 1)[0] || n.spiritId;
  }
  if (!S.met.spirits.includes(id)) S.met.spirits.push(id);
  discover(S, 'spirit:' + id, 'Met the ' + SPIRIT[id].name, ev);
  if (id === 'fox') { S.charges.feint = 1; if (S.region < C.regions) foxSeeRegion(S, S.region); }
  if (id === 'owl') S.charges.screech = 1;
  ev.push({ type: 'pact', id });
  log(S, `Pact with the ${SPIRIT[id].name}, ${SPIRIT[id].epithet}.`);
}

function enterRegion(S, g, ev) {
  S.region = g; S.row = -1;
  S.regionCounters = { dimSteps: 0, shadeNodes: 0 };
  S.charges.feint = 1; S.charges.screech = 1;
  S.phase = 'map'; S.encounter = null;
  ev.push({ type: 'region', region: g });
  ev.push({ type: 'reveal', nodes: revealRowZero(S, g) });
  log(S, 'You enter ' + REGIONS[g].name + '.');
}

function doStep(S, nodeId, b, ev) {
  const cost = burn(S, b);
  S.oil -= cost;
  // Dim burns 1 oil per 2 steps: a paid Dim step also pays for the next one (guttering steps are free)
  if (b === 0 && !guttering(S, S.oil + cost)) S.dimPaid = cost > 0;
  ev.push({ type: 'burn', n: cost, brightness: b });
  S.steps++;
  S.brightness = b;
  if (b === 0) S.regionCounters.dimSteps++;
  if (has(S, 'spider')) S.threads = Math.min(C.threadMax, S.threads + 1);
  const node = S.map.nodes[nodeId];
  const ambushed = node.type === 'shade' && !node.revealed;
  const from = S.pos;
  S.pos = nodeId; S.row = node.row;
  node.visited = true;
  ev.push({ type: 'move', node: nodeId, from, brightness: b });
  if (node.type === 'waystone' || node.type === 'threshold') { arriveWaystone(S, node, ev); return; }
  node.revealed = true;
  ev.push({ type: 'reveal', nodes: reveal(S, nodeId, b) });
  if (node.foxfire && (b === 0 || (b === 1 && owns(S, 'lens'))) && !node.foxTaken) {
    node.foxTaken = true;
    const n = foxfireGain(S);
    ev.push({ type: 'foxfire', n });
    log(S, `Foxfire, cold and green, gathers into the lantern: +${n}.`);
    gain(S, n, ev, 'foxfire');
    discover(S, 'foxfire:' + S.region, 'Foxfire in ' + REGIONS[S.region].name, ev);
  }
  switch (node.type) {
    case 'tale':
      S.phase = 'tale'; S.encounter = { kind: 'tale', taleId: node.taleId, nodeId };
      break;
    case 'shade':
      S.regionCounters.shadeNodes++;
      startStandoff(S, node.shadeId, { great: !!node.great, ambushed, nodeId }, ev);
      break;
    case 'well': S.phase = 'well'; S.encounter = { kind: 'well', nodeId }; break;
    case 'shrine': S.phase = 'shrine'; S.encounter = { kind: 'shrine', nodeId, boons: node.boons.filter((x) => !owns(S, x)) }; break;
    case 'spirit': {
      let id = node.spiritId;
      if (S.pacts.includes(id)) id = drawSpirits(S, 1)[0];
      openSpirit(S, id, ev);
      break;
    }
    default: S.phase = 'map';
  }
}

function openSpirit(S, id, ev) {
  if (!id) { S.phase = 'map'; return; }
  S.phase = 'spirit'; S.encounter = { kind: 'spirit', spiritId: id };
  if (!S.met.spirits.includes(id)) S.met.spirits.push(id);
  discover(S, 'spirit:' + id, 'Met the ' + SPIRIT[id].name, ev);
  ev.push({ type: 'spirit', id });
  log(S, `The ${SPIRIT[id].name}, ${SPIRIT[id].epithet}, is waiting on the path.`);
}

// Pact demands due at this waystone. A pact taken mid-region is waived until the next one.
export function demandsDue(S) {
  const out = [];
  const waived = (id) => S.grace && S.grace[id] === S.region;
  if (has(S, 'fox') && !waived('fox')) { const miss = Math.max(0, 2 - S.regionCounters.dimSteps); if (miss) out.push({ id: 'fox', penalty: 3 * miss }); }
  if (has(S, 'stag') && !waived('stag') && S.regionCounters.shadeNodes < 1) out.push({ id: 'stag', penalty: C.stagPenalty });
  return out;
}
function arriveWaystone(S, node, ev) {
  // demands first
  const demands = demandsDue(S);
  for (const d of demands) {
    lose1(S, d.penalty, ev, d.id); ev.push({ type: 'demand', id: d.id, penalty: d.penalty });
    log(S, d.id === 'fox' ? `The fox is displeased: you walked too much in the light. -${d.penalty} oil.` : `The stag is displeased: you went around the rot. -${d.penalty} oil.`);
  }
  if (node.type === 'threshold') {
    ev.push({ type: 'threshold' });
    log(S, 'The birches bend into an arch. Beyond it, the sky is paling. Something stands in it.');
    S.phase = 'threshold'; S.encounter = { kind: 'threshold', demands, gaveBack: false };
    return;
  }
  const gp = S.ghostPlan;
  if (gp && !gp.shown && gp.waystone === node.region) {
    gp.shown = true;
    S.phase = 'ghost'; S.encounter = { kind: 'ghost', record: gp.record, ghostId: gp.ghostId, demands };
    discover(S, 'ghost:' + gp.record.id, 'Met the ghost of ' + gp.record.name, ev);
    ev.push({ type: 'ghost', record: gp.record.id });
    log(S, `A pale figure with an unlit lantern waits at the stone: ${gp.record.name}.`);
    return;
  }
  openWaystone(S, ev, demands);
}

function openWaystone(S, ev, demands = []) {
  S.phase = 'waystone';
  S.encounter = { kind: 'waystone', offers: drawSpirits(S, owns(S, 'bell') ? 3 : 2), demands: demands || [] };
  ev.push({ type: 'waystone', region: S.region });
}

function settleWaystone(S, a, ev) {
  if (a.choice === 'rest') { setOil(S, restResult(S), ev, 'rest'); log(S, 'You rest at the waystone. The lamp in its niche lights your sleep.'); }
  else if (a.choice === 'trim') { S.capBase += C.trimCap; recap(S); gain(S, C.trimOil, ev, 'trim'); ev.push({ type: 'cap', n: C.trimCap }); log(S, 'You trim the wick and let out the reservoir. The lantern holds more.'); }
  else if (a.spirit) addPact(S, a.spirit, a.release || null, ev);
  else log(S, 'You sit with the spirits a while, and choose none of them.');
  enterRegion(S, S.region + 1, ev);
}

function doTale(S, i, ev) {
  const t = TALE[S.encounter.taleId];
  const c = t.choices[i];
  const otter = has(S, 'otter');
  let ok = true, pending = null;
  const apply = (list) => {
    for (const e of list) {
      if (S.phase === 'lost') return;
      if (e.k === 'oil') {
        if (e.n > 0) gain(S, e.n + (otter ? 1 : 0), ev, 'tale');
        else {
          const n = -e.n - (otter && !inRisk ? 1 : 0);
          if (hurt(S, n, ev, 'tale', { cause: 'tale', brightness: S.brightness }) === 'dead') return;
        }
      } else if (e.k === 'cap') { S.capBase += e.n; recap(S); ev.push({ type: 'cap', n: e.n }); }
      else if (e.k === 'find') discover(S, 'tale:' + t.id + ':' + e.label, e.label, ev);
      else if (e.k === 'reveal') ev.push({ type: 'reveal', nodes: revealRegion(S, S.region) });
      else if (e.k === 'weaken') { S.weaken++; ev.push({ type: 'weaken' }); }
      else if (e.k === 'mercy') { S.mercy += e.n; ev.push({ type: 'mercyGain', n: e.n }); }
      else if (e.k === 'offer') pending = 'offer';
      else if (e.k === 'standoff') pending = 'standoff';
      else if (e.k === 'risk') {
        const p = taleRiskChance(S, e.p);
        ok = roll(S, 'tale') * 100 < p;
        ev.push({ type: 'risk', ok, chance: p });
        inRisk = true;
        apply(ok ? e.win : e.lose);
        inRisk = false;
      }
    }
  };
  let inRisk = false;
  apply(c.effects);
  let line = ok ? c.ok : c.fail;
  if (ok && c.okLegacy && S.legacyLostName) line = c.okLegacy.replace('{lost}', S.legacyLostName);
  log(S, t.title + ': ' + line);
  if (S.phase === 'lost') { S.lastLine = line; return; }
  S.phase = 'taleResult';
  S.encounter = { kind: 'taleResult', taleId: t.id, choice: i, ok, line, pending };
}

// Leaving a run from the menu: it ends as a loss (no ghost is made of it; the UI records the night).
export function abandonRun(state) {
  const S = clone(state);
  const ev = [];
  if (S.phase === 'won' || S.phase === 'lost') return { state: S, events: ev };
  S.death = { fate: 'abandoned', shadeId: null, region: S.region, row: S.row, brightness: S.brightness, cause: 'abandoned' };
  S.oil = Math.max(0, S.oil);
  finish(S, false, ev);
  log(S, S.name + ' turned back before morning.');
  return { state: S, events: ev };
}

// Is a saved object a state this engine can continue? (Old or damaged saves are not.)
export function isPlayableState(S) {
  try {
    if (!S || typeof S !== 'object' || S.v !== STATE_V || S.version !== VERSION) return false;
    if (!S.map || !S.map.nodes || !Array.isArray(S.map.regions) || S.map.regions.length !== C.regions) return false;
    if (!Array.isArray(S.pacts) || !Array.isArray(S.boons) || !Array.isArray(S.discoveries) || !Array.isArray(S.log)) return false;
    if (!S.rng || !S.rng.tale || !S.rng.standoff || !S.rng.offer || !S.rng.legacy) return false;
    if (typeof S.oil !== 'number' || typeof S.cap !== 'number' || !S.charges || !S.regionCounters || !S.met) return false;
    // values a real run can hold (a hand-edited or damaged save is set aside, not resumed)
    if (!Number.isInteger(S.oil) || S.oil <= 0 || S.oil > S.cap || !Number.isInteger(S.cap) || S.cap < C.minCap || S.cap > 200) return false;
    if (![0, 1, 2].includes(S.brightness) || !Number.isInteger(S.mercy) || S.mercy < 0 || S.mercy > 9) return false;
    if (!Number.isInteger(S.region) || S.region < 0 || S.region >= C.regions || !Number.isInteger(S.steps) || S.steps < 0) return false;
    if (S.pacts.length > C.maxPacts || !S.pacts.every((p) => SPIRIT[p]) || new Set(S.pacts).size !== S.pacts.length) return false;
    if (!S.boons.every((b) => BOON[b])) return false;
    if (S.ghostPact && !GHOST[S.ghostPact.id]) return false;
    if (S.tier !== undefined && !(Number.isInteger(S.tier) && S.tier >= 0 && S.tier < C.tiers.length)) return false;
    const TYPES = ['tale', 'shade', 'well', 'shrine', 'spirit', 'waystone', 'threshold'];
    for (const n of Object.values(S.map.nodes)) {
      if (!n || !TYPES.includes(n.type) || !Array.isArray(n.out)) return false;
      if (n.type === 'tale' && !TALE[n.taleId]) return false;
      if (n.type === 'shade' && !SHADES[n.shadeId]) return false;
      if (n.type === 'spirit' && !SPIRIT[n.spiritId]) return false;
    }
    if (S.phase === 'standoff' && (!S.standoff || !SHADES[S.standoff.shadeId] || !Number.isFinite(S.standoff.dread))) return false;
    if (S.phase === 'tale' && (!S.encounter || !TALE[S.encounter.taleId])) return false;
    if (S.phase === 'won' || S.phase === 'lost') return false;
    if (S.pos !== null && !S.map.nodes[S.pos]) return false;
    if (S.phase === 'standoff' && !S.standoff) return false;
    if (S.phase !== 'map' && !S.encounter) return false;
    return legalActions(S).length > 0;
  } catch (e) { return false; }
}

export function snapshot(S) {
  return {
    phase: S.phase, seed: S.seed, name: S.name, oil: S.oil, cap: S.cap, mercy: S.mercy, steps: S.steps,
    region: S.region, row: S.row, pos: S.pos, brightness: BRIGHT_NAMES[S.brightness], pacts: S.pacts.slice(),
    ghost: S.ghostPact ? S.ghostPact.id : null, boons: S.boons.slice(), discoveries: S.discoveries.length,
    dread: S.standoff ? S.standoff.dread : null, score: S.result ? S.result.total : scoreOf(S).total,
    won: S.phase === 'won', lost: S.phase === 'lost', fate: S.death ? S.death.fate : null,
  };
}

export { scoreOf, standoffOptions };
