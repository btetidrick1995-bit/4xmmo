import * as THREE from 'three';
import { groundHeight } from '../ground.ts';
import { distanceToNearestShoreline } from '../sim/islands.ts';
import { hash2 } from '../sim/math.ts';
import { Faces } from './parts.ts';

// The land, made a square at a time as the camera comes near it, and let go again behind.

/** The side of a square of land, and of the facets it is made of, in metres. */
const SQUARE = 144;
const FACET = 6;
/** Land is made out to here, and let go some way past it. */
const REACH = 2100;
/** Squares made in one frame, so that coming upon an island does not stop the picture. */
const A_FRAME = 3;

const ROCK = ['#9b9a92', '#8b8b85', '#a8a59a'];
const GRASS = ['#6d7450', '#66704d', '#747a52'];
const SAND = ['#c9b992', '#c0b08c', '#b8a884'];
const shades = (names: string[]) => names.map((n) => new THREE.Color(n));
const [rock, grass, sand] = [shades(ROCK), shades(GRASS), shades(SAND)];

/** The land in one square, or null if it is all water. */
function build(cx: number, cy: number): THREE.Mesh | null {
  const [x0, y0] = [cx * SQUARE, cy * SQUARE];
  if (distanceToNearestShoreline(x0 + SQUARE / 2, y0 + SQUARE / 2) > SQUARE * 0.75) return null;
  const n = SQUARE / FACET;
  type P = [number, number, number];
  // The corners are shifted about a little, the same way for both squares that share them, so that no grid shows.
  const at: P[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => {
    const [gx, gy] = [cx * n + i, cy * n + j];
    const x = gx * FACET + (hash2(gx, gy, 71) - 0.5) * FACET * 0.55;
    const y = gy * FACET + (hash2(gx, gy, 72) - 0.5) * FACET * 0.55;
    return [x - x0, groundHeight(x, y), y - y0];
  }));
  const f = new Faces();
  const face = (a: P, b: P, c: P, seed: number) => {
    const top = Math.max(a[1], b[1], c[1]);
    if (top < -4) return;
    const steep = top - Math.min(a[1], b[1], c[1]);
    const mid = (a[1] + b[1] + c[1]) / 3;
    const of = steep > 3.2 ? rock : mid < 1 ? sand : grass;
    f.tri(a, b, c, of[Math.floor(hash2(a[0] + x0, a[2] + y0, seed) * of.length)]);
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    face(at[i][j], at[i][j + 1], at[i + 1][j], 1);
    face(at[i + 1][j], at[i][j + 1], at[i + 1][j + 1], 2);
  }
  const m = f.mesh();
  m.position.set(x0, 0, y0);
  return m;
}

export class Ground {
  readonly group = new THREE.Group();
  private squares = new Map<string, THREE.Mesh | null>();

  update(x: number, y: number): void {
    const wanted: { cx: number; cy: number; far: number }[] = [];
    const n = Math.ceil(REACH / SQUARE);
    const [mx, my] = [Math.floor(x / SQUARE), Math.floor(y / SQUARE)];
    for (let cx = mx - n; cx <= mx + n; cx++) for (let cy = my - n; cy <= my + n; cy++) {
      const far = Math.hypot((cx + 0.5) * SQUARE - x, (cy + 0.5) * SQUARE - y);
      if (far < REACH && !this.squares.has(cx + ',' + cy)) wanted.push({ cx, cy, far });
    }
    wanted.sort((a, b) => a.far - b.far);
    // Squares of open water cost next to nothing, so only those with land in them are counted.
    let made = 0;
    for (const { cx, cy } of wanted) {
      const m = build(cx, cy);
      this.squares.set(cx + ',' + cy, m);
      if (!m) continue;
      this.group.add(m);
      if (++made >= A_FRAME) break;
    }
    for (const [key, m] of this.squares) {
      const [cx, cy] = key.split(',').map(Number);
      if (Math.hypot((cx + 0.5) * SQUARE - x, (cy + 0.5) * SQUARE - y) < REACH + 3 * SQUARE) continue;
      if (m) {
        this.group.remove(m);
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      this.squares.delete(key);
    }
  }
}
