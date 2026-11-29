// Every rules number of DESIGN.md section 2, in one frozen object.
const deepFreeze = (o) => { for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]); return Object.freeze(o); };

// Test hook: tests/lib/pool.mjs may set globalThis.__LOWTIDE_CONFIG_OVERRIDE (a partial CONFIG) in a worker thread
// before the rules load, to try rule variants. Nothing in the game sets it.
const merge = (a, b) => { if (!b) return a; for (const k of Object.keys(b)) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] || {}, b[k]) : b[k]; return a; };
export const CONFIG = deepFreeze(merge({
  radius: 6,
  rounds: 24,
  baseCycle: [2, 1, 0, 0, 1, 2, 3, 3], // Mid, Low, Ebb, Ebb, Low, Mid, High, High
  springLevel: 4,
  startShells: 8,
  // Violet (second player) starts with this many extra shells: compensation for moving second (tests/BALANCE.md).
  secondPlayerShells: 5,
  capitalIncome: 2,
  villageIncome: 1,
  bedYield: 3,
  unitCap: 7,
  militia: 2,
  units: {
    runner: { cost: 3, hp: 2, atk: 1, move: 3 },
    warden: { cost: 6, hp: 4, atk: 2, move: 2 }, // 5 in DESIGN 2.4; raised after tests/balance.mjs (all-Warden rush beat Medium 90%)
    skiff: { cost: 3, hp: 4, atk: 1, move: 4 }, // cost 4 / HP 3 in DESIGN 2.4; review pass 2: HP 4 so a Warden no longer one-shots a loaded boat
  },
  buildings: {
    village: { cost: 4, limit: 3 },
    tower: { cost: 5, limit: 5 },
    shipyard: { cost: 2, limit: 1 }, // 5 in DESIGN 2.6, 4 after pass 1; 2 after review pass 2 (tests/BALANCE.md section 7)
  },
  // Review pass 2 rule knobs (0/false = the old rule). See tests/BALANCE.md section 7.
  skiffHighGround: 3, // review pass 2 (was 0): a land unit gets +1 high ground against a Skiff only from this height up
  heal: 0, // HP regained at turn start by a unit on its own capital or own Stilt Tower
  catchUpIncome: 0, // extra capital income while you hold fewer lit beacons than the opponent
  readyOnCapital: false, // a unit recruited on the capital hex itself may act at once
  recruitAtTower: false, // Runners and Wardens may also be recruited on and next to your own Stilt Towers
  territoryCapital: 2,
  territoryTower: 1,
  tideNames: ['Ebb', 'Low', 'Mid', 'High', 'Spring'],
  elevNames: ['Deep', 'Flats', 'Shore', 'Meadow', 'Hill', 'Crag'],
  players: ['Coral', 'Violet'],
}, globalThis.__LOWTIDE_CONFIG_OVERRIDE));

export const UNIT_TYPES = ['runner', 'warden', 'skiff'];
