// Small mutating helpers used by the engine on an already-cloned state.
import { C, REGIONS } from './constants.js';
import { has, computeCap } from './derive.js';
import { fateOf } from './ghosts.js';
import { scoreOf } from './score.js';

export function log(S, text) {
  S.log.push({ step: S.steps, text });
  if (S.log.length > C.logKeep) S.log.splice(0, S.log.length - C.logKeep);
}
export function gain(S, n, ev, why) {
  if (n <= 0) return 0;
  const before = S.oil;
  S.oil = Math.min(S.cap, S.oil + n);
  const d = S.oil - before;
  ev.push({ type: 'oil', delta: d, why });
  return d;
}
export function setOil(S, v, ev, why) {
  const before = S.oil;
  S.oil = Math.max(0, Math.min(S.cap, v));
  if (S.oil !== before) ev.push({ type: 'oil', delta: S.oil - before, why });
}
// Lose oil that cannot kill (demands): floors at 1.
export function lose1(S, n, ev, why) {
  const before = S.oil;
  S.oil = Math.max(1, S.oil - n);
  if (S.oil !== before) ev.push({ type: 'oil', delta: S.oil - before, why });
}
// Lose oil that can kill. ctx describes the killing event for the legacy fate.
export function hurt(S, n, ev, why, ctx) {
  if (n <= 0) return 'ok';
  S.oil -= n;
  ev.push({ type: 'oil', delta: -n, why });
  if (S.oil > 0) return 'ok';
  if (S.mercy > 0 && !(ctx.boss && C.longDark.noMercy)) {
    S.mercy--;
    S.oil = Math.min(S.cap, C.mercyOil);
    ev.push({ type: 'mercy' });
    log(S, 'The fireflies gather and will not let the lantern go out.');
    return 'mercy';
  }
  S.oil = 0;
  S.death = { fate: fateOf(ctx), shadeId: ctx.shadeId || null, region: S.region, row: S.row, brightness: ctx.brightness ?? S.brightness, cause: ctx.cause };
  finish(S, false, ev);
  return 'dead';
}
export function discover(S, id, label, ev) {
  if (S.discoveries.some((d) => d.id === id)) return false;
  S.discoveries.push({ id, label, step: S.steps });
  ev.push({ type: 'find', label });
  log(S, 'Discovery: ' + label + '.');
  if (has(S, 'crow')) gain(S, C.crowOil, ev, 'crow');
  return true;
}
export function recap(S) {
  S.cap = computeCap(S);
  if (S.oil > S.cap) S.oil = S.cap;
}
export function finish(S, won, ev) {
  S.phase = won ? 'won' : 'lost';
  S.encounter = null;
  S.standoff = null;
  S.result = { won, ...scoreOf(S) };
  ev.push({ type: won ? 'dawn' : 'dark' });
  log(S, won ? 'Dawn. ' + S.name + ' lets the lantern go out.' : S.name + ' did not see morning.');
}
export const regionName = (g) => REGIONS[Math.min(g, REGIONS.length - 1)].name;
