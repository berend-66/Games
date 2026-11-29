// Storage interfaces (DESIGN.md 8.5). Every method returns a Promise so that a network backend can
// replace the local implementation without touching the game.
//
//   BlockStore  = { list(towerId) -> Promise<PlacedBlock[]>,
//                   append(towerId, block, expectedSeq) -> Promise<{ok:true, seq} | {ok:false, reason:'conflict', blocks}>,
//                   truncate(towerId, keepCount, expectedCount) -> Promise<{ok:true} | {ok:false, reason:'conflict', blocks}> }
//   truncate drops every block after the first keepCount, when re-validation refused one of them
//   (otherwise the stored chain stays longer than the playable one and every later append conflicts).
//   RecordStore = { get(towerId) -> Promise<record|null>, put(towerId, record) -> Promise<void>,
//                   getSettings() -> Promise<object>, putSettings(obj) -> Promise<void> }
//
// The local store additionally keeps device-only caches (generated towers, ghosts). Those are not
// part of the shared interface.

import { CFG } from '../config.js';

const PREFIX = 'omb.v1.';

// Map-backed storage-like object (tests, and the fallback when localStorage is unusable).
export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    key: (i) => Array.from(m.keys())[i] ?? null,
    get length() { return m.size; },
    _map: m,
  };
}

export function makeLocalStore(storageLike, onFail) {
  let st = storageLike;
  let persistent = true;
  const fail = (e) => {
    if (!persistent) return;
    persistent = false;
    const old = st; st = memoryStorage();
    try { // carry over what can still be read
      for (let i = 0; old && i < old.length; i++) { const k = old.key(i); if (k && k.startsWith(PREFIX)) st.setItem(k, old.getItem(k)); }
    } catch (_) { /* ignore */ }
    if (onFail) onFail(e);
  };
  try {
    if (!st) throw new Error('no storage');
    st.setItem(PREFIX + 'probe', '1'); st.removeItem(PREFIX + 'probe');
  } catch (e) { st = null; fail(e); }

  const read = (k) => { try { const v = st.getItem(PREFIX + k); return v == null ? null : JSON.parse(v); } catch (e) { if (e instanceof SyntaxError) return null; fail(e); try { const v = st.getItem(PREFIX + k); return v == null ? null : JSON.parse(v); } catch (_) { return null; } } };
  const readRaw = (k) => { try { return st.getItem(PREFIX + k); } catch (e) { fail(e); return st.getItem(PREFIX + k); } };
  const remove = (k) => { try { st.removeItem(PREFIX + k); } catch (e) { /* ignore */ } };
  // Device-only caches (generated towers, ghosts) are evicted first when storage is full.
  const evictCaches = () => {
    const keys = [];
    try { for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && (k.startsWith(PREFIX + 'tower.') || k.startsWith(PREFIX + 'ghost'))) keys.push(k); } } catch (_) { return 0; }
    for (const k of keys) { try { st.removeItem(k); } catch (_) { /* ignore */ } }
    return keys.length;
  };
  // Essential write (records, settings, placed blocks): on failure (usually the quota) evict the caches
  // and retry once; only then fall back to memory for the rest of the session.
  const write = (k, v) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    try { st.setItem(PREFIX + k, s); return; } catch (e) {
      if (persistent && evictCaches() > 0) { try { st.setItem(PREFIX + k, s); return; } catch (_) { /* fall through */ } }
      fail(e); st.setItem(PREFIX + k, s);
    }
  };
  // Best-effort write for caches: never demotes the store.
  const writeCache = (k, v) => { try { st.setItem(PREFIX + k, typeof v === 'string' ? v : JSON.stringify(v)); return true; } catch (_) { return false; } };
  const readIdx = (k) => { const v = read(k); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; };

  const store = {
    get persistent() { return persistent; },
    // ---- BlockStore ----
    async list(towerId) {
      const arr = read('blocks.' + towerId);
      return Array.isArray(arr) ? arr : [];
    },
    async append(towerId, block, expectedSeq) {
      const arr = Array.isArray(read('blocks.' + towerId)) ? read('blocks.' + towerId) : [];
      if (expectedSeq !== arr.length + 1) return { ok: false, reason: 'conflict', blocks: arr };
      arr.push({ ...block, seq: expectedSeq });
      write('blocks.' + towerId, arr);
      return { ok: true, seq: expectedSeq };
    },
    async truncate(towerId, keepCount, expectedCount) {
      const arr = Array.isArray(read('blocks.' + towerId)) ? read('blocks.' + towerId) : [];
      if (expectedCount != null && arr.length !== expectedCount) return { ok: false, reason: 'conflict', blocks: arr };
      if (arr.length > keepCount) write('blocks.' + towerId, arr.slice(0, Math.max(0, keepCount)));
      return { ok: true };
    },
    // ---- RecordStore ----
    async get(towerId) { return read('record.' + towerId); },
    async put(towerId, record) { write('record.' + towerId, record); },
    async getSettings() { return read('settings') || {}; },
    async putSettings(obj) { write('settings', obj); },
    // ---- device-only caches ----
    getTowerCache(towerId) { return readRaw('tower.' + towerId); },
    // Least-recently-written cache of generated towers (at most CFG.storage.maxTowerCache).
    putTowerCache(towerId, str) {
      const idx = readIdx('towers').filter((t) => t !== towerId);
      idx.push(towerId);
      while (idx.length > CFG.storage.maxTowerCache) remove('tower.' + idx.shift());
      if (!writeCache('tower.' + towerId, str)) {           // full: drop the older caches and retry once
        while (idx.length > 1) remove('tower.' + idx.shift());
        if (!writeCache('tower.' + towerId, str)) idx.pop();
      }
      writeCache('towers', idx);
    },
    async getGhost(towerId) {
      const idx = readIdx('ghosts');
      return idx.includes(towerId) ? read('ghost.' + towerId) : null;
    },
    async putGhost(towerId, ghost) {
      const idx = readIdx('ghosts').filter((t) => t !== towerId);
      idx.push(towerId);
      while (idx.length > CFG.ghost.maxStored) { remove('ghost.' + idx.shift()); }
      if (!writeCache('ghost.' + towerId, ghost)) idx.pop();
      writeCache('ghosts', idx);
    },
    clear() {
      try {
        const keys = [];
        for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
        for (const k of keys) st.removeItem(k);
      } catch (e) { /* ignore */ }
    },
  };
  return store;
}

// A purely in-memory store with the same interface.
export function MemoryStore() { return makeLocalStore(memoryStorage()); }
