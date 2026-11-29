// localStorage access, every call wrapped: the game runs without persistence if storage is unavailable.
// Every getter sanitises what it reads: a value of the wrong shape (hand-edited, or from a future
// version) is treated as missing rather than allowed to break a screen.
const P = 'foxfire.v1.';
const SCHEMA = 1;
const mem = {};
function get(key, fallback) {
  try {
    const raw = window.localStorage.getItem(P + key);
    if (raw == null) return key in mem ? mem[key] : fallback;
    const v = JSON.parse(raw);
    if (!v || v.schema !== SCHEMA) return fallback;
    return v.data;
  } catch (e) { return key in mem ? mem[key] : fallback; }
}
function set(key, data) {
  mem[key] = data;
  try { window.localStorage.setItem(P + key, JSON.stringify({ schema: SCHEMA, data })); } catch (e) { /* session only */ }
}
function del(key) { delete mem[key]; try { window.localStorage.removeItem(P + key); } catch (e) { /* ignore */ } }

const isObj = (r) => !!r && typeof r === 'object' && !Array.isArray(r);
const str = (x, d = '') => (typeof x === 'string' ? x.slice(0, 80) : d);
const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const strList = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === 'string').slice(0, 8) : []);
// A best-runs row: only rows with a name and a numeric score survive; text fields are cut to length.
export function cleanBest(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((r) => isObj(r) && typeof r.name === 'string' && typeof r.score === 'number' && Number.isFinite(r.score))
    .map((r) => ({ ...r, name: str(r.name), seed: str(r.seed, '?'), mode: str(r.mode, 'random'), date: str(r.date), fate: str(r.fate, 'other'),
      pacts: strList(r.pacts), ghost: typeof r.ghost === 'string' ? r.ghost : null, won: !!r.won, tier: num(r.tier, 0), time: num(r.time, 0) }))
    .slice(0, 10);
}
// A legacy record (a lost wanderer): needs a name and an id; region is clamped.
export function cleanLegacy(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((r) => isObj(r) && typeof r.name === 'string' && r.name && typeof r.id === 'string')
    .map((r) => ({ ...r, name: str(r.name), fate: str(r.fate, 'other'), region: Math.max(0, Math.min(4, num(r.region, 0) | 0)), shadeId: typeof r.shadeId === 'string' ? r.shadeId : null, pacts: strList(r.pacts), date: str(r.date) }))
    .slice(-12);
}
export function cleanNotes(v) { return { shades: isObj(v) && Array.isArray(v.shades) ? v.shades.filter((s) => typeof s === 'string') : [] }; }
export function cleanSettings(v) {
  const s = isObj(v) ? v : {};
  return {
    ...s,
    muted: s.muted === true,
    speed: s.speed === 2 ? 2 : 1,
    singleTap: s.singleTap === true || s.singleTap === false ? s.singleTap : null,
    seenCoach: isObj(s.seenCoach) ? s.seenCoach : {},
    runs: Math.max(0, num(s.runs, 0) | 0),
    dawns: Math.max(0, num(s.dawns, 0) | 0),
    tier: Math.max(0, Math.min(3, num(s.tier, 0) | 0)),
    unlocked: Math.max(0, Math.min(3, num(s.unlocked, 0) | 0)),
  };
}

export const store = {
  loadSave: () => get('save', null),
  save: (s) => set('save', s),
  clearSave: () => del('save'),
  best: () => cleanBest(get('best', [])),
  addBest(entry) {
    const list = cleanBest(get('best', []));
    list.push(entry);
    list.sort((a, b) => b.score - a.score);
    set('best', list.slice(0, 10));
    return list.slice(0, 10);
  },
  legacy: () => cleanLegacy(get('legacy', [])),
  addLegacy(rec) { const l = cleanLegacy(get('legacy', [])); l.push(rec); set('legacy', l.slice(-12)); },
  markAtRest(id) { const l = cleanLegacy(get('legacy', [])); for (const r of l) if (r.id === id) r.atRest = true; set('legacy', l); },
  notes: () => cleanNotes(get('notes', null)),
  addShadeNotes(ids) { const n = cleanNotes(get('notes', null)); let ch = false; for (const id of ids || []) if (!n.shades.includes(id)) { n.shades.push(id); ch = true; } if (ch) set('notes', n); return n; },
  settings: () => cleanSettings(get('settings', {})),
  setSettings(s) { set('settings', s); },
  clear() { for (const k of ['save', 'best', 'legacy', 'notes', 'settings']) del(k); },
  dump() { const o = {}; for (const k of ['save', 'best', 'legacy', 'notes', 'settings']) o[k] = get(k, null); return o; },
};
