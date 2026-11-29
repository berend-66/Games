// Every tuned number. Retuned after the review pass; see tests/BALANCE.md. Re-run node tests/balance.js after changing any.
export const C = Object.freeze({
  startOil: 13,
  startCap: 24,
  minCap: 8,
  walkAloneOil: 6,
  mercyStart: 1,
  mercyOil: 4,
  burn: [1, 1, 2],
  dimEvery: 2,           // Dim burns burn[0] oil per dimEvery Dim steps (so half an oil a step)
  sight: [0, 1, 2],
  light: [2, 3, 5],
  slipBase: [55, 35, 15],
  gutter: 8,
  gutterDarkWise: 11,
  foxfireOil: 4,
  foxfireFox: 2,
  flareCost: 2,
  flareCostToad: 3,
  shieldCost: 1,
  waverFlare: 2,
  waverFlareHeron: 6,
  waverSlip: 20,
  slipRetry: 10,
  slipMin: 5,
  slipMax: 95,
  maxTurns: 9,
  well: 6,
  wellFloor: 11,
  scry: 3,
  rest: 5,
  restFloor: 10,
  lastLampRegion: 3,     // the 4th waystone, the last lamp: Rest there never leaves you below lastLampFloor
  lastLampFloor: 16,
  trimCap: 4,
  trimOil: 0,
  declineOil: 2,
  threadMax: 8,
  ghostChance: 0.7,
  regions: 5,
  rows: 5,
  stepsPerRun: 30,
  shadeWeight: [22, 30, 36, 44, 50],
  foxfireRate: 0.22,
  edgePrune: 0.35,
  minShades: [2, 2, 3, 3, 3],
  maxForcedShades: [1, 1, 1, 2, 2], // fairness: some path through each region meets at most this many shades
  // The Threshold. A Mercy works here (oil set to mercyOil, the fight goes on). Every Flare into a Waver
  // brings dawn one turn closer; every discoveryStep discoveries take discoveryDread off its Dread.
  longDark: { dread: 36, perPact: 3, grasp: 3, cycle: 'RLWRLLW', slipMod: -30, unslippable: true, mercyEnds: false, noMercy: false, turns: 12,
    waverDawn: 1, discoveryStep: 3, discoveryDread: 1, minDread: 6 },
  givebackOil: 6,
  ghostRest: 2,           // lighting a ghost's lantern costs this much oil         // Threshold: release every pact for this much oil each, before the fight
  ambushMult: 2,          // an ambush is a free drain of ambushMult x Grasp before turn 1
  shieldGrasp: true,      // true: Shield costs the shade's Grasp (min shieldCost, max shieldMax) instead of a flat shieldCost
  shieldMax: 2,
  crowOil: 1,             // Crow: oil per discovery
  score: { oil: 2, pact: 15, discovery: 10, dawn: 50, banishDark: 25, mercy: 10 },
  maxPacts: 3,
  // Pact numbers (spirits.js holds the card text). Retuned in tests/BALANCE.md.
  stagShield: 1,          // Stag: Shield costs this much less
  stagPenalty: 7,         // Stag: oil lost at a waystone if no shade node was entered in the region
  boarShield: 0,          // Boar: Shield costs this much more (0: the drawback is boarSlip)
  boarSlip: 15,           // Boar: Slip this much lower
  boarReward: 1,          // Boar: banish rewards this much higher
  boarFirstDmg: 0,        // Boar: the free first Flare deals this much more
  hareRest: 1,            // Hare: Rest gives this much less
  hareDarkSlip: -15,      // Hare alone may Slip the Long Dark, at this much more below its usual Slip -30 (Dim 20%, Waver 40%)
  wolfAt: 0.5,            // Wolf: Flare +wolfFlare and Slip +20 while oil <= this share of capacity
  wolfFlare: 3,
  wolfWell: 1,            // Wolf: wells give this much less
  toadWell: 2, toadRest: 3, // Toad: wells and Rest give this much more
  heronOther: 0,          // Heron: Flares that are not into a Waver deal this much less
  heronSlip: 10,          // Heron: Slip this much lower
  crowShrine: 1,          // Crow: shrine boons cost this much more
  mothDmg: [0, 1, 1],     // Moth: Flare bonus at Dim / Steady / Bright
  batFlare: 0,            // Bat: Flare penalty
  batBright: 0,           // Bat: Bright burns this much more
  batDimFlare: 2,         // Bat: Flare bonus when the standoff began at Dim
  batAmbush: 1,           // Bat: an ambush drains batAmbush x Grasp instead of ambushMult x Grasp
  keenSlip: -25,          // Keen shades: Slip this much lower at Steady and Bright (Dim is normal)
  greatReward: 1.6, greatGrasp: 0, greatDread: 1.5, // Great shades: reward x, Grasp +, Dread x
  otterWell: 0,           // Otter: wells give this much less
  otterReward: 2,         // Otter: banish rewards this much lower
  spiderShield: 0,        // Spider: Shield costs this much more (0: the drawback is capacity -2)
  // Difficulty tiers. Tier 0 is every first night; each dawn unlocks the next. A tier raises the
  // Long Dark's Dread and may take the Mercy or some starting oil away. Measured in tests/BALANCE.md.
  // dread / grasp: the Long Dark's Dread and Grasp +; shade / shadeGrasp: every other shade's Dread x (1 + shade)
  // and Grasp +; floors: Rest / last lamp / well. Tier 3 was tuned until the careful bot wins about 3 in 4.
  tiers: [
    { name: 'First Night', dread: 0, grasp: 0, shade: 0, shadeGrasp: 0, mercy: 1, startOil: 13, restFloor: 10, lampFloor: 16, wellFloor: 11, bonus: 0 },
    { name: 'Second Night', dread: 6, grasp: 0, shade: 0.15, shadeGrasp: 0, mercy: 1, startOil: 13, restFloor: 10, lampFloor: 14, wellFloor: 11, bonus: 25 },
    { name: 'Third Night', dread: 10, grasp: 1, shade: 0.3, shadeGrasp: 0, mercy: 0, startOil: 12, restFloor: 9, lampFloor: 12, wellFloor: 10, bonus: 50 },
    { name: 'Fourth Night', dread: 16, grasp: 1, shade: 0.5, shadeGrasp: 1, mercy: 0, startOil: 9, restFloor: 8, lampFloor: 10, wellFloor: 8, bonus: 90 },
  ],
  aloneBonus: 45,         // score: reaching dawn without ever holding a pact
  medals: [250, 330, 400], // score: bronze, silver, gold
  legacyKeep: 12,
  bestKeep: 10,
  logKeep: 40,
});

export const REGIONS = Object.freeze([
  { id: 'pines', name: 'Emberpine Wood', short: 'Emberpine' },
  { id: 'marsh', name: 'The Sallow Marsh', short: 'Sallow Marsh' },
  { id: 'ruins', name: 'The Hollow Ruins', short: 'Hollow Ruins' },
  { id: 'ridge', name: 'The Bare Ridge', short: 'Bare Ridge' },
  { id: 'paling', name: 'The Paling', short: 'The Paling' },
]);

export const BRIGHT_NAMES = ['Dim', 'Steady', 'Bright'];
