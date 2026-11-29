// The Needle (a beam of light on the tower axis), the ghost of the best run, and the landing marker.
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';

export function makeNeedle() {
  const geo = new THREE.CylinderGeometry(0.12, 0.12, 1, 10, 1, true);
  geo.translate(0, 0.5, 0);
  const uniforms = { uColor: { value: new THREE.Color(CFG.colors.needle) }, uBeat: { value: 0 }, uHeight: { value: 60 }, uBand: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uHeight; varying float vY;
      void main() { vY = position.y * uHeight; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * 1.0, position.y * uHeight, position.z, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uBeat, uHeight, uBand; varying float vY;
      void main() {
        float ph = fract(uBeat);
        float flash = exp(-ph * 9.0) * 0.6;
        float bandY = uBeat * 12.0;                    // a bright band rising 12 m per beat
        float d = mod(bandY - vY, 12.0);
        float band = uBand * smoothstep(0.0, 0.6, d) * (1.0 - smoothstep(0.6, 3.0, d)) * 0.7;
        float a = 0.25 + flash + band;
        a *= 1.0 - smoothstep(uHeight - 12.0, uHeight, vY);
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    setHeight(h) { uniforms.uHeight.value = h; },
    update(beat, high) { uniforms.uBeat.value = beat; uniforms.uBand.value = high ? 1 : 0; },
  };
}

// Ghost: head (a diamond) plus a 12-sample fading trail, all one Points draw call.
export function makeGhost() {
  const N = 13;
  const pos = new Float32Array(N * 3), age = new Float32Array(N);
  for (let i = 0; i < N; i++) age[i] = i / (N - 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
  const uniforms = { uColor: { value: new THREE.Color(CFG.colors.needle) }, uPR: { value: 1 }, uScale: { value: 600 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aAge; uniform float uPR, uScale; varying float vAge;
      void main() {
        vAge = aAge;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float s = aAge < 0.01 ? 0.7 : 0.22 * (1.0 - aAge * 0.7);
        gl_PointSize = clamp(s * uScale / max(-mv.z, 0.5), 2.0, 90.0) * uPR;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vAge;
      void main() {
        vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
        float head = step(vAge, 0.01);
        float d = head > 0.5 ? (q.x + q.y) : length(q);
        float a = (1.0 - smoothstep(0.75, 1.0, d)) * (head > 0.5 ? 0.9 : 0.5 * (1.0 - vAge));
        if (head > 0.5) a *= 0.6 + 0.4 * smoothstep(0.3, 0.9, d);
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.visible = false;
  return {
    mesh: pts,
    // samples: array of up to 13 {x,y,z}, newest first
    set(samples, pr, viewportH) {
      pts.visible = samples.length > 0;
      for (let i = 0; i < N; i++) {
        const s = samples[Math.min(i, samples.length - 1)];
        if (!s) continue;
        pos[i * 3] = s.x; pos[i * 3 + 1] = s.y + 1.0; pos[i * 3 + 2] = s.z;
      }
      g.attributes.position.needsUpdate = true;
      uniforms.uPR.value = pr; uniforms.uScale.value = viewportH * 0.9;
    },
  };
}

// A small ring on the surface below the airborne player.
export function makeMarker() {
  const geo = new THREE.RingGeometry(0.16, 0.24, 24);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: CFG.colors.needle, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
}
