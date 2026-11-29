// The heavy, DOM-free work behind the shell: re-validating stored blocks, validating a block in
// build mode (with a "nearest valid spot" suggestion) and placing one with a full re-proof.
// Runs in the generator worker (src/shell/gen-worker.js); the shell calls handle() directly when
// workers are unavailable. Towers travel as JSON (towerToFullJSON) and are kept per tower id.

import { towerFromJSON, towerToFullJSON } from './generator.js';
import { appendPlaced, validatePlacement, suggestPlacement, pushPlaced, reprove, toStored, sanitizeName } from './placement.js';

const towers = new Map();

export const PLACE_FAILED = 'The tower cannot be climbed with it - try another spot.';

function towerFor(msg) {
  const t = towers.get(msg.id);
  if (!t || t.placedCount !== msg.placedCount) return null;
  return t;
}

export function handle(msg) {
  switch (msg.type) {
    case 'set': {                                     // adopt an already validated tower
      towers.set(msg.id, towerFromJSON(msg.json));
      return { ok: true };
    }
    case 'load': {                                    // base tower JSON + untrusted stored blocks
      const tower = towerFromJSON(msg.json);
      const res = appendPlaced(tower, msg.stored || []);
      towers.set(msg.id, tower);
      return {
        json: towerToFullJSON(tower), accepted: res.accepted.length,
        dropped: res.dropped.map((d) => ({ seq: d.block && d.block.seq, reason: d.reason })),
      };
    }
    case 'validate': {
      const tower = towerFor(msg);
      if (!tower) return { stale: true };
      const r = validatePlacement(tower, msg.params, msg.name);
      const out = { ok: r.ok, code: r.code, message: r.message, windowMs: r.windowMs };
      if (!r.ok && msg.suggest && !['name', 'limit', 'range'].includes(r.code)) out.suggestion = suggestPlacement(tower, msg.params, r.code);
      return out;
    }
    case 'place': {                                   // validate, then prove the whole tower on a copy
      const tower = towerFor(msg);
      if (!tower) return { ok: false, stale: true, message: 'The tower changed - place your block again.' };
      const r = validatePlacement(tower, msg.params, msg.name);
      if (!r.ok) return { ok: false, code: r.code, message: r.message };
      const author = sanitizeName(msg.name);
      const copy = towerFromJSON(towerToFullJSON(tower));
      pushPlaced(copy, r.block, r.sol, author, msg.seq);
      reprove(copy);
      if (copy.placedCount !== tower.placedCount + 1) return { ok: false, code: 'runner', message: PLACE_FAILED };
      towers.set(msg.id, copy);
      return { ok: true, windowMs: r.windowMs, json: towerToFullJSON(copy), stored: toStored(r.block, msg.seq, author, msg.placedAt) };
    }
    default: throw new Error('unknown message ' + msg.type);
  }
}
