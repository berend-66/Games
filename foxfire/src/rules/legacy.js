// Legacy: records of lost wanderers and ghost placement (DESIGN 6). Dates are added by the UI layer.
import { C } from './constants.js';
import { roll } from './rng.js';
import { ghostForFate } from './ghosts.js';

export function recordOf(S) {
  const d = S.death || {};
  return {
    id: S.seed + '|' + S.name + '|' + S.steps,
    name: S.name, seed: S.seed, mode: S.mode, region: d.region ?? S.region, row: d.row ?? S.row,
    fate: d.fate || 'other', shadeId: d.shadeId || null, brightness: d.brightness ?? S.brightness,
    pacts: S.pacts.slice(), discoveries: S.discoveries.length, score: S.result ? S.result.total : 0,
  };
}

// Picks at most one ghost for this run. Mutates S.rng.legacy.
export function pickGhost(S, legacy) {
  const list = (legacy || []).filter((r) => r && !r.atRest && r.name);
  if (!list.length) return null;
  const rec = list[Math.floor(roll(S, 'legacy') * list.length)];
  if (roll(S, 'legacy') >= C.ghostChance) return null;
  const ghost = ghostForFate(rec.fate);
  return { record: rec, ghostId: ghost.id, waystone: Math.min(Math.max(0, rec.region | 0), C.regions - 2), shown: false };
}
