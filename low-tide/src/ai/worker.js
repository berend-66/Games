// Module worker wrapper around chooseTurn.
import { chooseTurn } from './search.js';

self.onmessage = (ev) => {
  const { id, state, profile, budget } = ev.data;
  try {
    const result = chooseTurn(state, profile, budget || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};
