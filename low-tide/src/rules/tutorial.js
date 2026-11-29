// Tutorial "First Crossing" (DESIGN 3.6): pure data + scripted enemy, usable from Node tests.
import { makeGrid } from './hex.js';
import { CONFIG } from './config.js';

const g = makeGrid(4);
export const T = (q, r) => g.index(q, r);
// Unit ids in createGame({mode:'tutorial'}): 1 Coral Warden, 2 Coral Runner, 3 Violet Warden, 4 Violet Runner; 5 = recruited Warden.
export const TUT_STEPS = [
  { id: 'select', round: 1, text: 'This is your Runner. Tap it to see where it can go. The gauge at the top says the tide drops to Ebb next round.', hex: [T(-2, 1)], expect: { kind: 'select', unit: 2 } },
  { id: 'move1', round: 1, text: 'White-ringed hexes stay dry next round; the number says for how many rounds. Tap the glowing shore hex, then tap it again (or press Move here).', hex: [T(-2, 0)], expect: { kind: 'move', unit: 2, to: T(-2, 0) } },
  { id: 'end1', round: 1, text: 'Press End Turn and watch the water drop.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'move2', round: 2, text: 'Ebb! The sandbar is dry. Run your Runner out to the shell bed: tap the Runner, then the bed twice.', hex: [T(-2, 0), T(0, 1)], expect: { kind: 'move', unit: 2, to: T(0, 1) } },
  { id: 'harvest', round: 2, text: `Press Harvest: +${CONFIG.bedYield} shells. Amber hatched hexes flood at the next tide step; the number on a hex counts the rounds it stays dry.`, hex: [T(0, 1)], expect: { kind: 'action', action: { t: 'harvest', unit: 2 } } },
  { id: 'recruit', round: 2, text: `Open Build, choose Warden (${CONFIG.units.warden.cost}) and place it on the glowing meadow next to your capital.`, hex: [T(-2, 1)], expect: { kind: 'action', action: { t: 'recruit', kind: 'warden', at: T(-2, 1) } } },
  { id: 'end2', round: 2, text: 'End Turn. Violet moves its Runner too.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'move3', round: 3, text: 'Still Ebb. Step your Runner onto the beacon Crag in the middle.', hex: [T(0, 1), T(0, 0)], expect: { kind: 'move', unit: 2, to: T(0, 0) } },
  { id: 'seize', round: 3, text: 'Press Seize: the beacon is lit for you. Lit beacons win the match.', hex: [T(0, 0)], expect: { kind: 'action', action: { t: 'seize', unit: 2 } } },
  { id: 'move4', round: 3, text: 'Walk the Warden on your capital out to the sand. It can pass through your new Warden.', hex: [T(-3, 2), T(-1, 1)], expect: { kind: 'move', unit: 1, to: T(-1, 1) } },
  { id: 'tower', round: 3, text: `Press Raise Tower (${CONFIG.buildings.tower.cost}). A Stilt Tower never floods: units on it survive every tide.`, hex: [T(-1, 1)], expect: { kind: 'action', action: { t: 'tower', unit: 1 } } },
  { id: 'move5', round: 3, text: 'Now move the new Warden onto the sand at the glowing hex. It is hatched amber with a 1: it floods next round.', hex: [T(-2, 1), T(-1, 0)], expect: { kind: 'move', unit: 5, to: T(-1, 0) } },
  { id: 'end3', round: 3, text: 'Press End Turn.', hex: [], expect: { kind: 'endTurnAttempt' } },
  { id: 'back', round: 3, text: 'Low Tide warns you before anything drowns. Choose Go back.', hex: [], expect: { kind: 'sheetBack' } },
  { id: 'undo', round: 3, text: 'Press Undo: the Warden walks back to the meadow. Nothing is final until you end the turn.', hex: [T(-1, 0)], expect: { kind: 'undo' } },
  { id: 'end4', round: 3, text: 'Now End Turn. Keep an eye on the Violet Runner out on the flats.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'drowned', round: 4, text: 'The tide rose to Low and the Violet Runner drowned. The tide beats everyone the same. Your Warden is safe on its tower.', hex: [T(-1, 1)], expect: { kind: 'continue' } },
  { id: 'gauge', round: 4, text: 'Tap and hold round 6 on the gauge to see the board at High tide.', hex: [], expect: { kind: 'gauge', round: 6 } },
  { id: 'done', round: 4, text: '', hex: [], expect: { kind: 'done' } },
];

// Part 2, "High Water" (ids: 1 Coral Warden, 2 Coral Runner, 3 Violet Runner, 4 the recruited Skiff).
// Combat with the high-ground bonus, Shipyard and Skiff, boarding, sailing at High tide, landing, and the
// capital win. Violet's only unit is the Runner the player destroys in the first beat.
export const TUT2_STEPS = [
  { id: 'h-attack', round: 1, text: 'Part 2. A Violet Runner climbed the hill beside your Crag. Tap your Runner, then the red ring: the card shows the fight before anything happens.', hex: [T(-2, 0), T(-1, 0)], expect: { kind: 'action', action: { t: 'attack', unit: 2, target: 3 } } },
  { id: 'h-yard', round: 1, text: `Violet's capital lies across deep water. Open Build, choose Shipyard (${CONFIG.buildings.shipyard.cost}) and place it on the glowing shore beside the deep water.`, hex: [T(-1, 1)], expect: { kind: 'action', action: { t: 'build', kind: 'shipyard', at: T(-1, 1) } } },
  { id: 'h-skiff', round: 1, text: `Now recruit a Skiff (${CONFIG.units.skiff.cost}) on the glowing water next to the Shipyard. Skiffs sail on water only.`, hex: [T(0, 1)], expect: { kind: 'action', action: { t: 'recruit', kind: 'skiff', at: T(0, 1) } } },
  { id: 'h-board', round: 1, text: 'Board it: tap your Warden, then the Skiff (Board Skiff). A passenger survives every tide.', hex: [T(-2, 1), T(0, 1)], expect: { kind: 'move', unit: 1, to: T(0, 1) } },
  { id: 'h-end1', round: 1, text: 'End Turn. The tide rises to High: the low ground floods, but water is a road for boats.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'h-sail', round: 2, text: 'Sail: tap the Skiff, then the glowing water beside Violet\'s island (tap twice).', hex: [T(0, 1), T(2, 0)], expect: { kind: 'move', unit: 4, to: T(2, 0) } },
  { id: 'h-land', round: 2, text: 'Land the Warden: tap the Skiff again to pick the passenger (or press Land Warden), then the hill next to Violet\'s capital. Passengers cannot land straight on a capital.', hex: [T(2, -1)], expect: { kind: 'move', unit: 1, to: T(2, -1) } },
  { id: 'h-end2', round: 2, text: 'End Turn.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'h-take', round: 3, text: `Walk onto Violet's capital. Its militia hits an invader for ${CONFIG.militia} when Violet's turn starts, so send a Warden.`, hex: [T(2, -1), T(3, -1)], expect: { kind: 'move', unit: 1, to: T(3, -1) } },
  { id: 'h-end3', round: 3, text: 'End Turn. If your Warden is still on the capital when your next turn starts, you win.', hex: [], expect: { kind: 'endTurn' } },
  { id: 'h-won', round: 4, text: `Capital taken: that is one way to win. The other: hold more lit beacons than Violet after round ${CONFIG.rounds}.`, hex: [T(3, -1)], expect: { kind: 'continue' } },
  { id: 'done', round: 4, text: '', hex: [], expect: { kind: 'done' } },
];

export const SCENARIOS = {
  crossing: { title: 'FIRST CROSSING', steps: TUT_STEPS },
  highwater: { title: 'HIGH WATER', steps: TUT2_STEPS },
};
export const stepsFor = (state) => SCENARIOS[state && state.scenario === 'highwater' ? 'highwater' : 'crossing'].steps;

// The scripted Violet side. Part 1: its Runner makes one move in round 2 and then waits; its Warden never moves.
// Part 2: Violet does nothing.
export function tutorialEnemyActions(state) {
  if (state.scenario === 'highwater') return [];
  if (state.round === 2) {
    const r = state.units.find((u) => u.id === 4);
    if (r && r.pos === T(2, -1)) return [{ t: 'move', unit: 4, to: T(1, 0) }];
  }
  return [];
}
