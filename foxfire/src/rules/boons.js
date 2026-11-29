export const BOONS = [
  { id: 'wick', name: 'Wide Wick', cost: 6, text: 'Flare +1.' },
  { id: 'reservoir', name: 'Deep Reservoir', cost: 5, text: 'Capacity +8.' },
  { id: 'boots', name: 'Soft Boots', cost: 5, text: 'Slip +15%.' },
  { id: 'charm', name: 'Ember Charm', cost: 4, text: 'Banish rewards +2.' },
  { id: 'salt', name: 'Salt Ring', cost: 6, text: 'The first drain in every standoff is cancelled.' },
  { id: 'seed', name: 'Ember Seed', cost: 8, text: '+1 Firefly Mercy.' },
  { id: 'glass', name: 'Clear Glass', cost: 8, text: 'Bright burns 1 less.' },
  { id: 'flask', name: "Pilgrim's Flask", cost: 5, text: 'Wells and Rest give 3 more.' },
  { id: 'lens', name: 'Moon Lens', cost: 5, text: 'Gather foxfire at Steady too.' },
  { id: 'bell', name: 'Spirit Bell', cost: 4, text: 'Commune offers 3 spirits instead of 2.' },
];
export const BOON = Object.fromEntries(BOONS.map((b) => [b.id, b]));
export const BOON_IDS = BOONS.map((b) => b.id);
