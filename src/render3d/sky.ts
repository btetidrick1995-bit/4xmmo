import * as THREE from 'three';
import { seeded } from './parts.ts';

// The time of day: what colour the sky, the haze, the water and the light are at each hour.
// The haze is always the colour of the sky at the horizon, so that far land melts into it.

interface Hour {
  at: number;
  top: string;
  /** The sky at the horizon, and the haze. */
  low: string;
  sun: string;
  /** How strong the sun or the moon is, and the light from the whole sky. */
  strong: number;
  soft: number;
  /** The water looked straight down into. */
  deep: string;
  cloud: string;
}

const HOURS: Hour[] = [
  { at: 0, top: '#0b1524', low: '#1d3040', sun: '#8fb0d8', strong: 0.5, soft: 0.5, deep: '#07121d', cloud: '#26384a' },
  { at: 4.8, top: '#14263a', low: '#3a4a58', sun: '#8fb0d8', strong: 0.4, soft: 0.6, deep: '#0b1a28', cloud: '#3c4c5c' },
  { at: 6.4, top: '#3d6a8a', low: '#e6a987', sun: '#ffb27a', strong: 1.8, soft: 1.0, deep: '#16303f', cloud: '#f2c6a4' },
  { at: 9, top: '#3f86ae', low: '#b9cdd0', sun: '#fff0d2', strong: 2.7, soft: 1.5, deep: '#17374c', cloud: '#f3eedc' },
  { at: 13, top: '#3a83b0', low: '#a9c4cc', sun: '#fff6e4', strong: 2.9, soft: 1.6, deep: '#16364d', cloud: '#f6f1e0' },
  { at: 17, top: '#3f7a9c', low: '#d8c6a6', sun: '#ffdca4', strong: 2.6, soft: 1.3, deep: '#173143', cloud: '#f7e6c4' },
  { at: 19.2, top: '#40516f', low: '#dd8560', sun: '#ff8d55', strong: 1.7, soft: 0.9, deep: '#152838', cloud: '#e79a74' },
  { at: 20.6, top: '#1a2a42', low: '#54596c', sun: '#8fb0d8', strong: 0.45, soft: 0.6, deep: '#0b1a28', cloud: '#4c5266' },
  { at: 24, top: '#0b1524', low: '#1d3040', sun: '#8fb0d8', strong: 0.5, soft: 0.5, deep: '#07121d', cloud: '#26384a' },
];

export interface Light {
  top: THREE.Color;
  low: THREE.Color;
  sun: THREE.Color;
  deep: THREE.Color;
  cloud: THREE.Color;
  strong: number;
  soft: number;
  /** 0 by day, 1 in the dark. */
  night: number;
  /** The way to the sun, or to the moon at night. */
  toward: THREE.Vector3;
}

/** The light at an hour, eased between the rows on each side of it. */
export function lightAt(hour: number): Light {
  const i = Math.max(0, HOURS.findIndex((h) => h.at > hour) - 1);
  const [a, b] = hour >= 24 ? [HOURS[HOURS.length - 2], HOURS[HOURS.length - 1]] : [HOURS[i], HOURS[i + 1]];
  const t = (Math.min(hour, 24) - a.at) / (b.at - a.at);
  const mix = (k: 'top' | 'low' | 'sun' | 'deep' | 'cloud') => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t);
  const day = hour > 5.5 && hour < 20;
  // The sun rises in the east (+x) and sets in the west; the moon does the same through the night.
  const along = day ? (hour - 5.5) / 14.5 : ((hour + 4) % 24) / 9.5;
  const angle = Math.PI * Math.min(0.94, Math.max(0.06, along));
  return {
    top: mix('top'), low: mix('low'), sun: mix('sun'), deep: mix('deep'), cloud: mix('cloud'),
    strong: a.strong + (b.strong - a.strong) * t,
    soft: a.soft + (b.soft - a.soft) * t,
    night: THREE.MathUtils.clamp(hour > 12 ? (hour - 18.6) / 1.8 : (6.6 - hour) / 1.5, 0, 1),
    toward: new THREE.Vector3(Math.cos(angle), Math.sin(angle) * 0.85, 0.5).normalize(),
  };
}

/** The dome of the sky, its flat angular clouds, the sun or moon, and the stars. It is kept about the camera. */
export class Sky {
  readonly group = new THREE.Group();
  private dome: THREE.ShaderMaterial;
  private bright = new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide });
  private dim = new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide, transparent: true, opacity: 0.6 });
  private disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private stars: THREE.PointsMaterial;
  private clouds = new THREE.Group();

  constructor() {
    this.dome = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 low; varying vec3 way;
        void main() { float h = max(0.0, normalize(way).y); gl_FragColor = vec4(mix(low, top, 1.0 - exp(-h * 5.5)), 1.0);
        #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 16), this.dome);
    dome.renderOrder = -3;
    this.group.add(dome);

    const rnd = seeded(11);
    const starAt: number[] = [];
    for (let i = 0; i < 700; i++) {
      const a = rnd() * Math.PI * 2;
      const h = 0.05 + rnd() * 0.95;
      const r = Math.sqrt(1 - h * h);
      starAt.push(Math.cos(a) * r * 4700, h * 4700, Math.sin(a) * r * 4700);
    }
    this.stars = new THREE.PointsMaterial({ color: '#dfe8f2', size: 2, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false });
    this.group.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(starAt, 3)), this.stars));

    this.disc = new THREE.Mesh(new THREE.CircleGeometry(150, 18), new THREE.MeshBasicMaterial({ fog: false }));
    this.group.add(this.disc);

    // Each cloud is a ragged bright sheet with a dimmer one showing behind it.
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd() * 0.25;
      const h = 0.045 + rnd() ** 2.2 * 0.38;
      const cloud = new THREE.Group();
      const [wide, high] = [380 + rnd() * 620, 60 + rnd() * 130];
      for (const [m, k] of [[this.dim, 1.35], [this.bright, 1]] as const) {
        const edge: THREE.Vector2[] = [];
        for (let n = 0; n < 13; n++) {
          const b = (n / 13) * Math.PI * 2;
          const r = 0.6 + rnd() * 0.45;
          // Flatter underneath than on top.
          edge.push(new THREE.Vector2(Math.cos(b) * wide * 0.5 * k * r, Math.sin(b) * high * k * r * (Math.sin(b) < 0 ? 0.45 : 1)));
        }
        const sheet = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(edge)), m);
        if (k > 1) sheet.position.set(wide * 0.16, high * 0.2, -20);
        cloud.add(sheet);
      }
      cloud.position.set(Math.cos(a) * 4000, h * 4000, Math.sin(a) * 4000);
      cloud.lookAt(0, h * 1500, 0);
      this.clouds.add(cloud);
    }
    this.group.add(this.clouds);
  }

  update(camera: THREE.Camera, light: Light, t: number): void {
    this.group.position.set(camera.position.x, 0, camera.position.z);
    this.dome.uniforms.top.value.copy(light.top);
    this.dome.uniforms.low.value.copy(light.low);
    this.bright.color.copy(light.cloud);
    this.dim.color.copy(light.cloud).lerp(light.top, 0.45);
    this.disc.material.color.copy(light.sun).lerp(new THREE.Color('#ffffff'), 0.5);
    this.disc.position.copy(light.toward).multiplyScalar(4500);
    this.disc.lookAt(this.group.position);
    this.stars.opacity = light.night;
    this.clouds.rotation.y = t * 0.002;
  }
}
