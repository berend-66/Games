// All blocks are one InstancedMesh of a unit box with one shader. Seams are drawn from the local
// position in metres, so they stay 3 cm wide whatever the block's size.
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';
import { pose, phase, isMoving } from '../core/blocks.js';
import { isPlacedCheckpoint } from '../core/scoring.js';

const C = CFG.colors;
const KIND_ID = { still: 0, slider: 1, sinker: 2, breather: 3, rotor: 4, rest: 5 };

const VERT = /* glsl */`
  attribute vec3 aHalf; attribute vec3 aSeam; attribute float aKind; attribute float aGlow; attribute vec4 aExtra;
  varying vec3 vLocal; varying vec3 vHalf; varying vec3 vNL; varying vec3 vWN; varying vec3 vWorld;
  varying vec3 vSeam; varying float vKind; varying float vGlow; varying vec4 vExtra;
  void main() {
    vLocal = position * 2.0 * aHalf; vHalf = aHalf; vNL = normal;
    vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vSeam = aSeam; vKind = aKind; vGlow = aGlow; vExtra = aExtra;
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */`
  uniform vec3 uBody, uTop, uFog, uSunDir, uSeamOverride; uniform float uHalo, uOpacity, uDusk, uOverride, uSeamW;
  varying vec3 vLocal; varying vec3 vHalf; varying vec3 vNL; varying vec3 vWN; varying vec3 vWorld;
  varying vec3 vSeam; varying float vKind; varying float vGlow; varying vec4 vExtra;
  float lineAA(float d, float w) { w *= uSeamW; float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w, w + f, d); }
  void main() {
    vec3 p = vLocal, h = vHalf, n = abs(vNL);
    bool top = vNL.y > 0.5, bottom = vNL.y < -0.5, side = !top && !bottom;
    float under = side ? 1.0 - smoothstep(-h.y, -h.y + 0.4, p.y) : (bottom ? 0.6 : 0.0);
    float dEdge;
    if (n.y > 0.5) dEdge = min(h.x - abs(p.x), h.z - abs(p.z));
    else if (n.x > 0.5) dEdge = min(h.y - abs(p.y), h.z - abs(p.z));
    else dEdge = min(h.y - abs(p.y), h.x - abs(p.x));
    float s = lineAA(dEdge, 0.015);
    float dmin = dEdge;
    if (side) {
      float ring = abs(p.y - (h.y - 0.35));
      s = max(s, lineAA(ring, 0.015)); dmin = min(dmin, ring);
      if (vKind > 1.5 && vKind < 2.5) {             // sinker: horizontal bands every 0.5 m
        float b = abs(fract((h.y - p.y) / 0.5 + 0.5) - 0.5) * 0.5;
        if (h.y - p.y > 0.4) { s = max(s, lineAA(b, 0.012)); dmin = min(dmin, b); }
      } else {                                     // vertical seams every 1.0 m
        float u = n.x > 0.5 ? p.z : p.x;
        float v = abs(fract(u + 0.5) - 0.5);
        if (h.y - p.y > 0.35) { s = max(s, lineAA(v, 0.012) * 0.8); dmin = min(dmin, v); }
      }
    }
    if (top) {
      float inset = abs(dEdge - 0.25);
      s = max(s, lineAA(inset, 0.012) * 0.55);
      if (vKind > 0.5 && vKind < 1.5) {             // slider: a wide bright stripe with arrowheads at both ends
        vec2 ax = normalize(vExtra.xy);
        float along = dot(p.xz, ax), across = abs(dot(p.xz, vec2(-ax.y, ax.x)));
        float reach = abs(ax.x) * h.x + abs(ax.y) * h.z;
        float d = across;
        s = max(s, lineAA(d, 0.08)); dmin = min(dmin, d);
        float tip = abs(abs(along) - (reach - 0.18) + across * 1.1);
        if (abs(along) > reach - 0.75 && across < 0.55) { s = max(s, lineAA(tip, 0.045)); dmin = min(dmin, tip); }
      } else if (vKind > 2.5 && vKind < 3.5) {      // breather core: the always-solid minimum
        vec2 c = vExtra.xy;
        float q = max(abs(p.x) / c.x, abs(p.z) / c.y);
        float d = abs(q - 1.0) * min(c.x, c.y);
        s = max(s, lineAA(d, 0.025)); dmin = min(dmin, d);
        if (q < 1.0) s = max(s, 0.12);
      } else if (vKind > 3.5 && vKind < 4.5) {      // rotor: chevrons at both ends of the plank
        float ax = abs(p.x), az = abs(p.z);
        float d = abs(az - (h.z - 0.55) + ax * 0.9);
        if (ax < h.x - 0.12) { s = max(s, lineAA(d, 0.03)); dmin = min(dmin, d); }
      }
    }
    vec3 seam = mix(vSeam, uSeamOverride, uOverride);
    if (uOverride > 0.5 && top) s = max(s, 0.1);   // build ghost: its top glows a little
    float bright = 0.55 + 0.45 * vGlow;
    float yk = clamp((p.y + h.y) / (2.0 * h.y), 0.0, 1.0);
    vec3 body = top ? uTop : uBody * (0.75 + 0.5 * yk);
    float sunL = max(dot(normalize(vWN), normalize(uSunDir)), 0.0);
    body += vec3(0.32, 0.12, 0.06) * sunL * (1.0 - uDusk * 0.7) * (top ? 0.35 : 0.5);
    vec3 c = mix(body, seam * (1.35 * bright), s);
    c += seam * uHalo * 0.35 * exp(-dmin / 0.05) * bright;
    c = mix(c, uFog * 0.32, under * 0.8);        // the underside fades into the dusk haze
    float dist = length(vWorld - cameraPosition);
    float fog = 1.0 - exp(-pow(0.006 * dist, 2.0));
    c = mix(c, uFog, fog);
    gl_FragColor = vec4(c, uOpacity);
  }`;

const OUTLINE_FRAG = /* glsl */`
  uniform vec3 uFog;
  varying vec3 vLocal; varying vec3 vHalf; varying vec3 vNL; varying vec3 vWorld; varying vec3 vSeam;
  void main() {
    vec3 p = vLocal, h = vHalf, n = abs(vNL);
    if (n.y < 0.5) discard;                        // only the top outline at full size
    float dEdge = min(h.x - abs(p.x), h.z - abs(p.z));
    float f = fwidth(dEdge) + 1e-4;
    float a = 1.0 - smoothstep(0.02, 0.02 + f, dEdge);
    float dash = step(0.5, fract((abs(p.x) + abs(p.z)) * 2.0));
    a *= 0.25 + 0.3 * dash;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vSeam * a, a);
  }`;

function makeMaterial(shared, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBody: { value: new THREE.Color(C.body) }, uTop: { value: new THREE.Color(C.top) },
      uFog: shared.fogColor, uSunDir: shared.sunDir, uDusk: shared.dusk, uHalo: shared.halo,
      uOpacity: { value: opts.opacity ?? 1 }, uSeamOverride: { value: new THREE.Color(C.valid) }, uOverride: { value: opts.override ?? 0 },
      uSeamW: shared.seamW || { value: 1 },
    },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: (opts.opacity ?? 1) < 1, depthWrite: (opts.opacity ?? 1) >= 1,
  });
}

function makeInstanced(count, material) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aHalf', attr(3)); geo.setAttribute('aSeam', attr(3)); geo.setAttribute('aKind', attr(1));
  geo.setAttribute('aGlow', attr(1)); geo.setAttribute('aExtra', attr(4));
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const PA = {}, PB = {};

// Each kind has its own seam tint (repeated on the How to play icons); added blocks are magenta,
// rests and checkpoint blocks amber.
const KIND_SEAM = { slider: C.seamSlider, sinker: C.seamSinker, breather: C.seamBreather, rotor: C.seamRotor };
function seamColor(b) {
  if (b.kind === 'rest' || isPlacedCheckpoint(b)) return new THREE.Color(C.seamRest);
  if (b.role === 'placed') return new THREE.Color(C.seamPlaced);
  return new THREE.Color(KIND_SEAM[b.kind] || C.seamRoute);
}
// Faint dashed outlines where a moving block will be: both ends of a slider's travel, a sinker's
// home (up) top, a breather's full size, a rotor's other orientation. All static.
function outlinePoses(b) {
  const base = { x: b.x, y: b.y + 0.003, z: b.z, hx: b.hx, hz: b.hz, yaw: b.yaw || 0, depth: 0.006 };
  switch (b.kind) {
    case 'slider': return [-0.5, 0.5].map((k) => ({ ...base, x: b.x + b.ax * b.A * k, z: b.z + b.az * b.A * k }));
    case 'sinker': case 'breather': return [base];
    case 'rotor': return [{ ...base, yaw: base.yaw + Math.PI / 2 }];
    default: return [];
  }
}

// Interpolated pose between ticks t-1 and t (alpha in [0,1]).
export function poseAt(b, tick, alpha, out = {}) {
  const a = pose(b, tick - 1, PA), c = pose(b, tick, PB);
  let dy = c.yaw - a.yaw; dy -= Math.PI * Math.round(dy / Math.PI);   // the rotor's half-turn wrap
  out.x = a.x + (c.x - a.x) * alpha; out.y = a.y + (c.y - a.y) * alpha; out.z = a.z + (c.z - a.z) * alpha;
  out.hx = a.hx + (c.hx - a.hx) * alpha; out.hz = a.hz + (c.hz - a.hz) * alpha;
  out.yaw = a.yaw + dy * alpha; out.depth = b.depth;
  return out;
}

function writeInstance(mesh, i, p) {
  V.set(p.x, p.y - p.depth / 2, p.z);
  Q.setFromAxisAngle(UP, -p.yaw);
  Sc.set(2 * p.hx, p.depth, 2 * p.hz);
  M.compose(V, Q, Sc);
  mesh.setMatrixAt(i, M);
  const h = mesh.geometry.attributes.aHalf;
  h.setXYZ(i, p.hx, p.depth / 2, p.hz);
}

export function makeMonoliths(shared, maxCount = 160) {
  const material = makeMaterial(shared);
  const mesh = makeInstanced(maxCount, material);
  const outlineMat = new THREE.ShaderMaterial({
    uniforms: { uFog: shared.fogColor }, vertexShader: VERT, fragmentShader: OUTLINE_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const MAX_OUT = 192;
  const outlines = makeInstanced(MAX_OUT, outlineMat);
  let blocks = [], moving = [];
  const glow = new Float32Array(maxCount), flash = new Float32Array(maxCount);
  const P = {};

  function setTower(tower) {
    blocks = tower ? tower.blocks : [];
    mesh.count = Math.min(blocks.length, maxCount);
    moving = [];
    let nOut = 0;
    const og = outlines.geometry.attributes;
    const g = mesh.geometry.attributes;
    for (let i = 0; i < mesh.count; i++) {
      const b = blocks[i];
      const c = seamColor(b);
      g.aSeam.setXYZ(i, c.r, c.g, c.b);
      g.aKind.setX(i, KIND_ID[b.kind] ?? 0);
      g.aGlow.setX(i, 0);
      if (b.kind === 'slider') {
        // axis in the block's local frame (toLocal rotates by -yaw)
        const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
        g.aExtra.setXYZW(i, b.ax * cy + b.az * sy, -b.ax * sy + b.az * cy, 0, 0);
      } else if (b.kind === 'breather') {
        g.aExtra.setXYZW(i, b.hx * CFG.tower.breatherCore, b.hz * CFG.tower.breatherCore, 0, 0);
      } else g.aExtra.setXYZW(i, 0, 0, 0, 0);
      writeInstance(mesh, i, pose(b, 0, P));
      if (isMoving(b)) moving.push(i);
      glow[i] = 0; flash[i] = 0;
      for (const op of outlinePoses(b)) {
        if (nOut >= MAX_OUT) break;
        og.aSeam.setXYZ(nOut, c.r, c.g, c.b);
        writeInstance(outlines, nOut++, op);
      }
    }
    outlines.count = nOut;
    for (const a of Object.values(g)) if (a.isBufferAttribute) a.needsUpdate = true;
    for (const a of Object.values(og)) if (a.isBufferAttribute) a.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true; outlines.instanceMatrix.needsUpdate = true;
  }

  function landFlash(id) { if (id >= 0 && id < maxCount) flash[id] = 1; }

  // ahead: the id of the block the player jumps to next; its seams pulse on every beat (stronger on
  // the two downbeats of the cycle) so the beat can be seen where the player is looking (review fix).
  function update(tick, alpha, dt, ahead = -1) {
    const g = mesh.geometry.attributes;
    for (const i of moving) {
      const b = blocks[i];
      writeInstance(mesh, i, poseAt(b, tick, alpha, P));
      // Countdown: the seams brighten over the beat before each action, flash on it, then fade.
      const { u } = phase(b, tick);
      const half = b.kind === 'rotor' ? 1 : 0.5, uu = u % half;
      const act = uu < 0.25 ? 1 - uu * 4 : 0;
      const before = (half - uu) * b.P;                    // beats until the next action
      const pre = before < 1 ? 1 - before : 0;
      glow[i] = Math.max(act * 0.9, pre * pre * 0.7);
    }
    const bt = (tick + alpha) / CFG.tick.perBeat, ph = bt - Math.floor(bt);
    const inCycle = ((Math.floor(bt) % 8) + 8) % 8;
    const pulse = Math.pow(1 - ph, 4) * (inCycle === 0 || inCycle === 4 ? 0.85 : 0.5);
    for (let i = 0; i < mesh.count; i++) {
      if (flash[i] > 0) flash[i] = Math.max(0, flash[i] - dt * 2.2);
      g.aGlow.setX(i, Math.min(1, Math.max(glow[i], i === ahead ? pulse : 0) + flash[i]));
    }
    g.aGlow.needsUpdate = true; g.aHalf.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, outlines, setTower, update, landFlash };
}

// The translucent block shown while placing ONE MORE BLOCK.
export function makeBuildGhost(shared) {
  // A darker translucent body with full-brightness additive-looking seams, readable over the dunes.
  const material = makeMaterial(shared, { opacity: 0.78, override: 1 });
  material.uniforms.uBody.value.set('#05060a'); material.uniforms.uTop.value.set('#07080d');
  const mesh = makeInstanced(1, material);
  mesh.renderOrder = 5;
  let block = null;
  const P = {};
  return {
    mesh,
    set(b, valid) {
      block = b;
      mesh.count = b ? 1 : 0;
      if (!b) return;
      material.uniforms.uSeamOverride.value.set(valid === true ? C.valid : valid === false ? C.invalid : '#9af2ff');
      const g = mesh.geometry.attributes;
      g.aKind.setX(0, KIND_ID[b.kind] ?? 0);
      if (b.kind === 'slider') {
        const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
        g.aExtra.setXYZW(0, b.ax * cy + b.az * sy, -b.ax * sy + b.az * cy, 0, 0);
      } else if (b.kind === 'breather') g.aExtra.setXYZW(0, b.hx * CFG.tower.breatherCore, b.hz * CFG.tower.breatherCore, 0, 0);
      g.aGlow.setX(0, 1);
      for (const a of Object.values(g)) if (a.isBufferAttribute) a.needsUpdate = true;
    },
    update(tick, alpha) {
      if (!block) return;
      writeInstance(mesh, 0, poseAt(block, tick, alpha, P));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aHalf.needsUpdate = true;
    },
  };
}
