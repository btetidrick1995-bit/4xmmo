import { distanceToClearedGround, distanceToNearestShoreline } from './sim/islands.ts';
import { pierClosest } from './sim/islands.ts';
import type { World } from './sim/game.ts';
import { clamp } from './sim/math.ts';

// How high the ground is. The rules know only where the land is, not how high: this is for the
// eye alone, and whatever draws or points at the land asks here, so that all agree. It follows
// from the place, so it need not be sent.

/** How high the walk along a pier is above the water, in metres. */
export const PIER_HEIGHT = 1.3;
/** The highest the hills go. Kept low, so that a hill seldom hides whoever is behind it. */
const HILLS = 9;

/** The height of the ground above the sea at a place, in metres: less than nothing under the water. */
export function groundHeight(x: number, y: number): number {
  const inland = -distanceToNearestShoreline(x, y);
  if (inland <= 0) return Math.max(-8, inland * 0.3);
  // Low and high ground, in long swells. Where it is high near the shore, the shore is a cliff.
  const swell = clamp(0.35 + Math.sin(x * 0.013 + y * 0.006) * 0.4 + Math.sin(y * 0.017 - x * 0.008 + 2) * 0.35 + Math.sin(x * 0.041 + y * 0.037) * 0.12, 0, 1);
  // The beach comes first: narrow under a cliff, wide where the ground is low. Ground kept for building is level.
  const beach = 22 - 19 * swell;
  const rise = clamp((inland - beach) / (30 - 18 * swell), 0, 1);
  const open = clamp(distanceToClearedGround(x, y) / 60, 0, 1);
  return Math.min(1.1, inland * 0.12) + HILLS * swell * rise * rise * (3 - 2 * rise) * open;
}

/** How high whoever walks or stands at a place has their feet: on a pier, or on the ground. Over water, the water. */
export function standHeight(world: World, x: number, y: number): number {
  const ground = Math.max(0, groundHeight(x, y));
  return world.harbors.some((h) => pierClosest(h.pier, x, y).d <= h.pier.width / 2 + 0.3) ? Math.max(PIER_HEIGHT, ground) : ground;
}
