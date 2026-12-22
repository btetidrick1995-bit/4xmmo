import { groundHeight } from '../ground.ts';
import { heightOf } from '../sim/components/flight.ts';
import type { With } from '../sim/entities.ts';
import { hash2 } from '../sim/math.ts';
import { BALL, CONE, CUBE, LUMP, matrix, near, POST, within } from './brush.ts';
import type { Brush } from './brush.ts';
import { colour } from './batches.ts';

// The painters of everything smaller than a ship: what grows and what flies.

const PINES = ['#37483f', '#2f4039', '#40503f'];
const LEAVES = ['#b5803f', '#a8713a', '#7c8248'];

export function paintTree(b: Brush, e: With<'pos'>): void {
  if (!near(b, e.pos, 1500)) return;
  const r = hash2(e.pos.x, e.pos.y, 5);
  const size = 0.8 + hash2(e.pos.x, e.pos.y, 6) * 0.5;
  const put = within(b, matrix(e.pos.x, e.pos.y, groundHeight(e.pos.x, e.pos.y) - 0.3, r * 6.3, size));
  // Broad trees grow in stands of their own among the pines.
  if (Math.sin(e.pos.x * 0.021) + Math.cos(e.pos.y * 0.019) > 1.1) {
    put(POST, '#a89c86', 0, 0, 0, [0.35, 4, 0.35]);
    put(LUMP, LEAVES[Math.floor(r * 3)], 0, 0, 5.2, [2.8, 2.4, 2.8]);
    return;
  }
  const green = PINES[Math.floor(r * 3)];
  put(POST, '#4a3b2e', 0, 0, 0, [0.32, 2.2, 0.32]);
  put(CONE, green, 0, 0, 1.7, [2.6, 4.6, 2.6]);
  put(CONE, green, 0, 0, 4.5, [1.8, 4.2, 1.8]);
}

export function paintRock(b: Brush, e: With<'pos'>): void {
  if (!near(b, e.pos, 900)) return;
  const r = hash2(e.pos.x, e.pos.y, 5);
  b.batches.put(LUMP, matrix(e.pos.x, e.pos.y, groundHeight(e.pos.x, e.pos.y) + 0.4, r * 6.3, [1.5, 1 + r * 0.5, 1.3]), colour(r > 0.5 ? '#7c7682' : '#8b8b85'));
}

type Flying = With<'pos' | 'motion' | 'flight'>;
/** The way something in flight is going, and how steeply up or down. */
function going(e: Flying): { way: number; pitch: number; high: number } {
  const [now, soon] = [heightOf(e.flight), heightOf(e.flight, e.flight.age + 0.05)];
  return { way: Math.atan2(e.motion.vy, e.motion.vx), pitch: Math.atan2(soon - now, Math.hypot(e.motion.vx, e.motion.vy) * 0.05), high: now };
}

// Shot is drawn bigger than it is, so that it can be followed.
export function paintBall(b: Brush, e: Flying): void {
  b.batches.put(BALL, matrix(e.pos.x, e.pos.y, going(e).high, 0, 0.42), colour('#1c2024'));
}

export function paintShell(b: Brush, e: Flying): void {
  const { way, pitch, high } = going(e);
  const put = within(b, matrix(e.pos.x, e.pos.y, high, way, 1, pitch));
  put(POST, '#b08d4a', -0.7, 0, 0, [0.2, 0.9, 0.2], 0, -Math.PI / 2);
  put(CONE, '#4a4f55', 0.2, 0, 0, [0.2, 0.7, 0.2], 0, -Math.PI / 2);
  b.batches.putSoft(CUBE, matrix(e.pos.x - Math.cos(way) * 3, e.pos.y - Math.sin(way) * 3, high, way, [4.5, 0.12, 0.12], pitch), colour('#ffc86a'), 0.6);
}

/** Just under the water, with its track behind it. */
export function paintTorpedo(b: Brush, e: Flying): void {
  const way = Math.atan2(e.motion.vy, e.motion.vx);
  const put = within(b, matrix(e.pos.x, e.pos.y, 0.02, way));
  put(POST, '#4b545a', -2, 0, 0, [0.28, 3.6, 0.28], 0, -Math.PI / 2);
  put(BALL, '#8e2d24', 1.6, 0, 0, [0.5, 0.28, 0.28]);
  const track = Math.min(26, e.flight.age * Math.hypot(e.motion.vx, e.motion.vy));
  for (let d = 3; d < track; d += 2.2) b.batches.putSoft(BALL, matrix(e.pos.x - Math.cos(way) * d, e.pos.y - Math.sin(way) * d, 0.08, way, [1.2, 0.03, 0.35 + d * 0.03]), colour('#eaf6fa'), 0.6 * (1 - d / track));
}
