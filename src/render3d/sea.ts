import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Light } from './sky.ts';

// The sea: flat, dark and calm, as a mirror whose picture is broken into hard-edged pieces.
// three.js draws the scene upside down into a picture (its Reflector), and the shader here
// decides how much of that shows, shifts it about in patches, and lays white flecks on top.

const SHADER = {
  name: 'Sea',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    time: { value: 0 },
    deep: { value: new THREE.Color() },
    haze: { value: new THREE.Color() },
    fleck: { value: new THREE.Color() },
    thick: { value: 0 },
    /** Where the ripples are measured from: somewhere near, since far from it the sums lose their fineness. */
    origin: { value: new THREE.Vector2() },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 mirrored;
    varying vec3 at;
    void main() {
      mirrored = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      at = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time, thick;
    uniform vec3 deep, haze, fleck;
    uniform vec2 origin;
    varying vec4 mirrored;
    varying vec3 at;

    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }

    /** Ripples at one size, 0 to 1. */
    float ripples(vec2 p) { return noise(p + vec2(time * 0.22, time * 0.4)) * 0.65 + noise(p * 2.3 - vec2(time * 0.3, time * 0.1)) * 0.35; }

    void main() {
      vec3 look = cameraPosition - at;
      float far = length(look);
      look /= far;
      vec2 here = at.xz - origin;
      // Ripples double in size each time the distance does, so that they never get too small to see. One size eases into the next.
      float level = log2(1.0 + far * 0.022);
      float size = exp2(floor(level));
      float n = mix(ripples(here * 0.42 / size), ripples(here * 0.21 / size), smoothstep(0.6, 1.0, fract(level)));
      // Cut into a few levels, so that the pieces have hard edges.
      float cut = floor(n * 6.0) / 6.0 - 0.42;
      vec2 uv = mirrored.xy / mirrored.w + vec2(cut * 0.03, cut * 0.085) / (1.0 + far * 0.004);
      vec3 mirror = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;

      // Looked down into, the water is dark; looked along, it is a mirror.
      float shine = 0.16 + 0.74 * pow(1.0 - max(look.y, 0.0), 3.0);
      vec3 colour = mix(deep, mirror, shine);
      colour *= 0.97 + 0.07 * step(0.58, n);

      // Small white flecks, in drifting patches, gone before they are too small to see.
      float patchy = noise(here * 0.02 + time * 0.03);
      float speck = noise(here * vec2(0.45, 0.9) + vec2(time * 0.35, time * 0.1));
      colour = mix(colour, fleck, step(0.945, speck * (0.7 + 0.36 * patchy)) * 0.75 * (1.0 - smoothstep(120.0, 420.0, far)));

      colour = mix(colour, haze, 1.0 - exp(-far * far * thick * thick));
      gl_FragColor = vec4(colour, 1.0);
      #include <colorspace_fragment>
    }`,
};

export class Sea {
  readonly mesh: Reflector;

  constructor(x: number, z: number) {
    this.mesh = new Reflector(new THREE.CircleGeometry(5000, 48), { shader: SHADER, textureWidth: 1024, textureHeight: 1024, clipBias: 0.002 });
    this.mesh.rotation.x = -Math.PI / 2;
    (this.mesh.material as THREE.ShaderMaterial).uniforms.origin.value.set(x, z);
  }

  update(camera: THREE.Camera, light: Light, thick: number, t: number): void {
    this.mesh.position.set(camera.position.x, 0, camera.position.z);
    const u = (this.mesh.material as THREE.ShaderMaterial).uniforms;
    u.time.value = t;
    u.deep.value.copy(light.deep);
    u.haze.value.copy(light.low);
    u.fleck.value.copy(light.cloud);
    u.thick.value = thick;
  }
}

/** The white water a ship leaves: two arms spreading and fading from her stern. */
export class Wake {
  private static readonly POINTS = 70;
  private trail: { x: number; z: number; dx: number; dz: number }[] = [];
  private shape = new THREE.BufferGeometry();
  readonly mesh: THREE.Mesh;

  constructor() {
    const n = Wake.POINTS;
    this.shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
    this.shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4 * 4), 4));
    const faces: number[] = [];
    for (let i = 0; i + 1 < n; i++) for (const k of [0, 2]) faces.push(i * 4 + k, i * 4 + k + 1, i * 4 + k + 5, i * 4 + k, i * 4 + k + 5, i * 4 + k + 4);
    this.shape.setIndex(faces);
    this.mesh = new THREE.Mesh(this.shape, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  clear(): void {
    this.trail.length = 0;
  }

  /** `x, z` is her stern, `dx, dz` the way she points, and `half` half her beam. */
  update(x: number, z: number, dx: number, dz: number, half: number, speed: number, colour: THREE.Color): void {
    const last = this.trail[0];
    if (!last || Math.hypot(last.x - x, last.z - z) > 1.6) this.trail.unshift({ x, z, dx, dz });
    this.trail.length = Math.min(this.trail.length, Wake.POINTS);
    const at = this.shape.attributes.position as THREE.BufferAttribute;
    const tint = this.shape.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < Wake.POINTS; i++) {
      const p = this.trail[Math.min(i, this.trail.length - 1)];
      const out = half * 0.6 + i * 0.16;
      const thick = 0.7 + i * 0.035 + (i % 3) * 0.25;
      const fade = i < this.trail.length ? Math.max(0, 1 - i / Wake.POINTS) ** 1.5 * Math.min(1, speed / 5) * 0.8 : 0;
      [out, out + thick, -out, -out - thick].forEach((o, k) => {
        at.setXYZ(i * 4 + k, p.x - p.dz * o, 0.09, p.z + p.dx * o);
        tint.setXYZW(i * 4 + k, colour.r, colour.g, colour.b, fade);
      });
    }
    at.needsUpdate = tint.needsUpdate = true;
  }
}
