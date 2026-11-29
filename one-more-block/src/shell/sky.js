// Sky dome (one cheap gradient shader) and the star field.
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';
import { mulberry32 } from '../core/rng.js';

const col = (h) => new THREE.Color(h);
const C = CFG.colors;

export function sunDirection(f, out = new THREE.Vector3()) {
  const el = THREE.MathUtils.degToRad(9 + (-6 - 9) * f);
  const az = THREE.MathUtils.degToRad(-35);           // sun low in one direction, tower silhouetted against it
  return out.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
}

// Parsed once, on first use (this runs every frame). Not at module load: render.js turns colour
// management off after its imports run, and a colour parsed before that would be converted.
let FOG_DUSK = null, FOG_NIGHT = null;
export function fogColor(f, out = new THREE.Color()) {
  if (!FOG_DUSK) { FOG_DUSK = col(C.fogDusk); FOG_NIGHT = col(C.fogNight); }
  return out.copy(FOG_DUSK).lerp(FOG_NIGHT, Math.min(1, Math.max(0, (f - 0.15) / 0.85)));
}

export function makeSky() {
  const uniforms = {
    uZenith: { value: col(C.zenith) }, uUpper: { value: col(C.upper) }, uMid: { value: col(C.mid) },
    uHorizon: { value: col(C.horizon) }, uSun: { value: col(C.sun) }, uNight: { value: col(C.fogNight) },
    uSunDir: { value: sunDirection(0) }, uDusk: { value: 0 },
  };
  // The dome sits on the far plane (depth 1.0) and is drawn AFTER the opaque blocks and dunes, with
  // the depth test on, so its shader only runs on the pixels nothing else covers (early depth
  // rejection). Drawn first without a depth test it shaded every pixel of the screen and was then
  // painted over. The picture is the same: it is opaque and only fills what is left.
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;                       // always at the far plane
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uUpper, uMid, uHorizon, uSun, uNight, uSunDir;
      uniform float uDusk;
      varying vec3 vDir;
      void main() {
        vec3 v = normalize(vDir);
        float h = max(v.y, 0.0);
        float nightK = smoothstep(0.5, 1.0, uDusk) * 0.8;
        vec3 hor = mix(uHorizon, uNight, nightK);
        vec3 mid = mix(uMid, uNight, nightK);
        vec3 upp = mix(uUpper, uNight, nightK * 0.6);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.12, h));
        c = mix(c, upp, smoothstep(0.12, 0.4, h));
        c = mix(c, uZenith, smoothstep(0.4, 1.0, h));
        float sd = dot(v, normalize(uSunDir));
        // a warm band toward the sun near the horizon
        c += vec3(1.0, 0.45, 0.2) * pow(max(sd, 0.0), 6.0) * 0.35 * (1.0 - smoothstep(0.0, 0.35, h)) * (1.0 - nightK);
        float disc = smoothstep(0.9993, 0.9996, sd);
        float glow = pow(max(sd, 0.0), 24.0) * 0.6;
        c += vec3(1.0, 0.55, 0.25) * glow * (1.0 - nightK * 0.7);
        c = mix(c, uSun, disc);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 16, 12), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;            // last of the opaque objects (the transparent ones come after anyway)
  return {
    mesh,
    update(f, camPos) { uniforms.uDusk.value = f; sunDirection(f, uniforms.uSunDir.value); mesh.position.copy(camPos); },
  };
}

export function makeStars(high) {
  const N = high ? 1500 : 400;
  const R = mulberry32(0x5eed57a7);
  const pos = new Float32Array(N * 3), size = new Float32Array(N), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const y = 0.04 + 0.96 * Math.sqrt(R());          // upper hemisphere, denser toward the zenith
    const a = R() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(a) * r * 800; pos[i * 3 + 1] = y * 800; pos[i * 3 + 2] = Math.sin(a) * r * 800;
    size[i] = 1 + 1.5 * R() * R(); ph[i] = R() * 6.283;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const uniforms = { uDusk: { value: 0 }, uTime: { value: 0 }, uPR: { value: 1 }, uShimmer: { value: high ? 1 : 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aSize; attribute float aPhase;
      uniform float uDusk, uTime, uPR, uShimmer;
      varying float vA;
      void main() {
        vec3 d = normalize(position);
        float tw = 1.0 + uShimmer * 0.1 * sin(uTime * 2.3 + aPhase * 7.0);
        vA = smoothstep(0.15, 0.6, d.y + 0.25 * uDusk) * mix(0.25, 1.0, uDusk) * smoothstep(0.1, 0.45, uDusk + 0.12) * tw;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
        gl_PointSize = aSize * uPR;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.15, length(q)) * vA;
        gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * a, a);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -9;
  return {
    mesh: pts,
    update(f, time, camPos, pr) { uniforms.uDusk.value = f; uniforms.uTime.value = time; uniforms.uPR.value = pr; pts.position.copy(camPos); },
    dispose() { g.dispose(); mat.dispose(); },
  };
}
