import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// What everything solid is made of: flat faces, plain colours, no textures.
// The game's flat map is laid on the ground here: its x stays x, its y becomes z, and up is y.
// A ship is built lying along x, bow toward +x and starboard toward +z, with the water at y = 0.

const materials = new Map<string, THREE.MeshLambertMaterial>();

/** The one material of a colour. */
export function paint(colour: string): THREE.MeshLambertMaterial {
  let m = materials.get(colour);
  if (!m) materials.set(colour, (m = new THREE.MeshLambertMaterial({ color: colour, flatShading: true, side: THREE.DoubleSide })));
  return m;
}

/** Things that shine at night: windows, lanterns. How brightly is set by the time of day. */
export const GLOW = new THREE.MeshLambertMaterial({ color: '#f5e2ae', emissive: '#ffc45e', emissiveIntensity: 0 });

/** Put a shape into a group at a place, casting and taking shadows. */
export function add(to: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(shape, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  to.add(m);
  return m;
}

/** A box standing on `y`, by how long, high and wide it is. */
export function box(to: THREE.Object3D, colour: string, length: number, high: number, wide: number, x: number, y: number, z: number): THREE.Mesh {
  return add(to, new THREE.BoxGeometry(length, high, wide), paint(colour), x, y + high / 2, z);
}

/** An upright post or tower standing on `y`, `r0` round at its foot and `r1` at its top. */
export function post(to: THREE.Object3D, colour: string, r0: number, r1: number, high: number, x: number, y: number, z: number, sides = 8): THREE.Mesh {
  return add(to, new THREE.CylinderGeometry(r1, r0, high, sides), paint(colour), x, y + high / 2, z);
}

type Point = [number, number, number];

/** Faces gathered one at a time, each with its own colour, and made into a single mesh. */
export class Faces {
  private at: number[] = [];
  private colours: number[] = [];

  tri(a: Point, b: Point, c: Point, colour: THREE.Color): void {
    this.at.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colours.push(colour.r, colour.g, colour.b);
  }

  quad(a: Point, b: Point, c: Point, d: Point, colour: THREE.Color): void {
    this.tri(a, b, c, colour);
    this.tri(a, c, d, colour);
  }

  /** `lit` is how much of its own colour shows without any light on it: some for cloth, which light comes through. */
  mesh(lit = 0): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    g.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    if (lit > 0) material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * ${lit.toFixed(2)} * (0.25 + ambientLightColor.g);\n#include <opaque_fragment>`); };
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

/** Numbers from 0 to 1 that look random and are the same every time. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How brightly whatever glows is glowing: 0 by day. Shared by every solid thing. */
export const NIGHT = { value: 0 };

/** What everything solid in the game is drawn with: each corner carries its own colour, and how much it glows at night. */
export const SOLID = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
SOLID.onBeforeCompile = (s) => {
  s.uniforms.night = NIGHT;
  s.vertexShader = `attribute float glow; varying float vGlow;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')}`;
  s.fragmentShader = `uniform float night; varying float vGlow;\n${s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += vec3(1.0, 0.77, 0.37) * vGlow * night;\n#include <opaque_fragment>')}`;
};

/** What can be seen through: smoke, and rings on the water. `fade` is how solid each one is. */
export const SOFT = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
SOFT.onBeforeCompile = (s) => {
  s.vertexShader = `attribute float fade; varying float vFade;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = fade;')}`;
  s.fragmentShader = `varying float vFade;\n${s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade;')}`;
};

/** Pieces put together into one shape, to be drawn with SOLID. Each keeps the colour it was painted. */
export function join(pieces: THREE.Mesh[], within: THREE.Object3D): THREE.BufferGeometry {
  within.updateMatrixWorld(true);
  const back = within.matrixWorld.clone().invert();
  const all = pieces.map((m) => {
    const from = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    from.applyMatrix4(back.clone().multiply(m.matrixWorld));
    const n = from.attributes.position.count;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', from.attributes.position);
    from.computeVertexNormals();
    g.setAttribute('normal', from.attributes.normal);
    const c = (m.material as THREE.MeshLambertMaterial).color;
    g.setAttribute('color', from.attributes.color ?? new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(new Float32Array(n).fill(m.material === GLOW ? 1 : 0), 1));
    return g;
  });
  return mergeGeometries(all)!;
}

/** The meshes in a group, and in the groups in it, but for those `skip` says to pass over with all they hold. */
export function meshesIn(o: THREE.Object3D, skip: (o: THREE.Object3D) => boolean = () => false): THREE.Mesh[] {
  if (skip(o)) return [];
  return [...((o as THREE.Mesh).isMesh ? [o as THREE.Mesh] : []), ...o.children.flatMap((c) => meshesIn(c, skip))];
}

/** One plain shape, white, to be tinted when it is put down. */
export function plain(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.Group();
  add(g, shape, paint('#ffffff'), 0, 0, 0);
  return join(meshesIn(g), g);
}
