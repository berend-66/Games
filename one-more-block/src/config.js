// ALL tuning numbers for One More Block live here (DESIGN.md section 8.2).
// Pure data: imported by the rules (src/core) and by the browser shell (src/shell).

function deepFreeze(o) {
  for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]);
  return Object.freeze(o);
}

export const CFG = deepFreeze({
  tick: { hz: 120, perBeat: 75, cycleBeats: 8 },          // 96 BPM, 8-beat world cycle = 600 ticks
  player: {
    dt: 1 / 120,
    walkSpeed: 5, sprintSpeed: 7, groundAccel: 55, groundFriction: 45, airAccel: 18,
    jumpVelocity: 9, gravityRise: 26, gravityCut: 65, gravityFall: 39, terminalFall: 28,
    coyoteTicks: 12, jumpBufferTicks: 16,          // 16: a press up to 14 ticks (116.7 ms) before the landing tick still fires, 125 ms before the jump
    radius: 0.3, height: 1.7, eyeHeight: 1.55,
    ledgeForgive: 0.25, toeCatch: 0.35,
  },
  camera: {
    fov: 78, sprintFovKick: 8, fovEase: 8, bobY: 0.035, bobX: 0.02, bobRadPerMetre: 3.8, bobFade: 0.15,
    dipPerSpeed: 0.012, dipMax: 0.22, dipOmega: 18, mouseRadPerPx: 0.0022, touchDegPerPx: 0.25,
    pitchLimitDeg: 88, near: 0.05, far: 2000,
  },
  world: {
    startY: 6, killY: 3, fallDrop: 7, radiusMin: 11, radiusMax: 15, radiusStart: 13, radiusStep: 1.5,
    clearance: 3.4, clearancePad: 0.8, restHalf: 2.2, restGap: 1.2, junctionHalf: 1.3, restDepth: 1.4,
    overlapPad: 0.6,                                      // min horizontal air between consecutive blocks at any tick
    nearH: 12, nearV: 8, nearRefreshTicks: 30,
  },
  tower: {
    sections: [6, 7, 7, 8, 8, 9],
    kinds: ['still', 'slider', 'sinker', 'breather', 'rotor'],
    kindOdds: [
      [1.00, 0.00, 0.00, 0.00, 0.00],
      [0.55, 0.45, 0.00, 0.00, 0.00],
      [0.40, 0.25, 0.35, 0.00, 0.00],
      [0.30, 0.20, 0.20, 0.30, 0.00],
      [0.25, 0.20, 0.15, 0.15, 0.25],
      [0.15, 0.25, 0.20, 0.15, 0.25],
    ],
    melodyBase: [0, 0, 2, 3, 5, 5],
    breatherHalf: 1.5, breatherCore: 0.2, rotorHalf: [0.7, 2.3], rotorAlong: 0.7,
    // Sinkers on the route are 'risers': their home (up) top is out of reach of the block before, so
    // they can only be boarded while down (DESIGN.md 13, review fix). Rotors are spaced along their
    // long axis so that they can only be reached end-on.
    riserHome: 1.95, riserDrop: [1.4, 1.8], rotorSideMargin: 0.15,
    // Robust sprint reach (largest gap the solver proves) = reach[0] - reach[1] * rise, measured by
    // tests/verify-solver.js. Was 4.2 - 0.9 rise before the toe-catch fix (DESIGN.md 13).
    reach: [4.45, 0.73],
    generatorVersion: 7,          // 7: melody walk reflects and never repeats, section 1 rises (layout unchanged from 6)
  },
  solver: {
    sweepStepTicks: 6, sweepSlots: 100, settleTicks: 24, settleRadius: 0.3, maxAttemptTicks: 600,
    earlyMargin: 0.45, nominalMargin: 0.08, lateTicks: 5, aimOffset: 0.4,
    brakeTime: 0.12, brakeSlack: 0.2, tapHoldTicks: 7,
    wMinBottom: 900, wMinTop: 300, wMaxFrom: 0.15, wMaxStart: 3500, wMaxEnd: 1400, easyStep: 0.12,
    placedMinWindow: 350, restMinWindow: 800, maxTries: 14, fallbackFrom: 11, maxEasyRerolls: 6,
    segmentPad: 6,
  },
  scoring: {
    pointsPerMetre: 100, chainStep: 0.15, multMax: 8, onBeatTicks: 9, timeBonusPerSecond: 20,
    streakPoints: 10, streakCap: 16, nightPerPlacedSeconds: 20, placedCheckpointEvery: 6,
    nightParFactor: 10, nightMinSeconds: 360, nightMaxSeconds: 720, lastLight: 0.85,
    goldPar: 2.0, silverPar: 3.5,
  },
  placement: {
    // The panel's distance is the GAP, edge to edge, from the block you stand on (its whole swept
    // footprint along the chosen direction) to the new block's swept footprint (review fix).
    gapMin: 1.0, gapMax: 4.5, gapStep: 0.25, gapDefault: 2.0,
    distMin: 2.5, distMax: 7, distStep: 0.25,          // legacy (stored v1 blocks): centre to centre
    riseMin: 0.3, riseMax: 1.2, riseStep: 0.1,
    maxPlaced: 64, nameMax: 16, depth: 1.4,
    sizes: [0.8, 1.0, 1.2], periods: [2, 4, 8], rotorPeriods: [2, 4],
    travels: [1.5, 2.5, 3.5], drops: [0.8, 1.2, 1.6],
    nearRadius: 10,
  },
  ghost: { sampleEveryTicks: 6, maxStored: 4 },
  storage: { maxTowerCache: 8 },
  colors: {
    zenith: '#140c33', upper: '#4a2468', mid: '#b6456f', horizon: '#ff8a3c', sun: '#fff0c2',
    duneLit: '#e8793a', duneShadow: '#5a2545', fogDusk: '#d9735a', fogNight: '#231438',
    body: '#0b0d14', top: '#12151f', seamRoute: '#4fe3ff', seamRest: '#ffb45a', seamPlaced: '#ff6ad5',
    seamSlider: '#5fffc8', seamSinker: '#7d9cff', seamBreather: '#c9f6ff', seamRotor: '#b896ff',
    needle: '#9af2ff', valid: '#7dffb0', invalid: '#ff5a5a', text: '#f4e9dc',
  },
});
