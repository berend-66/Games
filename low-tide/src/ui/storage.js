// localStorage wrapper; every access guarded (private windows, blocked storage). Everything read back is
// validated: a value this build cannot use is treated as absent (and a broken autosave is deleted).
import { stateProblem } from '../rules/validate.js';
import { PROFILES } from '../ai/profiles.js';

const P = 'lowtide.';
function raw(k) { try { return localStorage.getItem(P + k); } catch { return null; } }
function get(k, d) { const v = raw(k); if (v == null) return d; try { return JSON.parse(v); } catch { return d; } }
function set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* ignore */ } }
function del(k) { try { localStorage.removeItem(P + k); } catch { /* ignore */ } }

export const validDifficulty = (d) => typeof d === 'string' && Object.hasOwn(PROFILES, d);
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// Why a saved match cannot be resumed (null = it can).
export function saveProblem(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'not an object';
  if (x.v !== 1) return 'save version';
  if (!validDifficulty(x.difficulty)) return 'difficulty';
  if (x.dateKey != null && !(typeof x.dateKey === 'string' && DATE_KEY.test(x.dateKey))) return 'dateKey';
  const p = stateProblem(x.state);
  return p ? 'state: ' + p : null;
}
export function validDaily(r) {
  return !!r && typeof r === 'object' && ['win', 'draw', 'loss'].includes(r.outcome) && validDifficulty(r.diff) && typeof r.reason === 'string';
}

let memo = { raw: undefined, val: null };
export const storage = {
  get muted() { return get('mute', false) === true; },
  set muted(v) { set('mute', !!v); },
  get difficulty() { const d = get('difficulty', null); return validDifficulty(d) ? d : get('hasWin', false) === true ? 'medium' : 'easy'; },
  set difficulty(v) { if (validDifficulty(v)) set('difficulty', v); },
  get tutorialDone() { return get('tutorialDone', false) === true; },
  set tutorialDone(v) { set('tutorialDone', !!v); },
  // the first-match coach hints have been seen or dismissed
  get coachDone() { return get('coachDone', false) === true; },
  set coachDone(v) { set('coachDone', !!v); },
  // the "play the tutorial first?" question has been answered
  get tutorialOffered() { return get('tutorialOffered', false) === true; },
  set tutorialOffered(v) { set('tutorialOffered', !!v); },
  get autoZoom() { return get('autoZoom', true) !== false; },
  set autoZoom(v) { set('autoZoom', !!v); },
  get fastAnim() { return get('fastAnim', false) === true; },
  set fastAnim(v) { set('fastAnim', !!v); },
  recordWin() { set('hasWin', true); },
  // In-progress match: { v: 1, state, difficulty, dateKey, savedAt }. Written after every human action and turn.
  // A save that fails validation is deleted and reads as none; lastSaveProblem says why (for tests).
  lastSaveProblem: null,
  get save() {
    const r = raw('save');
    if (r === memo.raw) return memo.val;
    let val = null, why = null;
    if (r != null) {
      let x = null;
      try { x = JSON.parse(r); } catch { why = 'not JSON'; }
      if (!why) why = saveProblem(x);
      if (why) { del('save'); console.info('Low Tide: discarded an unusable autosave (' + why + ').'); } else val = x;
    }
    this.lastSaveProblem = why;
    memo = { raw: why ? null : r, val };
    return val;
  },
  set save(v) { set('save', v); },
  clearSave() { del('save'); },
  daily(dateKey) { const r = get('daily.' + dateKey, null); return validDaily(r) ? r : null; },
  setDaily(dateKey, result) {
    const prev = this.daily(dateKey);
    const rank = { win: 3, draw: 2, loss: 1 };
    if (!prev || rank[result.outcome] > rank[prev.outcome] || (prev.outcome === result.outcome && result.diffRank > prev.diffRank)) set('daily.' + dateKey, result);
  },
};
