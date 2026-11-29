// node tests/test-storage.js
import { check, done } from './_t.js';
import { makeLocalStore, memoryStorage } from '../src/core/storage.js';
import { encodeGhost, decodeGhost, GhostRecorder, sampleGhost } from '../src/core/ghost.js';

const st = makeLocalStore(memoryStorage());
const blk = { v: 1, kind: 'still', x: 1, y: 2, z: 3, hx: 1, hz: 1, yaw: 0, depth: 1.4, author: 'ann', placedAt: '2026-01-01' };
const r1 = await st.append('t', blk, 1);
const r2 = await st.append('t', { ...blk, author: 'bob' }, 2);
const list = await st.list('t');
check('append and list round trip', r1.ok && r2.ok && list.length === 2 && list[0].author === 'ann' && list[1].seq === 2);
const stale = await st.append('t', blk, 2);
check('a stale expectedSeq is a conflict that returns the current list', !stale.ok && stale.reason === 'conflict' && stale.blocks.length === 2);
await st.put('t', { bestScore: 5 });
check('records round trip', (await st.get('t')).bestScore === 5 && (await st.get('nope')) === null);
await st.putSettings({ muted: true });
check('settings round trip', (await st.getSettings()).muted === true);

// A storage that throws on every access falls back to memory.
let failed = 0;
const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); }, key() { return null; }, length: 0 };
const fb = makeLocalStore(broken, () => failed++);
await fb.append('x', blk, 1);
check('a throwing storage falls back to memory', failed === 1 && !fb.persistent && (await fb.list('x')).length === 1);

// Storage that fails only when full: writes still succeed in memory afterwards.
let n = 0; const backing = memoryStorage();
const flaky = { getItem: (k) => backing.getItem(k), setItem: (k, v) => { if (++n > 3) throw new Error('quota'); backing.setItem(k, v); }, removeItem: (k) => backing.removeItem(k), key: (i) => backing.key(i), get length() { return backing.length; } };
const fl = makeLocalStore(flaky, () => failed++);
await fl.append('y', blk, 1); await fl.append('y', blk, 2); await fl.append('y', blk, 3);
check('quota errors keep data in memory', (await fl.list('y')).length === 3 && !fl.persistent);

// Ghosts: at most 4 kept, the oldest evicted.
for (const id of ['a', 'b', 'c', 'd', 'e']) await st.putGhost(id, { every: 6, data: 'AAAA' });
check('at most 4 ghosts are kept', (await st.getGhost('a')) === null && (await st.getGhost('e')) !== null);

const rec = new GhostRecorder();
for (let t = 0; t <= 600; t++) rec.record(t, t * 0.01, 6 + t * 0.001, -t * 0.02, 0.5);
const g = decodeGhost(encodeGhost(rec));
const p = sampleGhost(g, 300);
check('ghost encode/decode round trip', g.count === 101 && Math.abs(p.x - 3) < 0.011 && Math.abs(p.z + 6) < 0.011 && Math.abs(p.yaw - 0.5) < 0.001);
// Review fix: a storage with a character quota. Tower caches must never demote the store, they are
// evicted (LRU) instead, and essential writes evict caches before giving up.
function quotaStorage(limit) {
  const m = new Map(); const size = () => { let n = 0; for (const [k, v] of m) n += k.length + v.length; return n; };
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => { m.delete(k); }, key: (i) => Array.from(m.keys())[i] ?? null, get length() { return m.size; },
    setItem: (k, v) => { const old = m.get(k); m.set(k, String(v)); if (size() > limit) { if (old == null) m.delete(k); else m.set(k, old); throw new Error('QuotaExceededError'); } }, _m: m };
}
{
  let demoted = 0;
  const q = quotaStorage(60000);
  const qs = makeLocalStore(q, () => demoted++);
  const cache = 'x'.repeat(21600);
  for (let i = 0; i < 6; i++) qs.putTowerCache('seed-' + i, cache);
  check('tower cache writes over the quota never demote the store', qs.persistent && demoted === 0);
  await qs.put('seed-1', { bestHeight: 5 });
  await qs.append('seed-1', blk, 1);
  check('records and blocks still reach the real storage after the cache filled it',
    q.getItem('omb.v1.record.seed-1') !== null && q.getItem('omb.v1.blocks.seed-1') !== null && qs.persistent);
  await qs.put('big', { pad: 'y'.repeat(30000) });
  check('an essential write that does not fit evicts the caches first and stays persistent', qs.persistent && q.getItem('omb.v1.record.big') !== null && demoted === 0);
  const lru = makeLocalStore(memoryStorage());
  for (let i = 0; i < 12; i++) lru.putTowerCache('t' + i, 'abc');
  check('at most 8 tower caches are kept, oldest evicted', lru.getTowerCache('t3') === null && lru.getTowerCache('t4') === 'abc' && lru.getTowerCache('t11') === 'abc');
}
{ // truncate: the stored chain follows the re-validated one
  const ts = makeLocalStore(memoryStorage());
  for (let i = 1; i <= 3; i++) await ts.append('t', { ...blk, author: 'p' + i }, i);
  const c = await ts.truncate('t', 1, 2);
  check('truncate with a stale expected count is a conflict', !c.ok && c.reason === 'conflict');
  const r = await ts.truncate('t', 1, 3);
  check('truncate keeps the valid prefix', r.ok && (await ts.list('t')).length === 1);
  check('after truncation the next append (seq 2) succeeds', (await ts.append('t', blk, 2)).ok);
}
done();
