import { C } from './constants.js';
// Score at dawn (and the smaller score of a lost night). Medals are fixed score targets.
export function scoreOf(S) {
  const K = C.score;
  const pacts = S.pacts.length + (S.ghostPact ? 1 : 0);
  const disc = S.discoveries.length;
  const lines = [];
  const won = S.phase === 'won';
  if (won) lines.push({ label: 'Oil left', n: S.oil, pts: K.oil * S.oil });
  lines.push({ label: 'Pacts held', n: pacts, pts: K.pact * pacts });
  lines.push({ label: 'Discoveries', n: disc, pts: K.discovery * disc });
  if (won) {
    lines.push({ label: 'Reached dawn', n: 1, pts: K.dawn });
    if (S.darkBanished) lines.push({ label: 'Banished the Long Dark', n: 1, pts: K.banishDark });
    if (S.mercy > 0) lines.push({ label: 'Unused mercies', n: S.mercy, pts: K.mercy * S.mercy });
    if (S.everPacted === false) lines.push({ label: 'Walked alone all night', n: 1, pts: C.aloneBonus });
    const T = C.tiers[(S.tier | 0)] || C.tiers[0];
    if (T.bonus) lines.push({ label: T.name, n: 1, pts: T.bonus });
  }
  return { total: lines.reduce((a, l) => a + l.pts, 0), lines };
}
// 0 none, 1 bronze, 2 silver, 3 gold. Only a night that reached dawn earns one.
export function medalOf(total, won = true) {
  if (!won) return 0;
  let m = 0;
  for (const t of C.medals) if (total >= t) m++;
  return m;
}
export const MEDAL_NAMES = ['', 'Bronze', 'Silver', 'Gold'];
