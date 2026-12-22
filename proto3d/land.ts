import * as THREE from 'three';
import { islandInCell } from '../src/sim/islands.ts';
import type { Island } from '../src/sim/islands.ts';
import { blobRadius } from '../src/sim/shapes.ts';
import { add, Faces, GLOW, paint, post, seeded } from '../src/render3d/parts.ts';

// Land: the game's own islands, whose outlines are all the rules know of, given height here.
// Cliffs rise from the water round most of each shore, low ground opens in places, and trees
// stand on top.

const TAU = Math.PI * 2;
const ROCK = ['#9b9a92', '#8b8b85', '#a8a59a', '#7f807c'];
const GRASS = ['#6d7450', '#5f6a4a', '#7a7a52'];
const SAND = ['#c0b08c', '#b3a380'];
const pick = <T>(from: T[], r: number): T => from[Math.min(from.length - 1, Math.floor(r * from.length))];

/** Every island with its middle within `reach` of a point. */
export function islandsNear(x: number, y: number, reach: number): Island[] {
  const found: Island[] = [];
  const n = Math.ceil(reach / 700) + 1;
  const [cx, cy] = [Math.floor(x / 700), Math.floor(y / 700)];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const isl = islandInCell(cx + i, cy + j);
    if (isl && Math.hypot(isl.x - x, isl.y - y) < reach) found.push(isl);
  }
  return found;
}

/** How high the cliff stands above an island's shore, in a direction from its middle: from almost nothing to about 20 metres. */
function cliff(isl: Island, a: number): number {
  const p = isl.x * 0.013 + isl.y * 0.007;
  const w = Math.sin(a * 2 + p) * 0.5 + Math.sin(a * 3 - p * 2) * 0.35 + Math.sin(a * 7 + p) * 0.15;
  return 2 + 18 * Math.max(0, w * 0.6 + 0.45);
}

/** An island, with its trees, the rocks off its shore and the foam round it. With `lit`, a lighthouse stands on the cliff in that direction. */
export function buildIsland(isl: Island, lit?: number): { group: THREE.Group; beam: THREE.Object3D | null } {
  const rnd = seeded(Math.round(isl.x * 7 + isl.y * 13));
  const g = new THREE.Group();
  g.position.set(isl.x, 0, isl.y);
  const f = new Faces();
  const N = 84;

  // Rings from below the water in to the middle: how far in from the shore, as metres and then as a part of the way.
  type P = [number, number, number];
  const rings: P[][] = [];
  const RINGS = 9;
  for (let k = 0; k < RINGS; k++) {
    const ring: P[] = [];
    // Toward the middle several neighbours share one point, so that the faces there are not slivers.
    const share = [1, 1, 1, 1, 1, 2, 4, 12, N][k];
    for (let i = 0; i < N; i++) {
      if (i % share) { ring.push(ring[i - 1]); continue; }
      const a = ((i + (k % 2) * 0.5 + (rnd() - 0.5) * 0.5) / N) * TAU;
      const edge = blobRadius(isl, a);
      const h = cliff(isl, a);
      const low = h < 5;
      const [inward, up] = [
        [-7, -5], [0, -0.3], [low ? 9 : 1.5 + rnd() * 2.5, low ? 1.2 : h * (0.45 + rnd() * 0.2)], [low ? 17 : 4 + rnd() * 4, low ? 2.4 : h * (0.92 + rnd() * 0.14)],
        [24, h + 1], [edge * 0.35, h * 0.9 + 4], [edge * 0.55, h * 0.6 + 9], [edge * 0.78, h * 0.3 + 13], [edge, 17],
      ][k];
      const r = Math.max(0, edge - inward);
      const rough = k > 3 && k < 8 ? (rnd() - 0.5) * 3 : 0;
      ring.push([Math.cos(a) * r, up + rough, Math.sin(a) * r]);
    }
    rings.push(ring);
  }
  const grown: P[] = [];
  const face = (a: P, b: P, c: P) => {
    if (a === b || b === c || a === c) return;
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    const flat = Math.abs(u.y);
    const mid: P = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    f.tri(a, b, c, new THREE.Color(pick(flat < 0.72 ? ROCK : mid[1] < 3 ? SAND : GRASS, rnd())));
    if (flat > 0.8 && mid[1] > 4) grown.push(mid);
  };
  for (let k = 0; k + 1 < RINGS; k++) for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    face(rings[k][i], rings[k][j], rings[k + 1][i]);
    face(rings[k][j], rings[k + 1][j], rings[k + 1][i]);
  }
  g.add(f.mesh());

  trees(g, grown, isl, rnd);

  // Boulders standing in the water off the shore, darker and bluer than the cliffs.
  for (let n = 0; n < 11; n++) {
    const a = rnd() * TAU;
    const r = blobRadius(isl, a) + 7 + rnd() * 38;
    const size = 2 + rnd() * 5;
    const rock = add(g, new THREE.DodecahedronGeometry(size), paint(pick(['#6f6a78', '#7c7682', '#625f6c'], rnd())), Math.cos(a) * r, -size * 0.1, Math.sin(a) * r);
    rock.scale.set(1.2 + rnd() * 0.8, 0.65 + rnd() * 0.5, 1);
    rock.rotation.y = rnd() * TAU;
  }

  // Foam along the shore: a pale ragged ring just above the water.
  const foam = new Faces();
  const white = new THREE.Color('#dfe9e6');
  const lip = Array.from({ length: N * 2 }, (_, i) => { const a = (i / (N * 2)) * TAU; return { a, r: blobRadius(isl, a) + 1.2 + rnd() * 1.6 }; });
  lip.forEach((p, i) => {
    const q = lip[(i + 1) % lip.length];
    const at = (o: { a: number; r: number }, r: number): P => [Math.cos(o.a) * r, 0.06, Math.sin(o.a) * r];
    foam.quad(at(p, blobRadius(isl, p.a) - 2), at(q, blobRadius(isl, q.a) - 2), at(q, q.r), at(p, p.r), white);
  });
  const shore = foam.mesh();
  shore.castShadow = false;
  g.add(shore);

  return { group: g, beam: lit === undefined ? null : lighthouse(g, isl, lit) };
}

/** Pines and broad autumn trees, scattered in clumps over the ground that will take them. Drawn as a few shapes many times over. */
function trees(g: THREE.Group, ground: [number, number, number][], isl: Island, rnd: () => number): void {
  const pines: THREE.Matrix4[] = [];
  const broad: THREE.Matrix4[] = [];
  for (const [x, y, z] of ground) {
    const clump = Math.sin(x * 0.05 + isl.x) + Math.cos(z * 0.06 + isl.y);
    if (clump < -0.5) continue;
    for (let n = 0; n < 2; n++) {
      if (rnd() < 0.35) continue;
      const s = 0.75 + rnd() * 0.75;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x + (rnd() - 0.5) * 6, y - 0.6, z + (rnd() - 0.5) * 6), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU), new THREE.Vector3(s, s * (0.85 + rnd() * 0.4), s));
      (clump > 1.05 ? broad : pines).push(m);
    }
  }
  const many = (shape: THREE.BufferGeometry, lift: number, colours: string[], at: THREE.Matrix4[]) => {
    shape.translate(0, lift, 0);
    const mesh = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial({ flatShading: true }), at.length);
    at.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, new THREE.Color(colours[i % colours.length])); });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  many(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 5), 1.2, ['#4a3b2e'], pines);
  many(new THREE.ConeGeometry(2.7, 5, 6), 4, ['#37483f', '#2f4039', '#40503f'], pines);
  many(new THREE.ConeGeometry(1.9, 4.6, 6), 7, ['#3d4f45', '#35473f', '#465745'], pines);
  many(new THREE.CylinderGeometry(0.3, 0.45, 4, 5), 2, ['#cfc6b4'], broad);
  many(new THREE.IcosahedronGeometry(3, 0), 6.2, ['#b5803f', '#a8713a', '#c39148'], broad);
}

/** A lighthouse on the cliff in a direction from the island's middle. Returns the beam, to be turned. */
function lighthouse(g: THREE.Group, isl: Island, a: number): THREE.Object3D {
  const r = blobRadius(isl, a) - 16;
  const t = new THREE.Group();
  t.position.set(Math.cos(a) * r, cliff(isl, a) - 0.5, Math.sin(a) * r);
  g.add(t);
  post(t, '#8b8b85', 5, 4.4, 2.5, 0, -0.5, 0, 9);
  for (let i = 0; i < 6; i++) post(t, i % 2 ? '#e6dfce' : '#a5402f', 3 - i * 0.2, 2.8 - i * 0.2, 3, 0, 2 + i * 3, 0, 10);
  post(t, '#3a4046', 2.7, 2.7, 0.5, 0, 20, 0, 10);
  add(t, new THREE.CylinderGeometry(1.4, 1.4, 2.4, 8), GLOW, 0, 21.7, 0);
  post(t, '#a5402f', 2.1, 0.1, 1.8, 0, 22.9, 0, 10);
  const beam = new THREE.Group();
  beam.position.y = 21.7;
  const light = new THREE.MeshBasicMaterial({ color: '#ffe2a0', vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  for (const s of [1, -1]) {
    const shape = new THREE.CylinderGeometry(1, 13, 170, 10, 6, true);
    // Bright at the lamp, and faded to nothing at the far end.
    const at = shape.attributes.position;
    const fade = Array.from({ length: at.count }, (_, i) => ((at.getY(i) + 85) / 170) ** 1.5).flatMap((v) => [v, v, v]);
    shape.setAttribute('color', new THREE.Float32BufferAttribute(fade, 3));
    const cone = new THREE.Mesh(shape, light);
    cone.rotation.z = (s * Math.PI) / 2;
    cone.position.x = s * 85;
    beam.add(cone);
  }
  t.add(beam);
  return beam;
}
