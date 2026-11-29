// Structural features of a generated map, used by the fairness study to explain first-player wins.
import * as L from '../../src/rules/index.js';
import { EtaContext } from '../../src/ai/eta.js';

export function mapFeatures(seed) {
  const s = L.createGame({ seed });
  const g = L.gridOf(s), m = s.map, E = new EtaContext(s);
  const [c1, c2] = m.caps, [h1, h2, f1, f2, O] = m.beacons;
  const r0 = s.units.find((u) => u.owner === 0 && u.type === 'runner').pos;
  // ETA (turns) for Coral's starting Runner / Warden from round 1; Violet's are identical by symmetry.
  const run = (t) => E.eta('runner', [t], 1, r0), war = (t) => E.eta('warden', [t], 1, c1);
  const f = {
    seed, shape: m.shape, attempt: m.attempt, spring: s.tide.map((v, i) => (v === 4 ? i + 1 : 0)).filter(Boolean).join('+'),
    dry: [0, 1, 2, 3, 4].map((lv) => L.dryCount(m, lv)),
    runO: run(O), runNearFlank: Math.min(run(f1), run(f2)), runFarFlank: Math.max(run(f1), run(f2)), runHome: run(h1), runEnemyHome: run(h2),
    warO: war(O), warNearFlank: Math.min(war(f1), war(f2)), warEnemyCap: E.eta('warden', [c2], 1, c1), runEnemyCap: E.eta('runner', [c2], 1, r0),
    distO: g.dist(c1, O), flankSkew: Math.abs(g.dist(c1, f1) - g.dist(c2, f1)),
  };
  // centre island size: dry hexes at High (level 3) connected to O
  const seen = new Set([O]); const st = [O];
  while (st.length) { const x = st.pop(); for (const n of g.nb[x]) if (!seen.has(n) && m.elev[n] > 3) { seen.add(n); st.push(n); } }
  f.centreIslandHigh = seen.size;
  // high-ground hexes (elev 4) adjacent to the centre Crag: places a defender of O can be hit from
  f.centreHills = g.nb[O].filter((n) => m.elev[n] === 4).length;
  // shell beds: ETA of the starting runner to the nearest own bed (beds[0,2,4] are Coral's side)
  f.runBed = Math.min(...[0, 2, 4].map((k) => run(m.beds[k])));
  // the first-ebb race: can the starting Runner stand on the centre at the first Ebb (round 3 or 4)?
  f.centreFirstEbb = f.runO <= 3 ? 1 : 0;
  return f;
}
