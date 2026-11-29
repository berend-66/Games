// Shades by region (two types each), the Long Dark, and Great promotion.
import { C } from './constants.js';
export const SHADES = {
  gloamling: { id: 'gloamling', name: 'Gloamling', region: 0, dread: 5, grasp: 1, cycle: 'RW', reward: 3, trait: null,
    line: 'A small hunched thing with ears, all hunger and no patience.' },
  thornshade: { id: 'thornshade', name: 'Thornshade', region: 0, dread: 7, grasp: 1, cycle: 'RRW', reward: 4, trait: null,
    line: 'A bramble that has learned to want.' },
  mirelurker: { id: 'mirelurker', name: 'Mire-Lurker', region: 1, dread: 9, grasp: 1, cycle: 'RLW', reward: 4, trait: 'mired', slipMod: -20,
    line: 'A low mound with reed spines, mostly underwater.' },
  falselantern: { id: 'falselantern', name: 'False Lantern', region: 1, dread: 7, grasp: 2, cycle: 'WRL', reward: 4, trait: 'lightfed',
    line: 'A thin figure holding a sickly green light, smiling at yours.' },
  sentinel: { id: 'sentinel', name: 'Hollow Sentinel', region: 2, dread: 12, grasp: 2, cycle: 'RRLW', reward: 7, trait: 'stone',
    line: 'A statue without a head, still keeping watch.' },
  echo: { id: 'echo', name: 'Echo', region: 2, dread: 9, grasp: 3, cycle: 'RWL', reward: 6, trait: null,
    line: 'Your own shape, a moment late.' },
  galewraith: { id: 'galewraith', name: 'Gale-Wraith', region: 3, dread: 11, grasp: 3, cycle: 'LRW', reward: 7, trait: 'gust',
    line: 'Ribbons of dark streaming sideways in no wind.' },
  stalker: { id: 'stalker', name: 'Ridge Stalker', region: 3, dread: 14, grasp: 3, cycle: 'RLRW', reward: 9, trait: 'patient', slipMod: -10,
    line: 'Long-legged and far away. Less far now.' },
  hound: { id: 'hound', name: 'Pale Hound', region: 4, dread: 13, grasp: 3, cycle: 'RLW', reward: 8, trait: 'keen',
    line: 'A lean dog drawn in white, nose to the ground.' },
  unlit: { id: 'unlit', name: 'The Unlit', region: 4, dread: 16, grasp: 3, cycle: 'RRLW', reward: 10, trait: null,
    line: 'A hole in the night with no eyes at all.' },
  longdark: { id: 'longdark', name: 'The Long Dark', region: 5, dread: C.longDark.dread, grasp: C.longDark.grasp, cycle: C.longDark.cycle, reward: 0, trait: 'threshold', slipMod: C.longDark.slipMod,
    line: 'The whole sky leans down to look at you.' },
};
export const TRAITS = {
  mired: 'Mired: Slip -20%.',
  lightfed: 'Light-fed: Grasp +1 if you arrived Bright.',
  stone: 'Stone: every Flare deals 1 less.',
  gust: 'Gust: opens on a Loom.',
  patient: 'Patient: Slip -10%.',
  keen: `Keen: Slip ${C.keenSlip}% at Steady and Bright.`,
  threshold: `Cannot be slipped (the Hare alone may try). Outlast ${C.longDark.turns} turns and dawn comes anyway; each Flare into a Waver brings it a turn sooner.`,
};
export const REGION_SHADES = [
  ['gloamling', 'thornshade'], ['mirelurker', 'falselantern'], ['sentinel', 'echo'], ['galewraith', 'stalker'], ['hound', 'unlit'],
];
export const SHADE_IDS = REGION_SHADES.flat();
// tier: the night's difficulty tier (its shades carry more Dread; see C.tiers).
export function shadeStats(id, great, tier = 0) {
  const s = SHADES[id];
  const T = C.tiers[tier | 0] || C.tiers[0];
  const k = 1 + (T.shade || 0), g = T.shadeGrasp || 0;
  if (!great) return { dread: Math.round(s.dread * k), grasp: s.grasp + g, reward: s.reward };
  return { dread: Math.round(s.dread * C.greatDread * k), grasp: s.grasp + C.greatGrasp + g, reward: Math.round(s.reward * C.greatReward) };
}
export const INTENT_NAMES = { R: 'Reach', L: 'Loom', W: 'Waver' };
