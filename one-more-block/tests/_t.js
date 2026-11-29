// Tiny test helper: PASS/FAIL lines and a non-zero exit code on failure.
let fails = 0, passes = 0;
export function check(name, cond, detail = '') {
  if (cond) { passes++; console.log('PASS', name, detail); }
  else { fails++; console.log('FAIL', name, detail); }
}
export function near(a, b, tol) { return Math.abs(a - b) <= tol; }
export function done() {
  console.log(`\n${passes} passed, ${fails} failed`);
  if (fails) process.exit(1);
}
