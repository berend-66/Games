// Tween queue and transient visual effects. speed 0 resolves everything instantly (tests).
export const anim = {
  speed: 1,
  now: 0,
  tweens: [],
  effects: [],
  reduced: false,
};
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
// Tween obj[key] to `to` over ms.
export function tween(obj, key, to, ms, done) {
  anim.tweens = anim.tweens.filter((t) => !(t.obj === obj && t.key === key));
  if (anim.speed === 0 || ms <= 0) { obj[key] = to; if (done) done(); return; }
  anim.tweens.push({ obj, key, from: obj[key], to, start: anim.now, dur: ms / anim.speed, done });
}
export function effect(kind, data, ms) {
  if (anim.speed === 0) return;
  anim.effects.push({ kind, ...data, start: anim.now, dur: ms / anim.speed });
}
export function later(ms, fn) {
  if (anim.speed === 0 || ms <= 0) { fn(); return null; }
  return setTimeout(fn, ms / anim.speed);
}
export function stepAnim(now) {
  anim.now = now;
  const keep = [];
  for (const t of anim.tweens) {
    const p = Math.min(1, (now - t.start) / t.dur);
    t.obj[t.key] = t.from + (t.to - t.from) * ease(p);
    if (p < 1) keep.push(t); else if (t.done) t.done();
  }
  anim.tweens = keep;
  anim.effects = anim.effects.filter((e) => now - e.start < e.dur);
}
export function settle() {
  for (const t of anim.tweens) { t.obj[t.key] = t.to; if (t.done) t.done(); }
  anim.tweens = [];
  anim.effects = [];
}
