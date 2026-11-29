// The standoff (DESIGN 2.6). Mutates an already-cloned state.
import { C } from './constants.js';
import { roll } from './rng.js';
import { SHADES, shadeStats } from './shades.js';
const VERB = { R: 'Reaches', L: 'Looms', W: 'Wavers' };
import {
  has, ghostIs, owns, flareCost, flareDmg, canShield, shieldCost, slipChance, drainOf, banishReward,
  currentIntent, nextIntent, intentSight, longDarkDread, longDarkGrasp,
} from './derive.js';
import { gain, hurt, discover, log, finish } from './core.js';

export function startStandoff(S, shadeId, { great = false, ambushed = false, boss = false, nodeId = null } = {}, ev) {
  const sh = SHADES[shadeId];
  const base = boss ? { dread: longDarkDread(S), grasp: longDarkGrasp(S) } : shadeStats(shadeId, great, S.tier);
  let dread = base.dread;
  if (S.weaken > 0) {
    dread = Math.max(1, dread - 3 * S.weaken);
    ev.push({ type: 'weakened', n: 3 * S.weaken });
    log(S, `What you did earlier pays off: ${sh.name} starts ${3 * S.weaken} Dread weaker.`);
    S.weaken = 0;
  }
  const grasp = base.grasp + (sh.trait === 'lightfed' && S.brightness === 2 ? 1 : 0);
  S.standoff = {
    shadeId, great, dread, maxDread: dread, grasp, cycle: sh.cycle, i: 0, turn: 0, fails: 0,
    salt: owns(S, 'salt'), firstFlareFree: has(S, 'boar'), forcedIntent: null, ambushed, boss, nodeId,
    brightness: S.brightness, lastAct: null,
  };
  S.phase = 'standoff';
  S.encounter = { kind: 'standoff' };
  if (!S.met.shades.includes(shadeId)) S.met.shades.push(shadeId);
  ev.push({ type: 'standoff', shadeId, dread, great, boss });
  log(S, `${great ? 'A Great ' : ''}${sh.name} bars the way. Dread ${dread}.`);
  if (ambushed && !boss) {
    const st = S.standoff;
    let n = (has(S, 'bat') ? C.batAmbush : C.ambushMult) * st.grasp;
    if (st.salt) { st.salt = false; ev.push({ type: 'salt' }); log(S, 'The Salt Ring flares and turns the ambush aside.'); n = 0; }
    if (n > 0) {
      ev.push({ type: 'ambush', n });
      log(S, `You walked into it blind. It Looms before you can raise the light: -${n} oil.`);
      const res = hurt(S, n, ev, 'ambush', { cause: 'standoff', shadeId, brightness: S.brightness });
      if (res === 'mercy') endStandoff(S, ev, 'escape');
    }
  }
}

function endStandoff(S, ev, how) {
  const st = S.standoff;
  S.standoff = null;
  S.encounter = null;
  if (st.boss) {
    if (how === 'banish') S.darkBanished = true;
    finish(S, true, ev);
    return;
  }
  S.phase = 'map';
}

// Options for the UI and bots, with previews.
export function standoffOptions(S) {
  const st = S.standoff;
  const intent = currentIntent(st);
  const out = [];
  const reply = (shielded) => {
    if (shielded) return 'it drains nothing';
    let n = drainOf(st, intent);
    if (n > 0 && st.salt) return 'the Salt Ring cancels its drain';
    return n > 0 ? `it ${VERB[intent]} for ${n}` : 'it Wavers and drains nothing';
  };
  const seen = intentSight(S) > 0;
  // Does the reply put the light out? With the intent hidden, warn when a Loom would.
  const drainNow = (shielded) => (shielded ? 0 : st.salt ? 0 : drainOf(st, seen ? intent : 'L'));
  const outWord = () => (S.mercy > 0 ? (st.boss ? 'the fireflies catch you (Mercy)' : 'the fireflies catch you (Mercy) and the standoff ends') : 'your light goes out');
  const lethal = (cost, shielded = false) => S.oil - cost - drainNow(shielded) <= 0;
  const doom = (cost, shielded = false) => (lethal(cost, shielded) ? (seen ? ': ' + outWord() : '; a Loom would ' + (S.mercy > 0 ? 'spend your Mercy' : 'put your light out')) : '');
  const tail = (shielded, cost = 0) => (seen ? ', then ' + reply(shielded) : ', then it acts') + doom(cost, shielded);
  // With the intent hidden (Dim), previews use the non-Waver numbers and say what a Waver would add,
  // so the buttons do not leak the hidden intent.
  const shown = seen ? intent : 'R';
  const fc = flareCost(S);
  if (fc === 0 || S.oil > fc) {
    const d = flareDmg(S, shown);
    const after = Math.max(0, st.dread - d);
    const wv = !seen ? flareDmg(S, 'W') : d;
    const extra = !seen && wv > d ? ` (${Math.max(0, st.dread - wv)} if it Wavers)` : '';
    const dawn = st.boss && C.longDark.waverDawn && (seen ? intent === 'W' : false) ? '; dawn comes a turn sooner' : '';
    out.push({ act: 'flare', cost: fc, dmg: d, lethal: after > 0 && lethal(fc), preview: `Dread ${st.dread} -> ${after}` + extra + (after <= 0 ? ': banished' : dawn + tail(false, fc)) });
  }
  if (canShield(S)) {
    const sc = shieldCost(S);
    if (sc === 0 || S.oil > sc) out.push({ act: 'shield', cost: sc, preview: 'Block this turn' + (seen ? ': ' + reply(true) : '') });
  }
  const ch = slipChance(S, shown);
  const chW = seen ? ch : slipChance(S, 'W');
  if (slipChance(S, intent) > 0) out.push({ act: 'slip', cost: 0, chance: ch, lethal: lethal(ghostIs(S, 'quietFeet') ? 1 : 0), preview: `${ch}%${chW !== ch ? ` (${chW}% on a Waver)` : ''}: get away` + (seen ? `, else ${reply(false)}` : '') + doom(ghostIs(S, 'quietFeet') ? 1 : 0) });
  if (has(S, 'fox') && S.charges.feint > 0 && !(st.boss && C.longDark.unslippable)) out.push({ act: 'feint', cost: 0, preview: 'Fox: a Slip that cannot fail' });
  if (has(S, 'owl') && S.charges.screech > 0 && intent !== 'W') out.push({ act: 'screech', cost: 0, preview: 'Owl: it Wavers this turn (free action)' });
  if (has(S, 'spider') && S.threads > 0) {
    const after = Math.max(0, st.dread - S.threads);
    out.push({ act: 'unravel', cost: 0, lethal: after > 0 && lethal(0), preview: `Spend ${S.threads} Threads: Dread ${st.dread} -> ${after}` + (after <= 0 ? ': banished' : tail(false)) });
  }
  if (ghostIs(S, 'lastBlaze') && S.charges.lastBlaze > 0) {
    const d = 2 * flareDmg(S, shown);
    const after = Math.max(0, st.dread - d);
    out.push({ act: 'lastBlaze', cost: 0, lethal: after > 0 && lethal(0), preview: `Free double Flare: Dread ${st.dread} -> ${after}` + (after <= 0 ? ': banished' : tail(false)) });
  }
  out.push({ act: 'hold', cost: 0, lethal: lethal(0), preview: 'Do nothing' + tail(false) });
  return out;
}

export function applyStandoff(S, act, ev) {
  const st = S.standoff;
  const sh = SHADES[st.shadeId];
  const legal = standoffOptions(S).map((o) => o.act);
  if (!legal.includes(act)) throw new Error('Illegal standoff action: ' + act);
  const intent = currentIntent(st);
  const ctx = { cause: 'standoff', shadeId: st.shadeId, brightness: st.brightness, boss: st.boss };
  let shielded = false;
  st.lastAct = act;
  if (act === 'screech') {
    S.charges.screech--;
    st.forcedIntent = 'W';
    ev.push({ type: 'screech' });
    log(S, 'The owl screams. The shade flinches and Wavers.');
    return;
  }
  if (act === 'flare' || act === 'lastBlaze') {
    const cost = act === 'flare' ? flareCost(S) : 0;
    let dmg = flareDmg(S, intent);
    if (act === 'lastBlaze') { dmg *= 2; S.charges.lastBlaze = 0; }
    S.oil -= cost;
    if (cost) ev.push({ type: 'oil', delta: -cost, why: 'flare' });
    if (act === 'flare') st.firstFlareFree = false; // Last Blaze is free anyway: it does not use up the Boar's free Flare
    if (st.boss && intent === 'W' && C.longDark.waverDawn) { st.turn += C.longDark.waverDawn; ev.push({ type: 'dawnNear', n: C.longDark.waverDawn }); }
    st.dread -= dmg;
    ev.push({ type: 'flare', dmg, dread: Math.max(0, st.dread), cost });
    log(S, `You Flare for ${dmg}${intent === 'W' ? ' into its Waver' : ''}. Dread ${Math.max(0, st.dread)}.`);
  } else if (act === 'shield') {
    const cost = shieldCost(S);
    S.oil -= cost;
    if (cost) ev.push({ type: 'oil', delta: -cost, why: 'shield' });
    shielded = true;
    ev.push({ type: 'shield', cost });
    log(S, 'You cup the flame and turn your shoulder.');
  } else if (act === 'unravel') {
    const n = S.threads;
    S.threads = 0;
    st.dread -= n;
    ev.push({ type: 'unravel', n, dread: Math.max(0, st.dread) });
    log(S, `The spider's threads pull tight: Dread -${n}.`);
  } else if (act === 'slip' || act === 'feint') {
    const ch = act === 'feint' ? 100 : slipChance(S, intent);
    const ok = act === 'feint' ? true : roll(S, 'standoff') * 100 < ch;
    if (act === 'feint') S.charges.feint--;
    ev.push({ type: 'slip', ok, chance: ch, feint: act === 'feint' });
    if (ok) {
      log(S, act === 'feint' ? 'The fox shows you the gap. You are through.' : `You slip away into the dark (${ch}%).`);
      if (has(S, 'hare')) gain(S, 2, ev, 'hare');
      endStandoff(S, ev, 'slip');
      return;
    }
    st.fails++;
    log(S, `You try to slip past (${ch}%) and it is still there.`);
    if (ghostIs(S, 'quietFeet')) {
      if (hurt(S, 1, ev, 'quietFeet', { ...ctx, failedSlip: true }) !== 'ok') { if (S.phase !== 'lost') endStandoff(S, ev, 'escape'); return; }
    }
  } else if (act === 'hold') {
    ev.push({ type: 'hold' });
    log(S, 'You hold still.');
  }
  if (st.dread <= 0) {
    const reward = banishReward(S);
    ev.push({ type: 'banish', reward, shadeId: st.shadeId, boss: st.boss });
    log(S, st.boss ? 'The Long Dark breaks apart into ordinary morning.' : `${sh.name} tears apart and is gone. +${reward} oil.`);
    if (reward) gain(S, reward, ev, 'banish');
    if (!st.boss) {
      discover(S, 'banish:' + st.shadeId, 'Banished: ' + sh.name, ev);
      if (st.great) discover(S, 'great:' + st.nodeId, 'Great ' + sh.name + ' (' + (st.nodeId || '') + ')', ev);
    }
    endStandoff(S, ev, 'banish');
    return;
  }
  // the shade's turn
  if (!shielded) {
    let n = drainOf(st, intent);
    if (n > 0 && st.salt) { st.salt = false; n = 0; ev.push({ type: 'salt' }); log(S, 'The Salt Ring flares and turns the drain aside.'); }
    if (n > 0) {
      ev.push({ type: 'drain', n, intent });
      log(S, `It ${VERB[intent]}: -${n} oil.`);
      const res = hurt(S, n, ev, 'drain', { ...ctx, failedSlip: act === 'slip' });
      if (res === 'dead') return;
      if (res === 'mercy' && (!st.boss || C.longDark.mercyEnds)) { endStandoff(S, ev, 'escape'); return; }
    } else if (intent === 'W') {
      ev.push({ type: 'drain', n: 0, intent });
    }
  } else {
    ev.push({ type: 'drain', n: 0, intent, blocked: true });
  }
  st.i++;
  st.turn++;
  st.forcedIntent = null;
  if (st.turn >= (st.boss ? C.longDark.turns : C.maxTurns)) {
    ev.push({ type: 'withdraw', boss: st.boss });
    log(S, st.boss ? 'The sun does not wait for either of you. Dawn comes.' : `${sh.name} tires of you and withdraws.`);
    endStandoff(S, ev, 'withdraw');
  }
}

export { currentIntent, nextIntent };
