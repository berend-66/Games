// The ONE MORE BLOCK panel: discrete chips so the same panel works on phone and desktop.
import { CFG } from '../config.js';
import { periodsFor, travelsFor } from '../core/placement.js';

const PL = CFG.placement;
const $ = (id) => document.getElementById(id);
const KINDS = [['still', 'Still'], ['slider', 'Slider'], ['sinker', 'Sinker'], ['breather', 'Breather'], ['rotor', 'Rotor']];

export function makeBuildUI(cb) {
  const panel = $('build');
  const p = { dir: 0, gap: PL.gapDefault, rise: 0.6, kind: 'still', size: 1.0, P: 4, o: 0, A: 2.5, axis: 'across', D: 1.2 };
  const sig = $('sigInput'), status = $('buildStatus'), status2 = $('buildNeed'), confirmBtn = $('btnConfirm'), sugBtn = $('btnSuggest');
  let suggestion = null;

  function chips(container, items, current, onPick) {
    container.innerHTML = '';
    for (const [value, label] of items) {
      const b = document.createElement('button');
      b.textContent = label; b.setAttribute('aria-pressed', String(value === current));
      b.addEventListener('click', () => { onPick(value); render(); changed(); });
      container.appendChild(b);
    }
  }
  function clampParams() {
    const ps = periodsFor(p.kind);
    if (!ps.includes(p.P)) p.P = ps.includes(4) ? 4 : ps[0];
    if (p.o > p.P - 1) p.o = 0;
    const ts = travelsFor(p.P);
    if (!ts.includes(p.A)) p.A = ts[ts.length - 1];
  }
  function render() {
    clampParams();
    $('vDist').textContent = `${p.gap.toFixed(2)} m`;
    $('vRise').textContent = `${p.rise.toFixed(1)} m`;
    chips($('cKind'), KINDS, p.kind, (v) => { p.kind = v; });
    const squareKind = ['still', 'slider', 'sinker'].includes(p.kind);
    $('rSize').classList.toggle('hidden', !squareKind);
    chips($('cSize'), PL.sizes.map((s) => [s, `${(2 * s).toFixed(1)} m`]), p.size, (v) => { p.size = v; });
    const moving = p.kind !== 'still';
    $('rP').classList.toggle('hidden', !moving); $('rO').classList.toggle('hidden', !moving);
    chips($('cP'), periodsFor(p.kind).map((v) => [v, String(v)]), p.P, (v) => { p.P = v; });
    chips($('cO'), Array.from({ length: p.P }, (_, i) => [i, String(i)]), p.o, (v) => { p.o = v; });
    $('rA').classList.toggle('hidden', p.kind !== 'slider'); $('rAxis').classList.toggle('hidden', p.kind !== 'slider');
    chips($('cA'), travelsFor(p.P).map((v) => [v, `${v} m`]), p.A, (v) => { p.A = v; });
    chips($('cAxis'), [['along', 'Toward me'], ['across', 'Side to side']], p.axis, (v) => { p.axis = v; });
    $('rD').classList.toggle('hidden', p.kind !== 'sinker');
    chips($('cD'), PL.drops.map((v) => [v, `${v} m`]), p.D, (v) => { p.D = v; });
  }
  function changed() { cb.onChange({ ...p }); }

  panel.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const d = Number(b.dataset.d);
    if (b.dataset.step === 'dist') p.gap = Math.max(PL.gapMin, Math.min(PL.gapMax, Math.round((p.gap + d * PL.gapStep) * 100) / 100));
    else p.rise = Math.max(PL.riseMin, Math.min(PL.riseMax, Math.round((p.rise + d * PL.riseStep) * 10) / 10));
    render(); changed();
  }));
  sig.addEventListener('input', () => cb.onName(sig.value));
  sig.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !confirmBtn.disabled) cb.onConfirm(sig.value); });
  confirmBtn.addEventListener('click', () => cb.onConfirm(sig.value));
  sugBtn.addEventListener('click', () => { if (suggestion) cb.onSuggest(suggestion); });
  $('btnCancel').addEventListener('click', () => cb.onCancel());

  return {
    params: p,
    open(name) { panel.classList.remove('hidden'); sig.value = name || ''; render(); changed(); },
    close() { panel.classList.add('hidden'); },
    get name() { return sig.value; },
    set(o) { Object.assign(p, o); render(); changed(); },
    setDir(dir) { p.dir = dir; },
    // kind: 'ok' | 'need' (block fine, signature missing) | 'bad' | 'wait'. sug: {gap, rise} or null.
    setStatus(kind, text, need = '', canConfirm = false, sug = null) {
      status.className = kind; status.textContent = text; confirmBtn.disabled = !canConfirm;
      status2.textContent = need; status2.classList.toggle('hidden', !need);
      sig.classList.toggle('attention', kind === 'need');
      suggestion = sug;
      sugBtn.classList.toggle('hidden', !sug);
      if (sug) {
        const parts = [];
        if (Math.abs(sug.gap - p.gap) > 1e-6) parts.push(`gap ${sug.gap.toFixed(2)} m`);
        if (Math.abs(sug.rise - p.rise) > 1e-6) parts.push(`rise ${sug.rise.toFixed(1)} m`);
        sugBtn.textContent = `Try ${parts.join(', ')}`;
      }
    },
  };
}
