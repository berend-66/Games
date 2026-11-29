// Runs every Node test file in sequence (not the balance sim, not the browser tests).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
let failed = 0;
for (const f of ['content.test.js', 'mapgen.test.js', 'rules.test.js', 'standoff.test.js', 'determinism.test.js', 'completable.test.js', 'policies.test.js', 'forecast.test.js', 'review.test.js', 'final.test.js', 'fuzz.test.js']) {
  const r = spawnSync(process.execPath, [dir + f], { encoding: 'utf8' });
  const last = (r.stdout.trim().split('\n').pop() || '');
  console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${f}  ${last}`);
  if (r.status !== 0) { failed++; console.log(r.stdout.split('\n').filter((l) => l.startsWith('FAIL')).join('\n')); console.log(r.stderr); }
}
process.exit(failed ? 1 : 0);
