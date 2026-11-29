// Runs playMatch jobs on worker threads (one per CPU by default). runJobs(jobs, { threads, onProgress }) -> results[]
// in job order. Each job is the argument object of playMatch (policies must be names, not objects).
// config (or the env var LT_CONFIG, JSON) is a partial CONFIG override applied inside every worker (rule experiments).
import { Worker } from 'node:worker_threads';
import os from 'node:os';

const WORKER = new URL('./simworker.mjs', import.meta.url);

export function runJobs(jobs, { threads = +(process.env.THREADS || os.cpus().length), onProgress, config = process.env.LT_CONFIG ? JSON.parse(process.env.LT_CONFIG) : null } = {}) {
  return new Promise((resolve, reject) => {
    const results = new Array(jobs.length);
    let next = 0, done = 0, failed = null;
    const n = Math.max(1, Math.min(threads, jobs.length));
    if (!jobs.length) { resolve(results); return; }
    const workers = [];
    const feed = (w) => {
      if (failed) return;
      if (next >= jobs.length) { w.terminate(); return; }
      const k = next++;
      w.postMessage({ k, job: jobs[k] });
    };
    for (let i = 0; i < n; i++) {
      const w = new Worker(WORKER, { workerData: { config } });
      workers.push(w);
      w.on('message', ({ k, result, error }) => {
        if (error) { results[k] = { error, job: jobs[k] }; } else results[k] = result;
        done++;
        if (onProgress) onProgress(done, jobs.length, results[k]);
        if (done === jobs.length) { for (const x of workers) x.terminate(); resolve(results); return; }
        feed(w);
      });
      w.on('error', (e) => { failed = e; for (const x of workers) x.terminate(); reject(e); });
      feed(w);
    }
  });
}

export function progressPrinter(label) {
  const t0 = Date.now(); let last = 0;
  return (d, n) => {
    const t = Date.now();
    if (t - last > 15000 || d === n) { last = t; process.stderr.write(`[${label}] ${d}/${n} games, ${((t - t0) / 1000).toFixed(0)} s\n`); }
  };
}
