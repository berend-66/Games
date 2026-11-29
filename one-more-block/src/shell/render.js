// Renderer, scene, quality settings and camera feel (bob, landing dip, sprint FOV kick).
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';
import { makeSky, makeStars, sunDirection, fogColor } from './sky.js';
import { makeDunes } from './dunes.js';
import { makeMonoliths, makeBuildGhost } from './monoliths.js';
import { makeNeedle, makeGhost, makeMarker } from './needle.js';

const CAM = CFG.camera;
// Colours are authored directly (no tone mapping, no colour-space conversion).
THREE.ColorManagement.enabled = false;

export function makeView(stage, isTouch) {
  const shared = {
    sunDir: { value: sunDirection(0) }, fogColor: { value: fogColor(0) }, dusk: { value: 0 }, halo: { value: 1 }, seamW: { value: 1 },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM.fov, 1, CAM.near, CAM.far);
  camera.rotation.order = 'YXZ';
  const sky = makeSky();
  const monoliths = makeMonoliths(shared);
  const needle = makeNeedle();
  const ghost = makeGhost();
  const marker = makeMarker();
  const buildGhost = makeBuildGhost(shared);
  scene.add(sky.mesh, monoliths.mesh, monoliths.outlines, needle.mesh, ghost.mesh, marker, buildGhost.mesh);
  let stars = null, dunes = null, renderer = null, quality = null, aa = null;
  // Render scale (1 = full resolution). The frame-rate watcher in main.js lowers it step by step on
  // High when frames come too slowly (a GPU that cannot fill 2x DPR with MSAA), before it falls back
  // to Low, and raises it again after a long run of good frames. It only multiplies the pixel ratio,
  // so the picture is the same, just less sharp.
  let scale = 1;

  // The renderer (and its canvas) is created ONCE. Switching quality never replaces the canvas:
  // replacing it released pointer lock, which paused the game, and leaked a WebGL context per
  // switch (review fix). MSAA is fixed at creation from the first quality used; Low then saves
  // work through pixel ratio, wider seams, no seam halo and lighter dunes and stars.
  function buildRenderer(antialias) {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ antialias, powerPreference: 'high-performance', alpha: false });
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setClearColor(0x140c33, 1);
    renderer.domElement.setAttribute('aria-label', 'One More Block game view');
    stage.appendChild(renderer.domElement);
    aa = antialias;
  }

  // maxPixelRatio (optional): start the new quality at no more than this pixel ratio. The automatic
  // fallback to Low passes the pixel ratio High had come down to, so the switch never draws MORE
  // pixels than before (Low on a 1x desktop screen is a pixel ratio of 1).
  function setQuality(q, maxPixelRatio) {
    const high = q === 'high';
    if (quality === q) return;
    quality = q; scale = 1;
    if (maxPixelRatio) scale = Math.max(minScale(), Math.min(1, maxPixelRatio / fullPixelRatio()));
    if (!renderer) buildRenderer(high);
    if (stars) { scene.remove(stars.mesh); stars.dispose(); }
    if (dunes) { scene.remove(dunes.mesh); dunes.dispose(); }
    stars = makeStars(high); dunes = makeDunes(high, shared);
    scene.add(stars.mesh, dunes.mesh);
    shared.halo.value = high ? 1 : 0;
    shared.seamW.value = high ? 1 : 1.6;            // no MSAA on Low: wider seams stay continuous
    resize();
  }

  function fullPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    return quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1) * (isTouch ? 0.75 : 1);
  }
  function pixelRatio() { return fullPixelRatio() * scale; }
  // The lowest scale the watcher may use. On a dense screen it stops at a pixel ratio of 1 (what Low
  // uses there); on a 1x screen it may go down to 0.75 (as Low on a phone), so a slow 1x laptop gets
  // fewer pixels before it loses any of the art. A quality already below the floor (Low on a phone,
  // 0.75) is left at its own pixel ratio (scale 1).
  function minScale() {
    const floor = (window.devicePixelRatio || 1) > 1 ? 1 : 0.75;
    return Math.min(1, floor / fullPixelRatio());
  }
  function setScale(k) {
    const v = Math.max(minScale(), Math.min(1, k));
    if (Math.abs(v - scale) < 1e-3) return false;
    scale = v; resize(); return true;
  }
  function resize() {
    if (!renderer) return;
    const w = stage.clientWidth || innerWidth, h = stage.clientHeight || innerHeight;
    // The device pixel ratio can change (window dragged to another monitor, browser zoom): keep the
    // scale inside the range that holds for the new one.
    scale = Math.min(1, Math.max(scale, minScale()));
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  // A change of device pixel ratio alone (window moved to another monitor) need not fire 'resize'.
  (function watchPixelRatio() {
    if (!window.matchMedia) return;
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    if (!mq.addEventListener) return;
    const on = () => { mq.removeEventListener('change', on); resize(); watchPixelRatio(); };
    mq.addEventListener('change', on);
  })();

  function setDusk(f) {
    shared.dusk.value = f;
    sunDirection(f, shared.sunDir.value);
    fogColor(f, shared.fogColor.value);
  }

  const tmpPos = new THREE.Vector3();
  return {
    scene, camera, shared, monoliths, needle, ghost, marker, buildGhost,
    get renderer() { return renderer; }, get quality() { return quality; }, get antialias() { return aa; },
    setQuality, setDusk, resize, pixelRatio, setScale, minScale, get scale() { return scale; },
    render(time, beat) {
      camera.getWorldPosition(tmpPos);
      sky.update(shared.dusk.value, tmpPos);
      stars.update(shared.dusk.value, time, tmpPos, pixelRatio());
      needle.update(beat, quality === 'high');
      renderer.render(scene, camera);
    },
    get drawCalls() { return renderer ? renderer.info.render.calls : 0; },
    get triangles() { return renderer ? renderer.info.render.triangles : 0; },
  };
}

// Camera feel. Purely cosmetic, never fed back into the rules.
export class CameraFeel {
  constructor() { this.fov = CAM.fov; this.bobPhase = 0; this.bobAmp = 0; this.dip = 0; this.dipV = 0; this.reduce = false; }
  landed(impactVy) { if (!this.reduce) this.dip = Math.max(this.dip, Math.min(CAM.dipMax, CAM.dipPerSpeed * Math.abs(impactVy))); }
  update(dt, speed, grounded, distMoved) {
    const kick = this.reduce ? 0 : CAM.sprintFovKick * Math.min(1, Math.max(0, (speed - 5) / 2));
    this.fov += (CAM.fov + kick - this.fov) * Math.min(1, CAM.fovEase * dt);
    const target = grounded && speed > 0.5 && !this.reduce ? 1 : 0;
    this.bobAmp += (target - this.bobAmp) * Math.min(1, dt / CAM.bobFade);
    if (grounded) this.bobPhase += distMoved * CAM.bobRadPerMetre;
    // critically damped spring pulling the dip back to zero
    // exact critically damped step: stable for any frame time
    const w = CAM.dipOmega, e = Math.exp(-w * dt), k = this.dipV + w * this.dip;
    this.dip = (this.dip + k * dt) * e;
    this.dipV = (this.dipV - w * k * dt) * e;
    if (this.reduce) { this.dip = 0; this.dipV = 0; }
  }
  offsets() {
    return {
      y: Math.sin(this.bobPhase * 2) * CAM.bobY * this.bobAmp - this.dip,
      x: Math.sin(this.bobPhase) * CAM.bobX * this.bobAmp,
      fov: this.fov,
    };
  }
}
