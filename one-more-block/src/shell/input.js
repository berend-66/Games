// Keyboard, mouse (pointer lock), drag-look and touch controls.
import { CFG } from '../config.js';
import { InputTimeline } from '../core/frameclock.js';

const DEG = Math.PI / 180;

export function makeInput(stage, cb) {
  // Key state is time-stamped: the frame loop applies each edge at the tick it happened on
  // (core/frameclock.js), so jump timing does not depend on the frame rate.
  const keys = new InputTimeline();
  const stamp = (e) => { const n = performance.now(); const t = e && typeof e.timeStamp === 'number' ? e.timeStamp : n; return Math.abs(t - n) < 1000 ? t : n; };
  const look = { dx: 0, dy: 0 };
  const touch = { stickId: null, sx: 0, sy: 0, mx: 0, my: 0, lookId: null, lx: 0, ly: 0, jumpId: null };
  // touchUI: whether the on-screen touch controls are in use. It follows the last real input (a
  // touch turns it on; a mouse pointer or a key turns it off), never the device's touch capability,
  // so a touchscreen laptop with a mouse keeps pointer-lock mouse look (review fix).
  const st = { locked: false, mode: 'menu', sensitivity: 1, invertY: false, touchUI: false };
  let lastTouchAt = -1e9;
  const setTouchUI = (on) => { if (st.touchUI === on) return; st.touchUI = on; if (cb.onTouchUI) cb.onTouchUI(on); };
  const base = document.getElementById('stickBase'), knob = document.getElementById('stickKnob');
  const jumpBtn = document.getElementById('jumpBtn');
  let drag = null;

  st.touchUI = matchMedia('(pointer: coarse)').matches;      // a phone or tablet starts with them on

  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT')) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) setTouchUI(false);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) { if (!keys.has(e.code)) keys.push(stamp(e), e.code, true); return; }
    keys.push(stamp(e), e.code, true);
    switch (e.code) {
      case 'KeyR': cb.onRestart && cb.onRestart(); break;
      case 'Escape': case 'KeyP': cb.onPause && cb.onPause(e.code); break;
      case 'KeyM': cb.onMute && cb.onMute(); break;
      case 'KeyQ': cb.onQuality && cb.onQuality(); break;
      case 'KeyG': cb.onGhost && cb.onGhost(); break;
      case 'KeyH': cb.onHelp && cb.onHelp(); break;
    }
  });
  addEventListener('keyup', (e) => keys.push(stamp(e), e.code, false));
  addEventListener('blur', () => keys.clear());

  const canvasEl = () => stage.querySelector('canvas');
  const lock = () => {
    const c = canvasEl();
    try { const p = c && c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* ignore */ }
  };
  // A mouse click on the view always grabs the mouse (the click that follows a tap does not).
  stage.addEventListener('click', () => {
    if (st.mode === 'play' && !st.locked && performance.now() - lastTouchAt > 800) { setTouchUI(false); lock(); }
  });
  // Real mouse movement (not the compatibility events after a tap) switches the touch controls off.
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) setTouchUI(false); });
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') setTouchUI(false); });
  document.addEventListener('pointerlockchange', () => {
    const was = st.locked;
    st.locked = !!document.pointerLockElement;
    if (cb.onLockChange) cb.onLockChange(st.locked, was);
  });
  document.addEventListener('mousemove', (e) => {
    if (st.locked && st.mode === 'play') {
      look.dx += e.movementX * CFG.camera.mouseRadPerPx * st.sensitivity;
      look.dy += e.movementY * CFG.camera.mouseRadPerPx * st.sensitivity * (st.invertY ? -1 : 1);
    }
  });
  // Drag-to-look with the mouse in build mode (and on the title, nothing).
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    if (st.mode === 'build') { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture && stage.setPointerCapture(e.pointerId); }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerType === 'touch') return;
    look.dx += (e.clientX - drag.x) * 0.005; look.dy += (e.clientY - drag.y) * 0.005;
    drag.x = e.clientX; drag.y = e.clientY;
  });
  addEventListener('pointerup', () => { drag = null; });

  // ---- touch ----
  const tz = document.getElementById('touch');
  const R = 60, DEAD = 10;
  function showStick(on) { base.classList.toggle('hidden', !on); knob.classList.toggle('hidden', !on); }
  const touchTarget = (t) => t.target && t.target.closest && t.target.closest('button');
  function onStart(e) {
    lastTouchAt = performance.now();
    setTouchUI(true);
    let used = false;
    for (const t of e.changedTouches) {
      // Buttons (restart, pause, mute...) get their normal click: no preventDefault for them.
      if (touchTarget(t) && t.target !== jumpBtn && !jumpBtn.contains(t.target)) continue;
      used = true;
      if (t.target === jumpBtn || jumpBtn.contains(t.target)) { touch.jumpId = t.identifier; keys.push(stamp(e), 'TouchJump', true); jumpBtn.classList.add('down'); continue; }
      const left = t.clientX < innerWidth / 2;
      if ((left || st.mode === 'build') && touch.stickId === null && st.mode === 'play') {
        touch.stickId = t.identifier; touch.sx = t.clientX; touch.sy = t.clientY; touch.mx = 0; touch.my = 0;
        base.style.left = t.clientX + 'px'; base.style.top = t.clientY + 'px';
        knob.style.left = t.clientX + 'px'; knob.style.top = t.clientY + 'px'; showStick(true);
      } else if (touch.lookId === null) { touch.lookId = t.identifier; touch.lx = t.clientX; touch.ly = t.clientY; }
    }
    if (used && (st.mode === 'play' || st.mode === 'build')) e.preventDefault();
  }
  function onMove(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === touch.stickId) {
        let dx = t.clientX - touch.sx, dy = t.clientY - touch.sy; const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        touch.mx = dx; touch.my = dy;
        knob.style.left = touch.sx + dx + 'px'; knob.style.top = touch.sy + dy + 'px';
      } else if (t.identifier === touch.lookId) {
        const k = CFG.camera.touchDegPerPx * DEG * st.sensitivity;
        look.dx += (t.clientX - touch.lx) * k; look.dy += (t.clientY - touch.ly) * k * (st.invertY ? -1 : 1);
        touch.lx = t.clientX; touch.ly = t.clientY;
      }
    }
    if (st.mode === 'play' || st.mode === 'build') e.preventDefault();
  }
  function onEnd(e) {
    lastTouchAt = performance.now();
    for (const t of e.changedTouches) {
      if (t.identifier === touch.stickId) { touch.stickId = null; touch.mx = touch.my = 0; showStick(false); }
      if (t.identifier === touch.lookId) touch.lookId = null;
      if (t.identifier === touch.jumpId) { touch.jumpId = null; keys.push(stamp(e), 'TouchJump', false); jumpBtn.classList.remove('down'); }
    }
  }
  for (const el of [tz, stage]) {
    el.addEventListener('touchstart', onStart, { passive: false });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd); el.addEventListener('touchcancel', onEnd);
  }

  return {
    st,
    // Movement intent in camera space: f (forward), r (right), each -1..1; sprint; jump held.
    move() {
      let f = 0, r = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
      let sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      let jump = keys.has('Space') || keys.has('TouchJump');
      if (touch.stickId !== null) {
        const d = Math.hypot(touch.mx, touch.my);
        if (d > DEAD) { f = -touch.my / R; r = touch.mx / R; if (d / R > 0.85) sprint = true; }
      }
      return { f, r, sprint, jump };
    },
    // Apply key edges up to wall time tMs (ms, performance.now() time base); flush() applies all.
    advanceTo(tMs) { keys.advanceTo(tMs); },
    flush() { keys.flush(); },
    takeLook() { const o = { dx: look.dx, dy: look.dy }; look.dx = 0; look.dy = 0; return o; },
    setMode(m) {
      st.mode = m;
      if (m !== 'play' && st.locked) { try { document.exitPointerLock(); } catch (_) { /* ignore */ } }
      if (m !== 'play') { keys.clear(); touch.stickId = null; touch.jumpId = null; showStick(false); jumpBtn.classList.remove('down'); }
    },
    requestLock() { if (!st.touchUI) lock(); },
    clear() { keys.clear(); look.dx = look.dy = 0; },
  };
}
