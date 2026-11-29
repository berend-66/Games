// HUD: oil gauge, region, night clock, pact chips, Threshold forecast, brightness selector (DESIGN 7.1).
// Every number shown here comes from derive.js / forecast.js, never from a literal.
import { h, clear, icon } from './dom.js';
import { REGIONS, C, BRIGHT_NAMES } from '../rules/constants.js';
import { SPIRIT } from '../rules/spirits.js';
import { GHOST } from '../rules/ghosts.js';
import { burn, canStepAt, guttering, wolfLow } from '../rules/derive.js';
import { thresholdForecast, bossForecast } from '../rules/forecast.js';

const TINY = ['Pines', 'Marsh', 'Ruins', 'Ridge', 'Paling'];
// The forecast is shown from the first waystone on (region 2+), and always in the last region.
export function forecastShown(S) { return S && S.region >= 1 && S.phase !== 'won' && S.phase !== 'lost'; }

export function renderHud(el, S, ui) {
  clear(el);
  if (!S) return;
  const pct = Math.max(0, Math.min(1, S.oil / S.cap));
  const low = guttering(S);
  // during the Long Dark fight the forecast is solved from the fight as it stands, not from arrival
  const inFight = !!(S.standoff && S.standoff.boss);
  const fc = forecastShown(S) ? (inFight ? bossForecast(S) : thresholdForecast(S)) : null;
  const behind = fc && S.region >= C.regions - 1 && (inFight ? fc.value === 0 : fc.short > 0);
  const flash = ui.oilFlash ? ' flash-' + ui.oilFlash : '';
  const gauge = h('div', { class: 'gauge' + (low ? ' low' : '') + (behind ? ' behind' : '') + flash, role: 'meter', 'aria-label': `Oil ${S.oil} of ${S.cap}`, 'aria-valuenow': S.oil, 'aria-valuemin': 0, 'aria-valuemax': S.cap },
    icon('oil'),
    h('div', { class: 'gmid' }, h('span', { class: 'region', title: REGIONS[Math.min(S.region, 4)].name }, ui.narrow ? TINY[Math.min(S.region, 4)] : REGIONS[Math.min(S.region, 4)].short), h('div', { class: 'bar' }, h('div', { class: 'fill', style: `width:${(pct * 100).toFixed(1)}%` }), fc && !inFight && fc.best !== null ? h('i', { class: 'need', style: `left:${Math.min(100, (100 * fc.best) / S.cap).toFixed(1)}%`, title: 'What the Threshold asks' }) : null)),
    h('b', { class: 'oilnum' }, `${ui.shownOil !== undefined && ui.shownOil !== null ? ui.shownOil : S.oil}`), h('span', { class: 'cap' }, `/${S.cap}`),
    h('span', { class: 'mercy', title: 'Firefly Mercy', 'aria-label': `${S.mercy} mercy` }, ...Array.from({ length: S.mercy }, () => h('i', { class: 'fly' }))));
  const clock = h('canvas', { class: 'clock', width: 112, height: 64, 'aria-label': `Night ${Math.round((S.steps / C.stepsPerRun) * 100)}% gone` });
  drawClock(clock, S.steps / C.stepsPerRun);
  const tools = h('div', { class: 'tools' },
    h('button', { class: 'tool', 'aria-label': 'Menu and how to play', title: 'Menu and how to play (H)', onclick: () => ui.openHelp() }, icon('help')),
    h('button', { class: 'tool', 'aria-label': ui.muted ? 'Unmute' : 'Mute', title: 'Sound (M)', onclick: () => ui.toggleMute() }, icon(ui.muted ? 'mute' : 'sound')));
  el.appendChild(h('div', { class: 'hudrow' }, gauge, clock, tools));
  // pact chips: unmet demands first; they wrap to a second line rather than scroll out of sight
  const chips = h('div', { class: 'chips' + (ui.compactChips ? ' compact' : '') });
  chips.appendChild(h('button', { class: 'chip jbtn', 'aria-label': 'Journal', title: 'Journal (J)', onclick: () => ui.openJournal() }, icon('book'), h('span', { class: 'cn' }, 'Journal')));
  const pc = S.pacts.map((p) => pactChip(S, p, ui));
  pc.sort((a, b) => (b.dataset.unmet === '1') - (a.dataset.unmet === '1'));
  for (const c of pc) chips.appendChild(c);
  if (S.ghostPact) {
    const g = GHOST[S.ghostPact.id];
    chips.appendChild(h('button', { class: 'chip ghost', 'aria-label': `${g.name} ghost pact`, onclick: () => ui.info(g.name + ' (ghost of ' + S.ghostPact.fromName + ')', g.boon + ' ' + g.demand) },
      h('i', { class: 'dot', style: 'background:#dfe6f5' }), h('span', { class: 'cn' }, g.name)));
  }
  if (S.boons.length) chips.appendChild(h('button', { class: 'chip boons', 'aria-label': `${S.boons.length} boons`, onclick: () => ui.openJournal('pacts') }, h('span', { class: 'cn' }, `${S.boons.length} boon${S.boons.length > 1 ? 's' : ''}`), h('small', { class: 'cs' }, `${S.boons.length} boon${S.boons.length > 1 ? 's' : ''}`)));
  if (S.weaken) chips.appendChild(h('span', { class: 'chip weak' }, `next shade -${3 * S.weaken}`));
  if (fc) chips.appendChild(forecastChip(S, fc, ui));
  el.appendChild(h('div', { class: 'hudrow two' }, chips));
}

function forecastChip(S, fc, ui) {
  if (fc.inFight) {
    const txt = fc.value === 2 ? 'You can banish it' : fc.value === 1 ? 'You can outlast it' : fc.short === null ? 'Dawn: out of reach' : `Dawn: ${fc.short} short`;
    const tiny = fc.value === 2 ? 'banish' : fc.value === 1 ? 'outlast' : fc.short === null ? 'dawn ?' : `-${fc.short}`;
    const line = fc.value === 2 ? 'With the right moves from here you can banish the Long Dark.' : fc.value === 1 ? 'With the right moves from here you can last until dawn.' : fc.short === null ? 'From here no line of play reaches dawn without luck.' : `From here you are ${fc.short} oil short of a sure dawn; only luck closes the gap.`;
    return h('button', { class: 'chip fc' + (fc.value === 0 ? ' short' : ''), 'aria-label': `Threshold forecast: ${txt}`, onclick: () => ui.info('The Long Dark', line + ' (Counts Flare, Shield, Hold and pact actions; not Slip.)') },
      h('span', { class: 'cn' }, txt), h('small', { class: 'cs' }, tiny));
  }
  const txt = fc.best === null ? 'Dawn: out of reach' : `Dawn needs ${fc.best}`;
  return h('button', { class: 'chip fc' + (fc.short > 0 ? ' short' : ''), 'aria-label': `Threshold forecast: ${txt}`, onclick: () => ui.info('The Threshold', forecastLine(S, fc)) },
    h('span', { class: 'cn' }, txt), h('small', { class: 'cs' }, fc.best === null ? 'dawn ?' : `dawn ${fc.best}`));
}

// One plain sentence for the forecast (used by the HUD chip, waystones and the Threshold node).
export function forecastLine(S, fc = thresholdForecast(S)) {
  if (fc.best === null) return `The Long Dark (Dread ${fc.dread}, Grasp ${fc.grasp}) is beyond this lantern as things stand: grow it, or gather pacts.`;
  const L = ['Dim', 'Steady', 'Bright'];
  const ban = [0, 1, 2].filter((b) => fc.banish[b] !== null).sort((a, b) => fc.banish[a] - fc.banish[b])[0];
  const banTxt = ban !== undefined ? `, about ${fc.banish[ban]} to banish it at ${L[ban]}` : '';
  return `The Long Dark waits at the end: Dread ${fc.dread}, Grasp ${fc.grasp}, dawn after ${fc.turns} turns. You will need about ${fc.best} oil when you arrive to outlast it${banTxt}. You hold ${S.oil} of ${S.cap}.`;
}

function pactChip(S, p, ui) {
  const sp = SPIRIT[p];
  let counter = '';
  const rc = S.regionCounters;
  const grace = S.grace && S.grace[p] === S.region;
  if (p === 'fox') counter = grace ? 'from next region' : `Dim ${Math.min(2, rc.dimSteps)}/2` + (S.charges.feint > 0 ? ' · Feint' : '');
  if (p === 'stag') counter = grace ? 'from next region' : `Shade ${Math.min(1, rc.shadeNodes)}/1`;
  if (p === 'spider') counter = `Threads ${S.threads}`;
  if (p === 'owl' && S.charges.screech > 0) counter = 'Screech';
  if (p === 'wolf') counter = wolfLow(S) ? 'hunting' : 'sated';
  const unmet = !grace && ((p === 'fox' && rc.dimSteps < 2) || (p === 'stag' && rc.shadeNodes < 1));
  const short = p === 'fox' && !grace ? `${Math.min(2, rc.dimSteps)}/2` : p === 'stag' && !grace ? `${Math.min(1, rc.shadeNodes)}/1` : p === 'spider' ? String(S.threads) : '';
  return h('button', { class: 'chip' + (unmet ? ' demand' : ''), 'data-unmet': unmet ? '1' : '0', onclick: () => ui.info(`${sp.name}, ${sp.epithet}`, sp.boon + ' Demand: ' + sp.demand), 'aria-label': `${sp.name} pact. ${counter}` },
    h('i', { class: 'dot', style: `background:${sp.hue}` }), h('span', { class: 'cn' }, sp.name), counter ? h('small', { class: 'cc' }, counter) : null, short ? h('small', { class: 'cs' }, short) : null);
}

function drawClock(c, t) {
  const g = c.getContext('2d');
  g.setTransform(1.555, 0, 0, 1.6, 0, 0);
  g.clearRect(0, 0, 72, 40);
  g.strokeStyle = 'rgba(154,163,184,0.5)'; g.lineWidth = 2;
  g.beginPath(); g.arc(36, 36, 28, Math.PI, 0); g.stroke();
  g.strokeStyle = '#ffb648'; g.lineWidth = 2.5;
  g.beginPath(); g.arc(36, 36, 28, Math.PI, Math.PI + Math.PI * t); g.stroke();
  const a = Math.PI + Math.PI * t;
  g.fillStyle = t > 0.88 ? '#ffe2a8' : '#eef0ff';
  g.beginPath(); g.arc(36 + Math.cos(a) * 28, 36 + Math.sin(a) * 28, 4.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9aa3b8'; g.font = '9px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(t >= 1 ? 'dawn' : `${Math.round(t * 30)}/30`, 36, 34);
}

export function renderBrightness(el, S, ui) {
  clear(el);
  if (!S) return;
  const inMap = S.phase === 'map';
  el.classList.toggle('locked', !inMap);
  for (const b of [0, 1, 2]) {
    const n = burn(S, b);
    const ok = canStepAt(S, b);
    const free = b === 0 && n === 0;
    // Dim burns 1 oil per 2 Dim steps: say which half of the pair this step is
    const cost = b !== 0 ? `${n} oil` : guttering(S) ? 'free' : S.dimPaid ? 'free now' : '1 per 2';
    el.appendChild(h('button', {
      class: 'bright b' + b + (ui.bright === b ? ' on' : '') + (free ? ' free' : ''),
      'aria-pressed': ui.bright === b ? 'true' : 'false', disabled: !ok || !inMap ? true : null,
      'aria-label': `${BRIGHT_NAMES[b]} light, burns ${n} oil this step`, title: b === 0 ? 'Dim burns 1 oil every 2 Dim steps (free while guttering)' : null, onclick: () => ui.setBright(b),
    }, h('span', { class: 'bn' }, BRIGHT_NAMES[b], h('kbd', {}, String(b + 1))), h('span', { class: 'bc' }, cost)));
  }
}
