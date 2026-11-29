// Dune field: one displaced plane, all shading in the shader.
import * as THREE from '../../vendor/three.module.js';
import { CFG } from '../config.js';

const C = CFG.colors;

export function makeDunes(high, shared) {
  const seg = high ? 192 : 128;             // finer on Low too: the far ridges must not stair-step
  const geo = new THREE.PlaneGeometry(700, 700, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const uniforms = {
    uLit: { value: new THREE.Color(C.duneLit) }, uShadow: { value: new THREE.Color(C.duneShadow) },
    uSunDir: shared.sunDir, uFog: shared.fogColor, uDusk: shared.dusk, uNoise: { value: high ? 1 : 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      uniform float uNoise;
      varying vec3 vWorld; varying vec3 vN;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y) * 2.0 - 1.0;
      }
      float H(vec2 p) {
        float h = 1.1 * sin(0.045 * p.x + 0.6 * sin(0.021 * p.y)) + 0.9 * sin(0.031 * p.y + 1.7);
        h += uNoise * 0.6 * noise(0.08 * p);
        float nearH = clamp(h + 1.5, 0.0, 3.0);          // under the tower: low (the kill plane is 3 m)
        // Far field: tall crescent ridges with sharp crests, so the horizon rolls and the low sun
        // gives long lit and shadowed faces.
        float far = smoothstep(60.0, 200.0, length(p));
        float r1 = 0.5 + 0.5 * sin(0.015 * p.x + 0.8 * sin(0.010 * p.y) + 0.004 * p.y);
        float r2 = 0.5 + 0.5 * sin(0.011 * p.y - 0.6 * sin(0.008 * p.x) + 2.0);
        return nearH + far * (9.0 * r1 * r1 * r1 + 6.0 * r2 * r2);
      }
      void main() {
        vec2 p = position.xz;
        float h = H(p);
        float e = 1.5;
        vec3 n = normalize(vec3(H(p - vec2(e, 0.0)) - H(p + vec2(e, 0.0)), 2.0 * e, H(p - vec2(0.0, e)) - H(p + vec2(0.0, e))));
        vN = n;
        vec4 w = modelMatrix * vec4(p.x, h, p.y, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShadow, uSunDir, uFog; uniform float uDusk;
      varying vec3 vWorld; varying vec3 vN;
      void main() {
        vec3 n = normalize(vN);
        vec3 sd = normalize(uSunDir);
        float l = dot(n, normalize(vec3(sd.x, max(sd.y, 0.02) + 0.18, sd.z)));
        float k = smoothstep(-0.12, 0.42, l);
        vec3 lit = mix(uLit, uLit * vec3(0.55, 0.35, 0.5), smoothstep(0.4, 1.0, uDusk));
        vec3 c = mix(uShadow * mix(0.85, 0.4, uDusk), lit, k);
        float rim = smoothstep(0.78, 0.97, l) * (1.0 - uDusk * 0.8);
        c += vec3(1.0, 0.72, 0.45) * rim * 0.35;
        float d = length(vWorld - cameraPosition);
        float fog = 1.0 - exp(-pow(0.006 * d, 2.0));
        gl_FragColor = vec4(mix(c, uFog, fog), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, dispose() { geo.dispose(); mat.dispose(); } };
}
