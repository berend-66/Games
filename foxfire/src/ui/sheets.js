// DOM builders for every encounter sheet and full-screen panel (DESIGN 7.3).
import { h, icon } from './dom.js';
import { C, REGIONS, BRIGHT_NAMES } from '../rules/constants.js';
import { SPIRIT, FIRST_NIGHT_PICKS } from '../rules/spirits.js';
import { GHOST } from '../rules/ghosts.js';
import { SHADES, TRAITS, INTENT_NAMES, shadeStats } from '../rules/shades.js';
import { BOON } from '../rules/boons.js';
import { TALE } from '../rules/tales.js';
import { legalActions, taleView } from '../rules/engine.js';
import {
  currentIntent, nextIntent, intentSight, drainOf, restResult, wellResult, boonCost, has, taleRiskChance, restFloor, wellFloor, lastLamp, longDarkStats, longDarkParts,
} from '../rules/derive.js';
import { thresholdForecast } from '../rules/forecast.js';
import { medalOf, MEDAL_NAMES } from '../rules/score.js';
import { spiritPortrait } from './actors.js';
import { forecastLine } from './hud.js';

// Short words for how a run ended (Best Runs, the lost list).
export const FATE_WORDS = {
  threshold: 'taken at the Threshold', slip: 'caught slipping past', tale: 'one chance too many', dimStandoff: 'taken by a shade, light turned low',
  brightStandoff: 'burned bright to the last', other: 'worn down by a shade', abandoned: 'turned back', dawn: 'reached dawn', 'dawn, banished': 'reached dawn, banished the dark',
};
export const fateWords = (f) => FATE_WORDS[f] || f;

const sign = (n) => (n > 0 ? '+' + n : String(n));

export function fxChips(S, effects, { otter = false } = {}) {
  const box = h('span', { class: 'fx' });
  const add = (ic, text, cls = '') => box.appendChild(h('span', { class: 'fxc ' + cls }, icon(ic), text));
  for (const e of effects) {
    if (e.k === 'oil') { const n = e.n > 0 ? e.n + (otter ? 1 : 0) : e.n + (otter ? 1 : 0); add('oil', sign(n), n >= 0 ? 'good' : 'bad'); }
    else if (e.k === 'cap') add('cap', sign(e.n) + ' cap', e.n > 0 ? 'good' : 'bad');
    else if (e.k === 'find') add('find', 'find', 'good');
    else if (e.k === 'reveal') add('reveal', 'reveal');
    else if (e.k === 'weaken') add('weaken', 'weaken');
    else if (e.k === 'mercy') add('mercy', '+1 mercy', 'good');
    else if (e.k === 'offer') add('find', 'a spirit');
    else if (e.k === 'standoff') add('weaken', 'standoff', 'bad');
    else if (e.k === 'risk') {
      const p = taleRiskChance(S, e.p);
      const w = e.win.find((x) => x.k === 'oil').n + (otter ? 1 : 0), l = e.lose.find((x) => x.k === 'oil').n;
      add('risk', `${p}%: ${sign(w)}${e.win.some((x) => x.k === 'find') ? ' + find' : ''} / else ${l}`, 'risk');
    }
  }
  return box;
}

function gateTag(g) {
  if (!g) return null;
  if (g === 'dim') return h('span', { class: 'gate dim' }, 'Dim');
  if (g === 'bright') return h('span', { class: 'gate bright' }, 'Bright');
  if (g === 'low') return h('span', { class: 'gate low' }, 'Guttering');
  if (g === 'ghost') return h('span', { class: 'gate ghost' }, 'Ghost pact');
  const sp = SPIRIT[g.slice(7)];
  return h('span', { class: 'gate spirit', style: `--hue:${sp.hue}` }, sp.name);
}

function choiceBtn(label, right, onclick, opts = {}) {
  return h('button', { class: 'choice' + (opts.cls ? ' ' + opts.cls : ''), disabled: opts.disabled ? true : null, onclick, 'aria-label': opts.aria || null },
    h('span', { class: 'cl' }, opts.tag || null, label, opts.reason ? h('small', { class: 'why' }, opts.reason) : null),
    right ? h('span', { class: 'cr' }, right) : null);
}

export function spiritCard(id, opts = {}) {
  const sp = SPIRIT[id];
  if (opts.compact) {
    return h('div', { class: 'scard compact' + (opts.plain ? ' plainc' : ''), style: `--hue:${sp.hue}` },
      h('div', { class: 'sport' }, spiritPortrait(id, 40)),
      h('div', { class: 'sbody' },
        h('div', { class: 'sname' }, sp.name, h('span', { class: 'sep' }, sp.epithet), opts.tag ? h('span', { class: 'stag' }, opts.tag) : null),
        opts.plain ? h('div', { class: 'splain' }, sp.plain) : null,
        ...(opts.fold
          ? [h('details', { class: 'srules' }, h('summary', {}, 'Exact rules'), h('div', { class: 'sboon' }, h('b', {}, '+ '), sp.boon), h('div', { class: 'sdemand' }, h('b', {}, '- '), sp.demand))]
          : [h('div', { class: 'sboon' }, h('b', {}, '+ '), sp.boon), h('div', { class: 'sdemand' }, h('b', {}, '- '), sp.demand)])),
      opts.button || null);
  }
  return h('div', { class: 'scard', style: `--hue:${sp.hue}` },
    h('div', { class: 'sport' }, spiritPortrait(id, 56)),
    h('div', { class: 'sbody' },
      h('div', { class: 'sname' }, sp.name, h('span', { class: 'sep' }, sp.epithet), sp.light && sp.light !== 'any' ? h('span', { class: 'slight' }, 'favours ' + sp.light) : null),
      h('div', { class: 'svoice' }, '"' + sp.voice + '"'),
      h('div', { class: 'sboon' }, h('b', {}, 'Boon '), sp.boon),
      h('div', { class: 'sdemand' }, h('b', {}, 'Demand '), sp.demand),
      opts.button || null));
}

const TITLE = (t, sub) => h('header', { class: 'sh-head' }, h('h2', {}, t), sub ? h('p', { class: 'sub' }, sub) : null);

// ---------- per phase ----------
export function buildSheet(S, ui) {
  const E = S.encounter;
  switch (S.phase) {
    case 'gate': return gateSheet(S, ui);
    case 'tale': return taleSheet(S, ui);
    case 'taleResult': return taleResultSheet(S, ui);
    case 'standoff': return standoffSheet(S, ui);
    case 'well': return wellSheet(S, ui);
    case 'shrine': return shrineSheet(S, ui);
    case 'spirit': return spiritSheet(S, ui, E.spiritId);
    case 'waystone': return waystoneSheet(S, ui);
    case 'ghost': return ghostSheet(S, ui);
    case 'threshold': return thresholdSheet(S, ui);
    default: return null;
  }
}

function gateSheet(S, ui) {
  const E = S.encounter;
  const alone = legalActions(S).some((a) => a.type === 'pact' && !a.spirit);
  const intro = S.firstRun
    ? `Oil is your life, your light and your coin tonight. Choose a spirit to walk with: each makes one thing easier and one harder.`
    : `${S.name} lights the lantern. Spirits glow on the path; each pact bends a rule and asks something back.`;
  return h('div', { class: 'sheet-in' },
    TITLE('The Dusk Gate', intro),
    h('div', { class: 'cards' }, E.offers.map((id) => spiritCard(id, {
      compact: true, plain: !!S.firstRun, fold: !!S.firstRun, tag: S.firstRun && FIRST_NIGHT_PICKS.includes(id) ? 'good for a first night' : null,
      button: h('button', { class: 'choice bind', 'aria-label': 'Bind the ' + SPIRIT[id].name, onclick: () => ui.act({ type: 'pact', spirit: id }) }, h('span', { class: 'cl' }, 'Bind')),
    }))),
    alone ? choiceBtn('Walk alone: the hard road', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), '+' + C.walkAloneOil)), () => ui.act({ type: 'pact', spirit: null }),
      { cls: 'quiet', reason: `No pact all night is harder; reach dawn that way for +${C.aloneBonus} score.` }) : null);
}

function taleSheet(S, ui) {
  const v = taleView(S);
  return h('div', { class: 'sheet-in' },
    TITLE(v.title), h('p', { class: 'scene' }, v.text),
    h('div', { class: 'choices' }, v.choices.map((c) => choiceBtn(c.label, fxChips(S, c.effects, { otter: c.otter }), () => ui.act({ type: 'tale', choice: c.i }),
      { disabled: !c.enabled, reason: c.enabled ? null : c.reason, tag: gateTag(c.gate) }))));
}

function summarize(events) {
  let oil = 0; const bits = [];
  for (const e of events || []) {
    if (e.type === 'oil') oil += e.delta;
    if (e.type === 'find') bits.push(h('span', { class: 'fxc good' }, icon('find'), e.label));
    if (e.type === 'cap') bits.push(h('span', { class: 'fxc ' + (e.n > 0 ? 'good' : 'bad') }, icon('cap'), sign(e.n) + ' cap'));
    if (e.type === 'reveal' && e.nodes && e.nodes.length) bits.push(h('span', { class: 'fxc' }, icon('reveal'), 'paths revealed'));
    if (e.type === 'weaken') bits.push(h('span', { class: 'fxc' }, icon('weaken'), 'next shade -3 Dread'));
    if (e.type === 'mercyGain') bits.push(h('span', { class: 'fxc good' }, icon('mercy'), '+1 mercy'));
    if (e.type === 'mercy') bits.push(h('span', { class: 'fxc good' }, icon('mercy'), 'the fireflies saved you'));
  }
  if (oil) bits.unshift(h('span', { class: 'fxc ' + (oil > 0 ? 'good' : 'bad') }, icon('oil'), sign(oil) + ' oil'));
  return h('span', { class: 'fx' }, bits);
}

function taleResultSheet(S, ui) {
  const E = S.encounter; const t = TALE[E.taleId];
  const next = E.pending === 'standoff' ? 'Face it' : E.pending === 'offer' ? 'See what it wants' : 'Continue';
  return h('div', { class: 'sheet-in' },
    TITLE(t.title), h('p', { class: 'scene result' }, E.line), summarize(ui.lastEvents),
    h('div', { class: 'choices' }, choiceBtn(next, null, () => ui.act({ type: 'continue' }), { cls: 'primary' })));
}

const INTENT_VERB = { R: 'Reaches', L: 'Looms', W: 'Wavers' };
// What happened last turn, in one line, from the events of the last action.
export function turnLine(events) {
  if (!events || !events.length) return '';
  const bits = [];
  for (const e of events) {
    if (e.type === 'flare') bits.push(`You flared for ${e.dmg}${e.cost ? ` (-${e.cost} oil)` : ''}.`);
    else if (e.type === 'shield') bits.push(`You shielded${e.cost ? ` (-${e.cost} oil)` : ''}.`);
    else if (e.type === 'unravel') bits.push(`Threads pulled tight: Dread -${e.n}.`);
    else if (e.type === 'slip' && !e.ok) bits.push(`Slip failed (${e.chance}%).`);
    else if (e.type === 'hold') bits.push('You held still.');
    else if (e.type === 'screech') bits.push('The owl screamed: it Wavers.');
    else if (e.type === 'drain') bits.push(e.blocked ? `It ${INTENT_VERB[e.intent].toLowerCase()} into your shield.` : e.n ? `It ${INTENT_VERB[e.intent].toLowerCase()}: -${e.n} oil.` : 'It wavered: no drain.');
    else if (e.type === 'salt') bits.push('The Salt Ring turned a drain aside.');
    else if (e.type === 'mercy') bits.push('The fireflies held your flame at ' + C.mercyOil + '.');
    else if (e.type === 'dawnNear') bits.push('Dawn comes a turn sooner.');
    else if (e.type === 'ambush') bits.push(`Ambush: -${e.n} oil before you could raise the light.`);
    else if (e.type === 'weakened') bits.push(`It starts ${e.n} Dread weaker.`);
  }
  return bits.join(' ');
}
function standoffSheet(S, ui) {
  const st = S.standoff; const sh = SHADES[st.shadeId];
  const sightN = intentSight(S);
  const intent = currentIntent(st);
  const known = ui.notes.shades.includes(st.shadeId) || sightN > 0;
  const pips = h('div', { class: 'pips', 'aria-label': `Dread ${st.dread} of ${st.maxDread}` });
  const cap = Math.max(st.maxDread, st.dread);
  if (cap <= 24) for (let i = 0; i < cap; i++) pips.appendChild(h('i', { class: i < st.dread ? 'on' : '' }));
  else pips.appendChild(h('div', { class: 'dbar' }, h('div', { style: `width:${(100 * st.dread / cap).toFixed(0)}%` })));
  const intentBox = h('div', { class: 'intent' });
  if (sightN === 0) intentBox.append(icon('?'), h('span', {}, h('b', {}, 'Intent hidden'), h('small', {}, ' too dark to read it')));
  else {
    const n = drainOf(st, intent);
    const tip = intent === 'W' ? (st.boss ? 'Flare now: dawn comes sooner' : 'Flares hit harder, Slip easier') : intent === 'L' ? 'a heavy drain: Shield it?' : '';
    // on a slim phone the hint moves into the tooltip so the intent stays on one line
    intentBox.append(icon(intent), h('span', { title: tip || null }, h('b', {}, INTENT_VERB[intent] + (n ? ': ' + n : '')), tip && !ui.slim ? h('small', {}, ' ' + tip) : null));
    if (ui.slim) intentBox.classList.add('slim');
    if (sightN >= 2 && !st.forcedIntent) { const nx = nextIntent(st); intentBox.append(h('span', { class: 'then' }, 'then', icon(nx), INTENT_VERB[nx])); }
  }
  const strip = known ? h('div', { class: 'cycle', 'aria-label': 'Cycle from Field Notes' }, h('small', {}, 'Cycle'),
    ...st.cycle.split('').map((c, k) => h('span', { class: 'cy ' + c + (sightN > 0 && !st.forcedIntent && k === st.i % st.cycle.length ? ' now' : '') }, INTENT_NAMES[c]))) : null;
  const legal = legalActions(S);
  const LABEL = { flare: 'Flare', shield: 'Shield', slip: 'Slip', hold: 'Hold', feint: 'Feint', screech: 'Screech', unravel: 'Unravel', lastBlaze: 'Last Blaze' };
  const KEY = { flare: 'F', shield: 'S', slip: 'L' };
  const btns = legal.map((a) => {
    const cost = a.preview.cost ? h('span', { class: 'fxc bad' }, icon('oil'), '-' + a.preview.cost) : a.act === 'flare' || a.act === 'shield' ? h('span', { class: 'fxc good' }, 'free') : null;
    return h('button', { class: 'act act-' + a.act + (a.preview.lethal ? ' lethal' : ''), onclick: () => ui.act({ type: 'standoff', act: a.act }), 'aria-keyshortcuts': KEY[a.act] || null, 'data-key': KEY[a.act] || null },
      h('span', { class: 'an' }, LABEL[a.act], KEY[a.act] ? h('kbd', {}, KEY[a.act]) : null, cost),
      h('span', { class: 'ap' }, a.preview.text));
  });
  const traits = [];
  if (sh.trait) traits.push(TRAITS[sh.trait]);
  if (st.great) traits.push('Great: stronger, and worth more.');
  const last = ui.lastTurn || '';
  const turns = st.boss ? C.longDark.turns : C.maxTurns;
  return h('div', { class: 'sheet-in standoff' },
    h('header', { class: 'sh-head row' }, h('h2', {}, (st.great ? 'Great ' : '') + sh.name), h('span', { class: 'dl' }, 'Dread ', h('b', {}, st.dread)), h('span', { class: 'turn' }, st.boss ? `Dawn in ${Math.max(1, turns - st.turn)}` : `Turn ${st.turn + 1}/${turns}`)),
    last ? h('p', { class: 'turnline', 'aria-live': 'polite' }, last) : null,
    h('div', { class: 'dread' }, pips),
    intentBox,
    h('div', { class: 'acts' }, btns),
    strip,
    h('details', { class: 'about' }, h('summary', {}, 'About this shade'), h('p', { class: 'sub' }, sh.line + (traits.length ? ' ' + traits.join(' ') : '') + (st.ambushed ? ' It caught you walking blind.' : ''))),
    st.boss ? h('p', { class: 'hint' }, (has(S, 'hare') ? 'Banish it, slip past it with the Hare, or outlast it' : 'It cannot be slipped. Banish it or outlast it') + `: dawn comes after turn ${turns}. ${S.mercy > 0 ? 'Your Mercy still holds here.' : 'No Mercy left.'}`) : null);
}

function thresholdSheet(S, ui) {
  const E = S.encounter;
  const fc = thresholdForecast(S);
  const parts = longDarkParts(S);
  const L = ['Dim', 'Steady', 'Bright'];
  const rows = [0, 1, 2].map((b) => {
    const need = fc.need[b], ban = fc.banish[b];
    const ok = need !== null && S.oil >= need;
    const canBan = ban !== null && S.oil >= ban;
    const note = need === null ? 'beyond this lantern' : canBan ? `you can banish it (${ban})` : ok ? `you can outlast it (${need})` : `needs ${need} to outlast`;
    return choiceBtn(`Face it at ${L[b]}`, h('span', { class: 'fx' }, h('span', { class: 'fxc ' + (ok ? 'good' : 'bad') }, note)), () => ui.act({ type: 'threshold', choice: 'face', brightness: b }),
      { cls: b === fc.bestB && ok ? 'primary' : '', reason: b === 0 ? 'its intent hidden; Flares weakest' : b === 1 ? 'its intent shown' : 'its next intent too; Flares strongest' });
  });
  const gb = legalActions(S).find((a) => a.choice === 'giveback');
  return h('div', { class: 'sheet-in' },
    TITLE('The Threshold', 'The birches bend into an arch. Beyond it the sky is paling, and the Long Dark leans down to look at you.'),
    E.demands && E.demands.length ? h('p', { class: 'warn' }, E.demands.map((d) => `${SPIRIT[d.id].name}'s demand: -${d.penalty} oil. `).join('')) : null,
    h('p', { class: 'sub' }, `Dread ${parts.dread} (${parts.base}, -${parts.pactCut} for ${parts.pacts} pact${parts.pacts === 1 ? '' : 's'}${parts.discCut ? `, -${parts.discCut} for discoveries` : ''}${parts.ghostCut ? `, -${parts.ghostCut} Almost-Dawn` : ''}). Grasp ${fc.grasp}. Dawn after ${fc.turns} turns; each Flare into its Waver brings it sooner. ${S.mercy > 0 ? 'Your Mercy works here.' : ''}`),
    h('p', { class: 'sub' }, `You hold ${S.oil}. Choose the light you face it with (it costs nothing here):`),
    h('div', { class: 'choices' }, rows,
      gb ? choiceBtn('Give the forest back its light', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), '+' + C.givebackOil * S.pacts.length), h('span', { class: 'fxc bad' }, `-${S.pacts.length} pact${S.pacts.length > 1 ? 's' : ''}`)), () => ui.act({ type: 'threshold', choice: 'giveback' }),
        { cls: 'quiet', reason: `Release every pact for ${C.givebackOil} oil each. The Long Dark grows ${C.longDark.perPact} per pact, and pacts no longer score.` }) : null));
}

function wellSheet(S, ui) {
  const fill = wellResult(S);
  return h('div', { class: 'sheet-in' },
    TITLE('A Well', 'Black water, perfectly still, with the moon lying in it.'),
    h('div', { class: 'choices' },
      choiceBtn('Fill the lantern', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), `${S.oil} -> ${fill}`)), () => ui.act({ type: 'well', choice: 'fill' }), { cls: 'primary' }),
      choiceBtn('Scry in the water', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), '+' + C.scry), h('span', { class: 'fxc' }, icon('reveal'), 'whole region')), () => ui.act({ type: 'well', choice: 'scry' }))),
    h('p', { class: 'hint' }, `A well fills by ${C.well} and never leaves you below ${wellFloor(S)}.`));
}

function shrineSheet(S, ui) {
  const E = S.encounter;
  const items = E.boons.map((id) => {
    const b = BOON[id]; const k = boonCost(S, id);
    const ok = S.oil > k;
    return choiceBtn(b.name, h('span', { class: 'fx' }, h('span', { class: 'fxc bad' }, icon('oil'), '-' + k)), () => ui.act({ type: 'shrine', boon: id }),
      { disabled: !ok, reason: ok ? b.text : b.text + ' (not enough oil)' });
  });
  return h('div', { class: 'sheet-in' },
    TITLE('A Wayside Shrine', 'A small roofed lamp on a post. Things have been left here for travellers who leave something back.'),
    h('div', { class: 'choices' }, items, choiceBtn('Bow and walk on', null, () => ui.act({ type: 'shrine', boon: null }), { cls: 'quiet' })));
}

function spiritSheet(S, ui, id) {
  const full = S.pacts.length >= C.maxPacts;
  const regional = id === 'fox' || id === 'stag';
  return h('div', { class: 'sheet-in' },
    TITLE('The ' + SPIRIT[id].name + ' waits', 'It offers a pact. Pacts bend the rules; they always want something back.'),
    spiritCard(id),
    regional ? h('p', { class: 'hint' }, `Taken here, its demand starts with the next region: nothing is owed at the coming waystone.`) : null,
    h('div', { class: 'choices' },
      choiceBtn(full ? 'Accept (release a pact)' : 'Accept the pact', null, () => (full ? ui.swap(id, (rel) => ui.act({ type: 'spirit', accept: true, release: rel })) : ui.act({ type: 'spirit', accept: true })), { cls: 'primary' }),
      choiceBtn('Decline politely', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), '+' + C.declineOil)), () => ui.act({ type: 'spirit', accept: false }), { cls: 'quiet' })));
}

function waystoneSheet(S, ui) {
  const E = S.encounter;
  const rest = restResult(S);
  const full = S.pacts.length >= C.maxPacts;
  const demands = E.demands || [];
  const fc = thresholdForecast(S);
  const commune = E.offers.map((id) => spiritCard(id, {
    compact: true,
    button: h('button', { class: 'choice bind', 'aria-label': 'Commune: bind the ' + SPIRIT[id].name, onclick: () => (full ? ui.swap(id, (rel) => ui.act({ type: 'waystone', choice: 'commune', spirit: id, release: rel })) : ui.act({ type: 'waystone', choice: 'commune', spirit: id })) },
      h('span', { class: 'cl' }, 'Bind')),
  }));
  const trimFc = thresholdForecast({ ...S, cap: S.cap + C.trimCap });
  const lamp = lastLamp(S);
  return h('div', { class: 'sheet-in' },
    TITLE(lamp ? 'The Last Lamp' : 'The Waystone', `The end of ${REGIONS[S.region].name}. A lamp niche, a carved spiral, and room to sit. Choose one.`),
    demands.length ? h('p', { class: 'warn' }, demands.map((d) => `${SPIRIT[d.id].name}'s demand: -${d.penalty} oil. `).join('')) : null,
    h('p', { class: 'forecast' }, icon('reveal'), ' ', forecastLine(S, fc)),
    h('div', { class: 'choices' },
      choiceBtn('Rest', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('oil'), `${S.oil} -> ${rest}`)), () => ui.act({ type: 'waystone', choice: 'rest' }), { cls: 'primary', reason: lamp ? `The last lamp: never below ${restFloor(S)}.` : `+${rest - S.oil}; never below ${restFloor(S)}.` }),
      choiceBtn('Trim the wick', h('span', { class: 'fx' }, h('span', { class: 'fxc good' }, icon('cap'), '+' + C.trimCap + ' cap'), C.trimOil ? h('span', { class: 'fxc good' }, icon('oil'), '+' + C.trimOil) : null), () => ui.act({ type: 'waystone', choice: 'trim' }),
        { reason: `A bigger lantern for later${C.trimOil ? '' : ', no oil now'} (${S.cap} -> ${S.cap + C.trimCap}).` })),
    E.offers.length ? h('h3', { class: 'minor' }, 'Or commune with a spirit') : null,
    h('div', { class: 'cards' }, commune));
}

function ghostSheet(S, ui) {
  const E = S.encounter; const rec = E.record; const g = GHOST[E.ghostId];
  const fateLine = g.fateLine;
  const shade = rec.shadeId && SHADES[rec.shadeId] ? SHADES[rec.shadeId].name : null;
  return h('div', { class: 'sheet-in' },
    TITLE('A Wanderer Waits', `${rec.name} fell here${rec.date ? ' on ' + rec.date : ''}: ${fateLine}${shade && E.ghostId === 'grudge' ? ' (' + shade + ')' : ''}. Their lantern is cold.`),
    h('div', { class: 'scard ghostcard' }, h('div', { class: 'sbody' },
      h('div', { class: 'sname' }, g.name, h('span', { class: 'sep' }, 'ghost pact')),
      h('div', { class: 'sboon' }, h('b', {}, 'Boon '), g.boon + (E.ghostId === 'grudge' && shade ? ` (${shade})` : '')),
      h('div', { class: 'sdemand' }, h('b', {}, 'Drawback '), g.demand))),
    h('div', { class: 'choices' },
      choiceBtn('Take up their pact', h('span', { class: 'fx' }, h('span', { class: 'fxc' }, 'ghost slot')), () => ui.act({ type: 'ghost', choice: 'accept' }), { cls: 'primary' }),
      choiceBtn('Light their lantern', h('span', { class: 'fx' }, h('span', { class: 'fxc bad' }, icon('oil'), '-' + C.ghostRest), h('span', { class: 'fxc good' }, icon('find'), 'find')), () => ui.act({ type: 'ghost', choice: 'rest' }), { disabled: S.oil <= C.ghostRest, reason: 'They go on, and do not return.' }),
      choiceBtn('Nod, and walk on', null, () => ui.act({ type: 'ghost', choice: 'leave' }), { cls: 'quiet' })));
}

// ---------- overlays ----------
export function swapDialog(S, newId, onPick, onCancel) {
  return h('div', { class: 'panel swap', role: 'dialog', 'aria-label': 'Release a pact' },
    h('h2', {}, 'Release a pact'),
    h('p', { class: 'sub' }, `You can hold ${C.maxPacts}. To bind the ${SPIRIT[newId].name}, let one go. Its capacity changes are undone.`),
    h('div', { class: 'cards' }, S.pacts.map((id) => spiritCard(id, { button: h('button', { class: 'choice small', onclick: () => onPick(id) }, h('span', { class: 'cl' }, 'Release the ' + SPIRIT[id].name)) }))),
    h('button', { class: 'choice quiet', onclick: onCancel }, h('span', { class: 'cl' }, 'Keep my pacts')));
}

export function endPanel(S, ui) {
  const won = S.phase === 'won';
  const lines = S.result.lines.map((l) => h('tr', {}, h('td', {}, l.label), h('td', { class: 'n' }, l.n), h('td', { class: 'p' }, '+' + l.pts)));
  const fate = S.death ? GHOST_LINE(S) : null;
  return h('div', { class: 'panel end ' + (won ? 'won' : 'lost'), role: 'dialog', 'aria-label': won ? 'Dawn' : 'The dark' },
    h('h1', {}, won ? 'Dawn' : S.death && S.death.fate === 'abandoned' ? 'Turned Back' : 'The Dark'),
    h('p', { class: 'lede' }, won ? `${S.name} reaches the morning and lets the lantern go out.` : S.death && S.death.fate === 'abandoned' ? `${S.name} leaves the forest before morning.` : `${S.name} did not see morning. The forest keeps them.`),
    fate ? h('p', { class: 'sub' }, fate) : null,
    S.lastLine && !won ? h('p', { class: 'sub' }, S.lastLine) : null,
    h('table', { class: 'score' }, h('tbody', {}, lines, h('tr', { class: 'total' }, h('td', {}, 'Score'), h('td', {}), h('td', { class: 'p' }, S.result.total)))),
    won ? medalRow(S.result.total) : null,
    h('p', { class: 'sub seedline' }, `Seed ${S.seed}${S.mode === 'daily' ? ' (Tonight\'s Path)' : ''}${S.tier ? ', ' + C.tiers[S.tier].name : ''}. ${S.discoveries.length} discoveries. Pacts: ${[...S.pacts.map((p) => SPIRIT[p].name), ...(S.ghostPact ? [GHOST[S.ghostPact.id].name + ' (ghost)'] : [])].join(', ') || 'none'}.${S.clock ? ` Walked for ${fmtTime(S.clock)}.` : ''}`),
    !won && S.death && S.death.fate !== 'abandoned' ? h('p', { class: 'sub' }, 'You may meet them again, on some other night.') : null,
    h('div', { class: 'row-btns' },
      h('button', { class: 'choice primary', onclick: () => ui.walkAgain() }, h('span', { class: 'cl' }, 'Walk again')),
      h('button', { class: 'choice', onclick: () => ui.samePath() }, h('span', { class: 'cl' }, 'Same path')),
      h('button', { class: 'choice quiet', onclick: () => ui.toTitle() }, h('span', { class: 'cl' }, 'Title'))));
}
export function fmtTime(ms) { const m = Math.floor(ms / 60000), sec = Math.round((ms % 60000) / 1000); return m ? `${m} min ${sec} s` : `${sec} s`; }
function medalRow(total) {
  const m = medalOf(total, true);
  const next = C.medals.find((t) => total < t);
  return h('p', { class: 'medals' }, MEDAL_NAMES.slice(1).map((n, i) => h('span', { class: 'medal m' + (i + 1) + (m > i ? ' got' : '') }, `${n} ${C.medals[i]}`)),
    h('small', {}, m === 3 ? ' every medal tonight' : next ? ` ${next - total} more for ${MEDAL_NAMES[m + 1]}` : ''));
}
function GHOST_LINE(S) {
  const d = S.death;
  const where = `${REGIONS[Math.min(d.region, 4)].name}`;
  const what = d.shadeId ? SHADES[d.shadeId].name : null;
  const f = { threshold: 'The Long Dark took them at the threshold, with the sky already paling.', slip: `They tried to slip past ${what || 'a shade'} in ${where}, and were caught.`,
    tale: `They took one chance too many in ${where}.`, dimStandoff: `${what || 'A shade'} found them in ${where}, their light turned low.`,
    brightStandoff: `They burned bright against ${what || 'a shade'} in ${where}, to the last.`, other: `${what || 'A shade'} wore them down in ${where}.`,
    abandoned: `They turned back in ${where} and went home the long way.` };
  return f[d.fate] || '';
}

export function journalBody(S, ui, tab = 'pacts') {
  const tabs = ['pacts', 'discoveries', 'notes', 'log'];
  const NAMES = { pacts: 'Pacts', discoveries: 'Discoveries', notes: 'Field Notes', log: 'Log' };
  const body = h('div', { class: 'jbody' });
  if (tab === 'pacts') {
    if (!S || (!S.pacts.length && !S.ghostPact && !S.boons.length)) body.appendChild(h('p', { class: 'sub' }, 'No pacts yet. Spirits offer them at the Dusk Gate, on the path, and at waystones.'));
    if (S) {
      for (const p of S.pacts) body.appendChild(spiritCard(p));
      if (S.ghostPact) { const g = GHOST[S.ghostPact.id]; body.appendChild(h('div', { class: 'scard ghostcard' }, h('div', { class: 'sbody' }, h('div', { class: 'sname' }, g.name, h('span', { class: 'sep' }, 'ghost of ' + S.ghostPact.fromName)), h('div', { class: 'sboon' }, g.boon), h('div', { class: 'sdemand' }, g.demand)))); }
      if (S.boons.length) body.appendChild(h('div', { class: 'boonlist' }, h('h3', { class: 'minor' }, 'Boons'), S.boons.map((b) => h('p', {}, h('b', {}, BOON[b].name + ': '), BOON[b].text))));
      if (S.weaken) body.appendChild(h('p', { class: 'sub' }, `The next shade you meet starts ${3 * S.weaken} Dread weaker.`));
    }
  } else if (tab === 'discoveries') {
    if (!S || !S.discoveries.length) body.appendChild(h('p', { class: 'sub' }, 'Nothing yet. Foxfire, finds in tales, first banishes and new spirits all count.'));
    else body.appendChild(h('ol', { class: 'disc' }, S.discoveries.map((d) => h('li', {}, d.label))));
  } else if (tab === 'notes') {
    const met = ui.notes.shades;
    if (!met.length) body.appendChild(h('p', { class: 'sub' }, 'Shades you meet are written down here, with their cycles. These notes last from night to night.'));
    for (const id of Object.keys(SHADES)) if (met.includes(id)) {
      const s = SHADES[id];
      const ld = longDarkStats(S || { pacts: [], ghostPact: null, discoveries: [] });
      const st = id === 'longdark' ? { dread: `${C.longDark.dread} - ${C.longDark.perPact}/pact${S ? ` (tonight ${ld.dread})` : ''}`, grasp: ld.grasp } : shadeStats(id, false, S ? S.tier : 0);
      body.appendChild(h('div', { class: 'note' }, h('b', {}, s.name), h('span', { class: 'sub' }, ` Dread ${st.dread}, Grasp ${st.grasp}. `),
        h('span', { class: 'cycle inline' }, s.cycle.split('').map((c) => h('span', { class: 'cy ' + c }, INTENT_NAMES[c]))), s.trait ? h('small', { class: 'sub' }, ' ' + TRAITS[s.trait]) : null));
    }
  } else if (tab === 'log') {
    if (S) body.appendChild(h('ul', { class: 'log' }, S.log.slice(-14).reverse().map((l) => h('li', {}, l.text))));
  }
  return h('div', { class: 'journal-in' },
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map((t) => h('button', { role: 'tab', 'aria-selected': t === tab ? 'true' : 'false', class: t === tab ? 'on' : '', onclick: () => ui.journalTab(t) }, NAMES[t]))),
    body);
}

export function nodeInfo(S, n) {
  // What the player knows about a node (no hidden information).
  const parts = [];
  if (n.type === 'waystone') return { title: 'The Waystone', text: 'Rest, trim the wick, or commune with a spirit. Pact demands are settled here.' };
  if (n.type === 'threshold') return { title: 'The Threshold', text: forecastLine(S) };
  let title = 'Unknown';
  let text = 'Your light has not reached it. Steady or Bright light reveals what lies ahead.';
  if (n.revealed) {
    if (n.type === 'shade') {
      if (n.detail) { const st = shadeStats(n.shadeId, n.great, S.tier); title = (n.great ? 'Great ' : '') + SHADES[n.shadeId].name; text = `Dread ${st.dread}, Grasp ${st.grasp}, reward ${st.reward}. ${SHADES[n.shadeId].line}`; }
      else { title = n.great ? 'A Great shade' : 'A shade'; text = 'Something waits. You will not be ambushed now that you know.'; }
    } else if (n.type === 'tale') { title = n.detail ? TALE[n.taleId].title : 'Something on the path'; text = n.detail ? TALE[n.taleId].text : 'A small happening. Bright light would show more.'; }
    else if (n.type === 'well') { title = 'A Well'; text = `Fill to at least ${wellFloor(S)} oil, or scry the whole region.`; }
    else if (n.type === 'shrine') { title = 'A Shrine'; text = n.detail && n.boons ? 'Offers: ' + n.boons.filter((b) => !S.boons.includes(b)).map((b) => BOON[b].name).join(', ') + '.' : 'Trade oil for a lasting boon.'; }
    else if (n.type === 'spirit') { title = n.detail && n.spiritId ? 'The ' + SPIRIT[n.spiritId].name : 'A spirit'; text = n.detail && n.spiritId ? SPIRIT[n.spiritId].boon : 'A spirit waits to offer a pact.'; }
  } else text = 'Your light has not reached it. Walking blind onto a shade means an ambush.';
  if (n.foxSeen && n.foxfire && !n.foxTaken) parts.push('Foxfire glows here: arrive at Dim to gather it.');
  if (parts.length) text += ' ' + parts.join(' ');
  return { title, text };
}

export { BRIGHT_NAMES };
