// Strategy bots for the balance study: the Medium search with one-sided evaluation weights (profile.w, see
// src/ai/eval.js). Each one over-values one plan so we can see whether that plan dominates.
import { PROFILES } from '../../src/ai/profiles.js';

const mk = (name, w, extra = {}) => Object.freeze({ ...PROFILES.medium, ...extra, name, base: 'medium', w: Object.freeze({
  beacon: 1, village: 1, tower: 1, shipyard: 1, shells: 1, unit: 1, pullBeacon: 1, pullVillage: 1, pullCapital: 1, skiff: 1, ...w,
}) });

export const STRATEGIES = {
  // Go for the enemy capital and enemy buildings; economy is an afterthought.
  // Only Wardens can survive the capital's militia, so the rush recruits Wardens only.
  rush: mk('rush', { pullCapital: 6, pullVillage: 2, village: 0.3, tower: 0.4, beacon: 0.6, pullBeacon: 0.5, shells: 0.6 }, { capitalDefence: false, recruit: ['warden'] }),
  // Stay home: villages, towers, home beacon, defend; little interest in distant objectives.
  turtle: mk('turtle', { village: 2, tower: 2.5, shells: 1.2, pullBeacon: 0.35, pullVillage: 0.3, pullCapital: 0 }),
  // Economy first: villages and shells, then beacons.
  boom: mk('boom', { village: 2.5, shells: 1.6, unit: 0.8, pullBeacon: 0.8 }),
  // Beacons above everything: many cheap units spread over the map.
  beacons: mk('beacons', { beacon: 1.8, pullBeacon: 2, unit: 0.8, village: 0.6 }),
  // Boats: shipyard and skiffs are worth a lot more.
  navy: mk('navy', { shipyard: 4, skiff: 4 }, { recruit: ['skiff', 'warden', 'runner'] }),
};
