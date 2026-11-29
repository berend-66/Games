// Module worker: generates and proves towers, re-validates stored blocks and validates/places blocks
// (src/core/service.js) off the main thread.
import { generateTowerSteps, towerToJSON } from '../core/generator.js';
import { handle } from '../core/service.js';

self.onmessage = (e) => {
  const { job } = e.data;
  if (e.data.type) {
    try { self.postMessage({ job, result: handle(e.data) }); } catch (err) { self.postMessage({ job, error: String((err && err.message) || err) }); }
    return;
  }
  const { seed, id, sections } = e.data;
  try {
    const it = generateTowerSteps(seed, id, sections ? { sections } : {});
    let last = 0;
    for (;;) {
      const r = it.next();
      if (r.done) { self.postMessage({ job, done: true, json: towerToJSON(r.value) }); return; }
      if (r.value.progress - last >= 0.02 || r.value.progress >= 1) { last = r.value.progress; self.postMessage({ job, progress: r.value.progress }); }
    }
  } catch (err) {
    self.postMessage({ job, error: String((err && err.message) || err) });
  }
};
