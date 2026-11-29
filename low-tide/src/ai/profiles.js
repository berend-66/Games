// Difficulty profiles (DESIGN 4).
export const PROFILES = {
  easy: {
    name: 'easy', label: 'Deckhand', maxDepth: 1, beam: [3], plans: [3], ms: 300,
    noise: 0.05, pickWithin: 1.5, etaMode: 'dist', strand: true, skiffs: true, lastCrossing: false, capitalDefence: false,
    share: 0.15, // shared-pull factor (eval.js); 0.35 for the others. 0.15 brings the Easy mirror to about 51% first-player wins
  },
  medium: {
    name: 'medium', label: 'Mate', maxDepth: 2, beam: [6, 6], plans: [5, 5], ms: 800,
    noise: 0, pickWithin: 0, etaMode: 'tide', strand: true, skiffs: true, lastCrossing: false, capitalDefence: true,
  },
  hard: {
    name: 'hard', label: 'Harbourmaster', maxDepth: 4, beam: [10, 6, 5, 4], plans: [7, 5, 4, 3], ms: 2500, yardValue: 3.6,
    noise: 0, pickWithin: 0, etaMode: 'tide', strand: true, skiffs: true, lastCrossing: true, capitalDefence: true,
  },
};
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
