// Title, how-to, menu, end screen and bottom sheets (DOM overlays).
import * as R from '../rules/index.js';
import { PROFILES, DIFFICULTIES } from '../ai/profiles.js';
import { storage } from './storage.js';
import { audio } from './audio.js';
import { nameOf, placeOf } from './controller.js';
import { legendHtml, GLYPH } from './hud.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function hexSvg(cx, cy, r, fill, stroke = '#17313B', extra = '') {
  const pts = []; for (let k = 0; k < 6; k++) { const a = Math.PI / 180 * (60 * k - 30); pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`); }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" ${extra}/>`;
}
const tok = (x, y, col, g) => `<circle cx="${x}" cy="${y}" r="8" fill="${col}" stroke="#17313B" stroke-width="1.5"/><text x="${x}" y="${y + 3.5}" font-size="10" text-anchor="middle" fill="#fff" font-weight="800">${g}</text>`;
const C = '#E8563F', V = '#6C4FB3';

// Beacons held per round: stepped lines (Violet offset 2 px so equal scores stay visible), round ticks every
// 4 rounds and the tide level shaded behind, Spring rounds marked.
function beaconChart(s) {
  const hist = s.stats.beaconHistory || [];
  const W = 300, H = 86, n = Math.max(1, s.tide.length), maxB = Math.max(1, s.map.beacons.length);
  const x0 = 18, x1 = W - 6, y0 = 8, y1 = H - 18;
  const X = (i) => x0 + (i / n) * (x1 - x0), Y = (v) => y1 - (v / maxB) * (y1 - y0);
  let bg = '';
  for (let i = 0; i < n; i++) {
    const lv = s.tide[i], h = (lv / 4) * (y1 - y0) * 0.9;
    bg += `<rect x="${X(i).toFixed(1)}" y="${(y1 - h).toFixed(1)}" width="${(X(i + 1) - X(i) + 0.2).toFixed(1)}" height="${h.toFixed(1)}" fill="${lv === 4 ? '#F7C6B4' : '#D6EEF1'}"/>`;
  }
  let ticks = '';
  for (let r = 4; r <= n; r += 4) ticks += `<line x1="${X(r).toFixed(1)}" x2="${X(r).toFixed(1)}" y1="${y1}" y2="${y1 + 3}" stroke="#17313B"/><text x="${X(r).toFixed(1)}" y="${H - 4}" font-size="9" text-anchor="middle" fill="#17313B">${r}</text>`;
  for (let v = 0; v <= maxB; v++) ticks += `<text x="${x0 - 4}" y="${(Y(v) + 3).toFixed(1)}" font-size="8" text-anchor="end" fill="#17313B" opacity="0.7">${v}</text>`;
  const step = (p, off) => { let d = ''; hist.forEach((x, i) => { const y = (Y(x[p]) + off).toFixed(1); d += (i ? ` H${X(i).toFixed(1)} V${y}` : `M${X(0).toFixed(1)} ${y}`); }); if (hist.length) d += ` H${X(hist.length).toFixed(1)}`; return d; };
  return `<svg class="strip" viewBox="0 0 ${W} ${H}"><rect x="0" y="0" width="${W}" height="${H}" rx="8" fill="#fff" stroke="#17313B" stroke-width="1.5"/>${bg}
    <line x1="${x0}" x2="${x1}" y1="${y1}" y2="${y1}" stroke="#17313B" stroke-width="1"/>${ticks}
    <path d="${step(1, 2)}" fill="none" stroke="#6C4FB3" stroke-width="2.5"/><path d="${step(0, -1)}" fill="none" stroke="#E8563F" stroke-width="2.5"/></svg>`;
}

const CARDS = [
  ['The tide table', 'The gauge shows the next 10 rounds: Ebb, Low, Mid, High, sometimes Spring. A hex is underwater when its height is at or below the tide.',
    () => { let s = ''; [2, 1, 0, 0, 1, 2, 3, 3, 4].forEach((l, i) => { s += `<rect x="${6 + i * 15}" y="6" width="12" height="46" rx="3" fill="#F8F2E1" stroke="#17313B" stroke-width="1.5"/><rect x="${7 + i * 15}" y="${51 - 4 - l * 10}" width="10" height="${4 + l * 10}" fill="#3FA7B5"/>`; if (l === 4) s += `<rect x="${7 + i * 15}" y="${51 - 4 - l * 10}" width="10" height="3" fill="#F0643A"/>`; }); return s; }],
  ['Moving and drowning', 'Land units walk on dry hexes. Any land unit standing on a hex that floods at the next tide step is lost. Amber = floods next round. Stilt Towers never flood.',
    () => hexSvg(30, 32, 18, '#EBDDB0') + hexSvg(62, 32, 18, '#D9C79A', '#FFB020', 'stroke-dasharray="4 3" stroke-width="3"') + hexSvg(94, 32, 18, '#9CC47A') + tok(62, 32, C, '!') + '<path d="M112 32 h20" stroke="#17313B" stroke-width="2"/><path d="M126 26 l6 6 -6 6" fill="none" stroke="#17313B" stroke-width="2"/>'],
  ['Fighting', `No dice. Damage = attack, +1 from higher ground (against a Skiff only from a Meadow or higher), −1 if the target is on its own tower (minimum 1). A surviving Warden hits back for 1.`,
    () => hexSvg(40, 34, 20, '#6FA35C') + hexSvg(75, 34, 20, '#9CC47A') + tok(40, 34, C, 'W') + tok(75, 34, V, 'R') + '<text x="100" y="38" font-size="12" font-weight="800" fill="#D7263D">2+1=3</text>'],
  ['Shells and building', `Income: capital 2 + 1 per dry Village (max 3). Harvest shell beds at Ebb for ${R.CONFIG.bedYield}. Units raise Stilt Towers (${R.CONFIG.buildings.tower.cost}) anywhere; Villages and Shipyards go in your territory.`,
    () => hexSvg(30, 32, 18, '#D9C79A') + '<path d="M20 36 q10 -14 20 0 z" fill="#F4E3D0" stroke="#B07E5A"/>' + hexSvg(70, 32, 18, '#9CC47A') + `<rect x="62" y="30" width="16" height="12" fill="#F2EBDD" stroke="#17313B"/><path d="M60 30 l10 -9 10 9 z" fill="${C}" stroke="#17313B"/>` + hexSvg(110, 32, 18, '#EBDDB0') + '<path d="M102 46 l4 -14 M118 46 l-4 -14" stroke="#17313B" stroke-width="2"/><rect x="101" y="24" width="18" height="9" fill="#C9A877" stroke="#17313B"/>'],
  ['Skiffs', `Built at a Shipyard (${R.CONFIG.buildings.shipyard.cost}); Skiffs cost ${R.CONFIG.units.skiff.cost}. Sails only on water without buildings and carries one land unit, who survives any tide aboard. To board, move a land unit onto your Skiff (Board Skiff). To land, tap the Skiff, then the passenger (or Land), then a dry hex beside it; never straight onto an enemy capital. A Skiff has ${R.CONFIG.units.skiff.hp} HP; on dry ground it is beached.`,
    () => hexSvg(40, 32, 18, '#2A6F88') + hexSvg(72, 32, 18, '#3FA7B5') + `<path d="M58 34 q14 12 28 0 z" fill="${V}" stroke="#17313B" stroke-width="1.5"/><path d="M71 33 v-16 l10 16 z" fill="#fff" stroke="#17313B"/>` + hexSvg(104, 32, 18, '#9CC47A')],
  ['Winning', `Hold more lit beacons after round ${R.CONFIG.rounds}: move a unit onto a beacon and press Seize. Or start your turn with a land unit on the enemy capital (its militia hits invaders for ${R.CONFIG.militia}, so send a Warden; passengers must land beside it first). Violet moves second and starts with ${R.CONFIG.secondPlayerShells} extra shells.`,
    () => { let s = ''; [0, 1, 2, 3, 4].forEach((i) => { const col = i < 3 ? C : i === 3 ? V : '#D9D4C5'; s += `<circle cx="${20 + i * 24}" cy="32" r="9" fill="${col}" stroke="#17313B" stroke-width="2"/>`; }); return s + '<text x="72" y="58" font-size="11" text-anchor="middle" font-weight="800">3 – 1 after round 24</text>'; }],
];

export class Screens {
  constructor(app) { this.app = app; this.current = 'title'; this.prev = null; }
  show(html, { clear = false, bottom = false } = {}) { const o = $('overlay'); o.innerHTML = html; o.classList.remove('hidden'); o.classList.toggle('clear', clear); o.classList.toggle('bottom', bottom); }
  hide() { $('overlay').classList.add('hidden'); $('overlay').innerHTML = ''; }

  // the animated daily island behind the title and its dialogs
  backdrop() {
    const app = this.app;
    // nothing of the last match floats over the title
    for (const id of ['ticker', 'banner', 'thinking', 'hexinfo', 'preview-cap', 'caption']) $(id).classList.add('hidden');
    app.renderer.setInsetTop?.(0);
    document.getElementById('app').classList.add('title');
    app.renderer.mode = 'title';
    app.renderer.setState(R.createGame({ seed: app.dailySeed() }));
    app.renderer.resize();
  }
  title() {
    this.current = 'title';
    const app = this.app;
    this.backdrop();
    const diff = storage.difficulty;
    const dkey = app.dateKey();
    const res = storage.daily(dkey);
    const firstTime = !storage.tutorialDone;
    const sv = storage.save; const cont = sv && sv.state.winner < 0 ? sv : null;
    const d = new Date(); const lbl = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    // first run: the tutorial is the main button
    const tutBtn = `<button class="btn ${firstTime ? 'coral' : ''}" data-go="tutorial">${firstTime ? 'Start here: Tutorial (3 min)' : 'Tutorial (3 min + 2 min)'}</button>`;
    this.show(`<div class="title-screen">
      <h1>LOW <br>TIDE</h1>
      <div class="tag">Every move is a bet on the tide table.</div>
      ${cont ? `<button class="btn primary" data-go="continue">Continue — round ${cont.state.round}, ${esc(cont.state.mode === 'daily' ? 'daily map' : 'map ' + cont.state.seed)} vs ${esc(PROFILES[cont.difficulty].label)}</button>` : ''}
      ${firstTime ? tutBtn : ''}
      <button class="btn ${firstTime ? '' : 'coral'}" data-go="daily">Daily map — ${esc(lbl)}</button>
      <button class="btn" data-go="random">Random map</button>
      ${firstTime ? '' : tutBtn}
      <div class="diffs">${DIFFICULTIES.map((k) => `<button class="chip ${k === diff ? 'on' : ''}" data-diff="${k}">${PROFILES[k].label}</button>`).join('')}</div>
      <div class="title-small"><button class="btn" data-go="howto">How to play</button><button class="btn" data-go="mute">${audio.muted ? 'Sound off' : 'Sound on'}</button></div>
      <div class="title-foot">${res ? `Today: ${res.outcome.toUpperCase()} vs ${esc(PROFILES[res.diff].label)} (${esc(res.reason)})` : ''}</div>
    </div>`, { clear: true });
    const o = $('overlay');
    o.onclick = (e) => {
      audio.unlock();
      const b = e.target.closest('[data-go],[data-diff]'); if (!b) return;
      audio.play('click');
      if (b.dataset.diff) { storage.difficulty = b.dataset.diff; this.title(); return; }
      const go = b.dataset.go;
      const play = (opts) => { if (firstTime && !storage.tutorialOffered && !cont) this.offerTutorial(() => app.requestMatch(opts)); else app.requestMatch(opts); };
      if (go === 'continue' && cont) app.resumeMatch(cont);
      else if (go === 'daily') play({ seed: app.dailySeed(), mode: 'daily' });
      else if (go === 'random') play({ seed: app.randomSeed(), mode: 'random' });
      else if (go === 'tutorial') app.startTutorial();
      else if (go === 'howto') this.howto();
      else if (go === 'mute') { audio.toggle(); this.title(); }
    };
  }

  // first run: asked once before the first match
  offerTutorial(play) {
    this.current = 'offer';
    this.show(`<div class="panel" style="text-align:center"><h2>First time here?</h2>
      <p>The tutorial teaches the tide, moving, fighting, boats and both ways to win in about five minutes.</p>
      <button class="btn coral" data-o="tut">Play the tutorial first</button>
      <button class="btn" data-o="skip">Skip it, start the match</button>
      <button class="btn" data-o="back">Back</button></div>`);
    $('overlay').onclick = (e) => {
      const b = e.target.closest('[data-o]'); if (!b) return;
      audio.play('click');
      const k = b.dataset.o;
      if (k !== 'back') storage.tutorialOffered = true;
      if (k === 'tut') this.app.startTutorial(); else if (k === 'skip') play(); else this.title();
    };
  }
  // An unfinished match is saved and the player asked for another one.
  confirmDiscard(sv, { resume, fresh }) {
    this.current = 'confirm';
    if (!this.app.controller.state || document.getElementById('app').classList.contains('title')) this.backdrop();
    const where = sv.state.mode === 'daily' ? `the daily map${sv.dateKey ? ' of ' + esc(sv.dateKey) : ''}` : `map ${sv.state.seed}`;
    this.show(`<div class="panel" style="text-align:center"><h2>Match in progress</h2>
      <p>You have an unfinished match: round ${sv.state.round} on ${where}, against ${esc(PROFILES[sv.difficulty].label)}. Starting a new match ends it.</p>
      <button class="btn primary" data-c="resume">Continue that match</button>
      <button class="btn" data-c="fresh">Start the new match</button>
      <button class="btn" data-c="title">Title</button></div>`);
    $('overlay').onclick = (e) => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      audio.play('click');
      const k = b.dataset.c;
      if (k === 'resume') resume(); else if (k === 'fresh') fresh(); else this.app.quitToTitle();
    };
  }

  howto() {
    this.prev = this.current; this.current = 'howto';
    const heal = R.CONFIG.heal ? ` Units on your capital or your own Stilt Tower regain ${R.CONFIG.heal} HP each turn.` : '';
    this.show(`<div class="panel howto"><div class="ph"><h2>How to play</h2><button class="btn icon" data-back="1" aria-label="Close">✕</button></div>
      <div class="howto-cards">${CARDS.map(([t, txt, svg]) => `<div class="hcard"><svg viewBox="0 0 140 64">${svg()}</svg><div><b>${t}</b>${txt}</div></div>`).join('')}
        <div class="hcard"><div><b>Heights</b>The tint tells you when a hex floods.${legendHtml()}</div></div></div>
      <p style="font-size:13px;margin:10px 0 0">Each unit moves once, then may act once (attack, Seize, Harvest, Raise Tower). Runners (${R.CONFIG.units.runner.cost}) are fast and slip past Wardens; Wardens (${R.CONFIG.units.warden.cost}) are tough and stop enemy Wardens beside them. Recruits arrive on or next to your capital.${heal} Undo until End Turn. Tap empty ground to see its height and when it floods.</p>
      <div class="sticky-foot"><button class="btn primary" data-back="1">Close</button></div></div>`);
    $('overlay').onclick = (e) => { if (e.target.closest('[data-back]')) { audio.play('click'); this.back(); } };
  }
  back() {
    const p = this.prev; this.prev = null;
    if (p === 'title') this.title();
    else if (p === 'menu') this.menu();
    else this.resume();
  }
  // back to the board from the menu or how-to; a finished match keeps its result bar
  resume() {
    const s = this.app.controller.state;
    if (s && s.winner >= 0 && s.mode !== 'tutorial') { this.endCollapsed(s, this.word(s)); return; }
    this.current = this.app.controller.tutorial ? 'tutorial' : 'match'; this.hide();
  }
  word(s) { return s.winner === 2 ? 'DRAW' : s.winner === 0 ? 'WIN' : 'LOSS'; }

  menu() {
    const app = this.app, s = app.controller.state;
    if (!s || this.current === 'title') return;
    this.prev = this.current === 'menu' ? this.prev : this.current; this.current = 'menu';
    const mode = s.mode;
    const resignHint = s.units.every((u) => u.owner !== 0) && s.units.filter((u) => u.owner === 1).length >= 4;
    this.show(`<div class="panel"><h2>Menu</h2>
      <button class="btn primary" data-m="resume">Resume</button>
      <button class="btn" data-m="howto">How to play</button>
      ${mode !== 'tutorial' ? '<button class="btn" data-m="restart">Restart same map</button>' : `<button class="btn" data-m="tutorial">Restart this tutorial part</button>${s.scenario === 'highwater' ? '' : '<button class="btn" data-m="tutorial2">Skip to part 2: High Water</button>'}`}
      <button class="btn" data-m="random">New random map</button>
      <div class="sheet-row"><button class="btn" data-m="mute">${audio.muted ? 'Sound: off' : 'Sound: on'}</button><button class="btn" data-m="fast">${app.controller.animFast ? 'Animations: fast' : 'Animations: normal'}</button></div>
      ${app.hud.desktop ? '' : `<button class="btn" data-m="autozoom">${app.controller.autoZoom ? 'Zoom on selected unit: on' : 'Zoom on selected unit: off'}</button>`}
      ${mode !== 'tutorial' && s.winner < 0 ? `<button class="btn" data-m="resign">${resignHint ? 'Resign (no units left)' : 'Resign match'}</button>` : ''}
      <button class="btn" data-m="quit">Quit to title</button>
      <div class="seed">${mode === 'tutorial' ? 'Tutorial' : `Seed ${s.seed} · ${mode} · ${PROFILES[app.controller.difficulty].label}`}</div></div>`);
    $('overlay').onclick = (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      audio.play('click');
      const m = b.dataset.m;
      if (m === 'resume') this.resume();
      else if (m === 'howto') { this.howto(); this.prev = 'menu'; }
      else if (m === 'restart') app.startMatch({ seed: s.seed, mode: s.mode, difficulty: app.controller.difficulty });
      else if (m === 'tutorial') app.startTutorial(s.scenario === 'highwater' ? 'highwater' : 'crossing');
      else if (m === 'tutorial2') app.startTutorial('highwater');
      else if (m === 'random') app.startMatch({ seed: app.randomSeed(), mode: 'random', difficulty: mode === 'tutorial' ? undefined : app.controller.difficulty });
      else if (m === 'mute') { audio.toggle(); this.menu(); }
      else if (m === 'fast') { app.controller.setFastAnim(!app.controller.animFast); this.menu(); }
      else if (m === 'autozoom') { app.controller.setAutoZoom(!app.controller.autoZoom); this.menu(); }
      else if (m === 'resign') { this.current = 'match'; this.hide(); app.controller.resign(); }
      else if (m === 'quit') app.quitToTitle();
    };
  }

  // the final board with a slim result bar
  endCollapsed(s, word) {
    this.current = 'end';
    this.show(`<div class="endbar"><b class="${s.winner === 0 ? 'win' : s.winner === 1 ? 'loss' : ''}">${word}</b><button class="btn" data-e="show">Result</button><button class="btn primary" data-e="rematch">Rematch</button></div>`, { clear: true, bottom: true });
    $('overlay').onclick = (e) => {
      const bt = e.target.closest('[data-e]'); if (!bt) return;
      audio.play('click');
      if (bt.dataset.e === 'show') this.end(s, { quiet: true });
      else this.app.startMatch({ seed: s.seed, mode: s.mode, difficulty: this.app.controller.difficulty });
    };
  }
  end(s, { quiet = false } = {}) {
    this.current = 'end';
    const won = s.winner === 0, draw = s.winner === 2;
    const word = draw ? 'DRAW' : won ? 'WIN' : 'LOSS';
    const b = R.beaconCount(s), h = [R.holdings(s, 0), R.holdings(s, 1)];
    let reason;
    if (s.winReason === 'capital') reason = `${won ? 'Violet' : 'Your'} capital taken in round ${s.round}`;
    else if (s.winReason === 'resign') reason = `You resigned in round ${s.round}`;
    else if (s.winReason === 'beacons') reason = `Beacons ${b[0]}–${b[1]}`;
    else if (s.winReason === 'holdings') reason = `Beacons ${b[0]}–${b[1]}, holdings ${h[0]}–${h[1]}`;
    else reason = `Beacons ${b[0]}–${b[1]}, holdings ${h[0]}–${h[1]}`;
    const chart = beaconChart(s);
    const st = s.stats;
    this.show(`<div class="panel"><p class="end-big ${draw ? '' : won ? 'win' : 'loss'}">${word}</p>
      <div class="end-reason">${esc(reason)}</div>
      <div style="font-size:12px;font-weight:700;opacity:0.7">Beacons held per round: <span style="color:#E8563F">you</span> / <span style="color:#6C4FB3">Violet</span> · blue = tide level, pink = Spring</div>${chart}
      <div class="end-stats"><span></span><span class="h" style="color:#E8563F">You</span><span class="h" style="color:#6C4FB3">Violet</span>
        <span>Shells earned</span><span>${st.earned[0]}</span><span>${st.earned[1]}</span>
        <span>Units lost in combat</span><span>${st.lostCombat[0]}</span><span>${st.lostCombat[1]}</span>
        <span>Units drowned</span><span>${st.drowned[0]}</span><span>${st.drowned[1]}</span></div>
      <button class="btn primary" data-e="rematch">Rematch (same map)</button>
      <div class="sheet-row"><button class="btn" data-e="new">New map</button><button class="btn" data-e="board">View board</button></div>
      <button class="btn" data-e="title">Title</button></div>`);
    if (!quiet) audio.play(won ? 'win' : draw ? 'click' : 'loss');
    $('overlay').onclick = (e) => {
      const bt = e.target.closest('[data-e]'); if (!bt) return;
      audio.play('click');
      const k = bt.dataset.e;
      const diff = this.app.controller.difficulty;
      if (k === 'rematch') this.app.startMatch({ seed: s.seed, mode: s.mode, difficulty: diff });
      else if (k === 'new') this.app.startMatch({ seed: this.app.randomSeed(), mode: 'random', difficulty: diff });
      else if (k === 'board') this.endCollapsed(s, word);
      else if (k === 'show') this.end(s, { quiet: true });
      else this.app.quitToTitle();
    };
  }

  tutorialDone(scenario = 'crossing') {
    this.current = 'end';
    const part1 = scenario !== 'highwater';
    this.show(`<div class="panel" style="text-align:center"><h2>${part1 ? 'Part 1 done' : 'You are ready'}</h2>
      <p>${part1 ? 'Read the gauge, end every turn on ground that stays dry, and be on the right rock one round before the water arrives. Part 2 covers fighting, boats and taking a capital.'
    : `Light more beacons than Violet by round ${R.CONFIG.rounds}, or take its capital. Read the gauge before every move.`}</p>
      ${part1 ? '<button class="btn coral" data-t="part2">Part 2: High Water (2 min)</button>' : ''}
      <button class="btn ${part1 ? '' : 'coral'}" data-t="daily">Play daily map</button>
      <button class="btn" data-t="title">Back to title</button></div>`);
    $('overlay').onclick = (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      audio.play('click');
      if (b.dataset.t === 'part2') this.app.startTutorial('highwater');
      else if (b.dataset.t === 'daily') this.app.requestMatch({ seed: this.app.dailySeed(), mode: 'daily', difficulty: storage.difficulty });
      else this.app.quitToTitle();
    };
  }

  // ----- sheets -----
  sheet(html, handlers) {
    const el = $('sheet'); el.innerHTML = `<div class="panel">${html}</div>`; el.classList.remove('hidden');
    el.onclick = (e) => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      const [k, arg] = b.dataset.s.split(':');
      if (handlers[k]) { audio.play('click'); handlers[k](arg); }
    };
  }
  hideSheet() { const el = $('sheet'); el.classList.add('hidden'); el.innerHTML = ''; }
  get sheetOpen() { return !$('sheet').classList.contains('hidden'); }

  combat(u, t, pv, from, onOk, onCancel) {
    const A = nameOf(u.type), D = nameOf(t.type);
    let line = `Your ${A} (${pv.attackerHp} HP) hits Violet ${D} (${pv.targetHp} HP) for ${pv.damage}`;
    line += pv.kills ? ' — destroyed.' : ` — ${pv.targetHp - pv.damage} HP left.`;
    line += pv.counter ? ` It hits back for ${pv.counter}${pv.attackerDies ? ' — your ' + A + ' dies.' : `, your ${A} keeps ${pv.attackerHp - pv.counter} HP.`}` : ' No counter.';
    if (pv.cargoLost) line += ' Its passenger is lost too.';
    const notes = [...pv.notes]; if (from.move) notes.unshift('moves first');
    this.sheet(`<div class="combat">${esc(line)}<div class="note">${esc(notes.join(' · ') || 'level ground')}</div></div>
      <div class="sheet-row" style="margin-top:10px"><button class="btn" data-s="no">Cancel</button><button class="btn coral" data-s="ok">Attack</button></div>`, { ok: onOk, no: onCancel });
  }
  // End Turn confirmation: units the next tide drowns (ringed on the board; tap a row to select that unit) and
  // an empty capital an enemy Warden can walk into.
  warn({ doomed, threats }, { back, go, pick }) {
    const s = this.app.controller.state;
    const savable = doomed.filter((d) => d.canEscapeThisTurn), lost = doomed.filter((d) => !d.canEscapeThisTurn);
    let head = '';
    if (doomed.length) head = `If you end the turn now, ${doomed.length === 1 ? 'a unit drowns' : doomed.length + ' units drown'} at the next tide`;
    const row = (d, txt) => `<li><button class="rowbtn" data-s="pick:${d.unitId}"><span class="tokmini p0">${GLYPH[d.type]}</span><span><b>${nameOf(d.type)}</b> on ${esc(placeOf(s, d.hex))}<small>${txt}</small></span></button></li>`;
    let items = '';
    if (savable.length) items += savable.map((d) => row(d, 'can still move to dry ground — tap to select')).join('');
    if (lost.length) items += lost.map((d) => `<li class="lostrow"><span class="tokmini p0">${GLYPH[d.type]}</span><span><b>${nameOf(d.type)}</b> on ${esc(placeOf(s, d.hex))}<small>stranded: no dry hex in reach</small></span></li>`).join('');
    let thr = '';
    if (threats.length) {
      const t = threats[0];
      thr = `<div class="threat">Your capital is empty: a Violet ${nameOf(t.type)} on ${esc(placeOf(s, t.hex))} can walk into it next turn.</div>`;
    }
    this.sheet(`<div class="combat">${head}${items ? `<ul class="doomlist">${items}</ul>` : ''}${thr}</div>
      <div class="sheet-row" style="margin-top:10px"><button class="btn primary" data-s="back">Go back</button><button class="btn" data-s="go">End turn anyway</button></div>`, { back, go, pick: (id) => pick(+id) });
    this.app.hud.markTutorial();
  }
}
