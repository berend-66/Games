// Shape check for a match state read back from storage (autosave). A state that fails is discarded rather than
// resumed: a corrupt, truncated or older-schema save must never reach the rules, the AI or the renderer.
import { CONFIG, UNIT_TYPES } from './config.js';
import { makeGrid } from './hex.js';
import { createGame } from './state.js';

const isInt = (x) => Number.isInteger(x);
const isPair = (a, min = 0) => Array.isArray(a) && a.length === 2 && a.every((x) => isInt(x) && x >= min);
const BUILDINGS = ['capital', 'village', 'tower', 'shipyard', 'beacon'];

// Returns null when the state is usable, else a short reason.
export function stateProblem(st) {
  if (!st || typeof st !== 'object' || Array.isArray(st)) return 'not an object';
  if (st.v !== 1) return 'schema version';
  if (!isInt(st.seed) || st.seed < 0) return 'seed';
  if (st.mode !== 'random' && st.mode !== 'daily') return 'mode';
  // the map and tide table are a pure function of the seed: they must match exactly
  let fresh;
  try { fresh = createGame({ seed: st.seed, mode: st.mode }); } catch { return 'seed'; }
  if (!st.map || JSON.stringify(st.map) !== JSON.stringify(fresh.map)) return 'map';
  if (JSON.stringify(st.tide) !== JSON.stringify(fresh.tide)) return 'tide';
  const g = makeGrid(fresh.map.radius), cell = new Set(g.cells);
  if (!isInt(st.round) || st.round < 1 || st.round > st.tide.length) return 'round';
  if (st.turn !== 0 && st.turn !== 1) return 'turn';
  if (!isInt(st.winner) || st.winner < -1 || st.winner > 2) return 'winner';
  if (typeof st.winReason !== 'string') return 'winReason';
  if (!isPair(st.shells)) return 'shells';
  if (!isInt(st.nextId) || st.nextId < 1) return 'nextId';
  if (!Array.isArray(st.units) || st.units.length > 2 * CONFIG.unitCap + 2) return 'units';
  const ids = new Set();
  for (const u of st.units) {
    if (!u || typeof u !== 'object') return 'unit';
    if (!isInt(u.id) || u.id < 1 || u.id >= st.nextId || ids.has(u.id)) return 'unit id';
    ids.add(u.id);
    if (!UNIT_TYPES.includes(u.type)) return 'unit type';
    if (u.owner !== 0 && u.owner !== 1) return 'unit owner';
    if (!cell.has(u.pos)) return 'unit pos';
    if (!isInt(u.hp) || u.hp < 1 || u.hp > CONFIG.units[u.type].hp) return 'unit hp';
    if (typeof u.moved !== 'boolean' || typeof u.done !== 'boolean') return 'unit flags';
    if (!isInt(u.cargo) || !isInt(u.aboard)) return 'unit cargo';
  }
  for (const u of st.units) {
    if (u.cargo && !st.units.some((c) => c.id === u.cargo && c.aboard === u.id)) return 'cargo link';
    if (u.aboard && !st.units.some((b) => b.id === u.aboard && b.cargo === u.id && b.type === 'skiff')) return 'aboard link';
  }
  if (!st.buildings || typeof st.buildings !== 'object' || Array.isArray(st.buildings)) return 'buildings';
  for (const k of Object.keys(st.buildings)) {
    const b = st.buildings[k];
    if (!cell.has(+k) || !b || !BUILDINGS.includes(b.type) || ![-1, 0, 1].includes(b.owner)) return 'building';
  }
  for (const h of fresh.map.beacons) if (!st.buildings[h] || st.buildings[h].type !== 'beacon') return 'beacon';
  for (let p = 0; p < 2; p++) { const c = st.buildings[fresh.map.caps[p]]; if (!c || c.type !== 'capital' || c.owner !== p) return 'capital'; }
  if (!Array.isArray(st.bedsEmpty) || !st.bedsEmpty.every((h) => fresh.map.beds.includes(h))) return 'beds';
  const sts = st.stats;
  if (!sts || typeof sts !== 'object') return 'stats';
  for (const k of ['earned', 'lostCombat', 'drowned']) if (!isPair(sts[k])) return 'stats.' + k;
  if (sts.recruited !== undefined && !isPair(sts.recruited)) return 'stats.recruited';
  if (!Array.isArray(sts.beaconHistory) || sts.beaconHistory.length > st.tide.length + 1 || !sts.beaconHistory.every((x) => isPair(x))) return 'stats.beaconHistory';
  return null;
}
