// Worker thread for pool.mjs. workerData.config (optional) is a partial CONFIG override for rule experiments;
// it must be installed before the rules modules load, hence the dynamic import.
import { parentPort, workerData } from 'node:worker_threads';

if (workerData && workerData.config) globalThis.__LOWTIDE_CONFIG_OVERRIDE = workerData.config;
const { playMatch } = await import('./sim.mjs');

parentPort.on('message', ({ k, job }) => {
  try { parentPort.postMessage({ k, result: playMatch(job) }); }
  catch (e) { parentPort.postMessage({ k, error: String(e && e.stack || e) }); }
});
