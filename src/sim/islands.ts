import { hash2 } from './math.ts';

// The ocean is infinite: islands are generated deterministically per grid cell,
// so every client (and eventually the server) agrees on the map from the seed alone.

export const CELL = 700;
const ISLAND_CHANCE = 0.45;

interface Harmonic {
  k: number;
  amp: number;
  phase: number;
}

export interface Island {
  x: number;
  y: number;
  r: number;
  harmonics: Harmonic[];
}

const cache = new Map<string, Island | null>();

export function islandInCell(cx: number, cy: number): Island | null {
  const key = cx + ',' + cy;
  let isl = cache.get(key);
  if (isl !== undefined) return isl;

  isl = null;
  // Cell (0, 0) always holds the home island: a big, fairly round one in the middle of the cell.
  const isHome = cx === 0 && cy === 0;
  if (isHome || hash2(cx, cy, 0) < ISLAND_CHANCE) {
    const harmonics: Harmonic[] = [];
    for (let i = 0; i < 3; i++) {
      harmonics.push({
        k: i + 2,
        amp: ((isHome ? 0.12 : 0.22) * hash2(cx, cy, 10 + i)) / (i + 1),
        phase: hash2(cx, cy, 20 + i) * Math.PI * 2,
      });
    }
    isl = {
      x: (cx + (isHome ? 0.5 : 0.3 + 0.4 * hash2(cx, cy, 1))) * CELL,
      y: (cy + (isHome ? 0.5 : 0.3 + 0.4 * hash2(cx, cy, 2))) * CELL,
      r: isHome ? 130 : 60 + 90 * hash2(cx, cy, 3),
      harmonics,
    };
  }
  cache.set(key, isl);
  return isl;
}

/** Shoreline distance from the island centre in a given direction. */
export function islandRadius(isl: Island, angle: number): number {
  let f = 1;
  for (const h of isl.harmonics) f += h.amp * Math.sin(h.k * angle + h.phase);
  return isl.r * f;
}

// What the rest of the game may ask about land. Nothing outside this file and the drawing of
// terrain knows that an island is a middle and a radius; everything else asks these two.

/** How far out to sea a point is from this island's shore, in metres. Negative on the island. */
function offShore(isl: Island, x: number, y: number): number {
  const dx = x - isl.x;
  const dy = y - isl.y;
  return Math.hypot(dx, dy) - islandRadius(isl, Math.atan2(dy, dx));
}

/** The island whose shore is nearest a point. None if there is no island in the cells round it. */
function nearestIsland(x: number, y: number): Island | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  let nearest: Island | null = null;
  let least = Infinity;
  for (let iy = cy - 1; iy <= cy + 1; iy++) {
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      const isl = islandInCell(ix, iy);
      if (!isl) continue;
      const d = offShore(isl, x, y);
      if (d < least) {
        least = d;
        nearest = isl;
      }
    }
  }
  return nearest;
}

/**
 * How far a point is from the nearest shoreline, in metres: more than nothing at sea, less
 * than nothing on land. Infinity where there is no land anywhere near.
 */
export function distanceToNearestShoreline(x: number, y: number): number {
  const isl = nearestIsland(x, y);
  return isl ? offShore(isl, x, y) : Infinity;
}

/**
 * Which way to go from a point to get further from the nearest land, or further out of it:
 * a vector one metre long, along which distanceToNearestShoreline grows fastest. On a
 * shoreline it points straight out to sea. Nothing, (0, 0), where there is no land anywhere near.
 */
export function directionAwayFromNearestLand(x: number, y: number): { x: number; y: number } {
  const isl = nearestIsland(x, y);
  if (!isl) return { x: 0, y: 0 };
  const dx = x - isl.x;
  const dy = y - isl.y;
  const d = Math.hypot(dx, dy) || 1e-6;
  return { x: dx / d, y: dy / d };
}

// --- Piers ---------------------------------------------------------------------
// The first thing built on land. A pier is a straight walkway from the beach out
// into water deep enough to berth a ship: people walk on it, ships bump into it.

export interface Pier {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
}

/** One slot in a harbour: a stretch of pier edge a ship can lie alongside. */
export interface Berth {
  /** The middle of the berth, on the edge of the pier. */
  x: number;
  y: number;
  /** Unit vector pointing away from the pier, toward where the ship lies. */
  nx: number;
  ny: number;
  /** The way a moored ship's bow points. */
  heading: number;
  /** The longest ship that fits. */
  maxLength: number;
}

/** A building with a limited number of berths where ships can be kept. */
export interface Harbor {
  id: number;
  name: string;
  pier: Pier;
  berths: Berth[];
}

/** Closest point on a pier's centreline, and the distance to it. */
export function pierClosest(p: Pier, x: number, y: number): { x: number; y: number; d: number } {
  const ax = p.x1 - p.x0;
  const ay = p.y1 - p.y0;
  const t = Math.max(0, Math.min(1, ((x - p.x0) * ax + (y - p.y0) * ay) / (ax * ax + ay * ay)));
  const cx = p.x0 + ax * t;
  const cy = p.y0 + ay * t;
  return { x: cx, y: cy, d: Math.hypot(x - cx, y - cy) };
}

export type HarborTier = 'small' | 'large';

/**
 * Harbour sizes. Berths are [metres out from the shore, side of the pier, longest ship].
 * The large harbour is the small one with a longer pier and two more berths, in the
 * same order, so a ship moored in a small harbour keeps its berth through an upgrade.
 */
export const HARBOR_TIERS: Record<HarborTier, { length: number; berths: [number, 1 | -1, number][] }> = {
  small: { length: 45, berths: [[29, 1, 30], [24, -1, 22]] },
  large: { length: 80, berths: [[29, 1, 30], [24, -1, 22], [63, 1, 30], [50, -1, 22]] },
};

/** Lay out a harbour whose pier leaves the shore at a point on it and runs out the way `angle` points. */
export function layoutHarbor(id: number, name: string, x: number, y: number, angle: number, tier: HarborTier): Harbor {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // A point `out` metres from the shore along the pier, `side` metres to its left looking out to sea.
  const at = (out: number, side = 0) => ({
    x: x + dx * out + dy * side,
    y: y + dy * out - dx * side,
  });
  const width = 4;
  const start = at(-8);
  const end = at(HARBOR_TIERS[tier].length);
  const pier: Pier = { x0: start.x, y0: start.y, x1: end.x, y1: end.y, width };
  const berths = HARBOR_TIERS[tier].berths.map(([out, side, maxLength]): Berth => ({
    ...at(out, (side * width) / 2),
    nx: dy * side,
    ny: -dx * side,
    heading: angle, // bows point out to sea
    maxLength,
  }));
  return { id, name, pier, berths };
}

/**
 * A point on or off the home island: in this direction from its middle, and this part of the
 * way to the shore. 0 is the middle, 1 the shoreline, and more than 1 is out at sea.
 */
export function homePoint(angle: number, part: number): { x: number; y: number } {
  const island = islandInCell(0, 0)!;
  const r = islandRadius(island, angle) * part;
  return { x: island.x + Math.cos(angle) * r, y: island.y + Math.sin(angle) * r };
}

/** Where a new game starts: the home island, its harbour and where the player stands. */
function makeHome() {
  const island = islandInCell(0, 0)!;
  const angle = Math.PI / 2; // the pier runs due south off the beach
  const shore = islandRadius(island, angle);
  const foot = homePoint(angle, 1);
  const harbor = layoutHarbor(0, 'Home Harbour', foot.x, foot.y, angle, 'large');
  return {
    island,
    pier: harbor.pier,
    harbor,
    /** On the beach at the foot of the pier, looking down it. */
    spawn: { x: island.x + Math.cos(angle) * (shore - 12), y: island.y + Math.sin(angle) * (shore - 12), facing: angle },
  };
}
export const HOME = makeHome();

// The harbours standing in a world are kept on the world (`world.harbors`), the home harbour
// first, and handed to whatever here needs to know where the piers are.

/** The harbour with this id, if it is among those standing. */
export function getHarbor(harbors: Harbor[], id: number): Harbor | undefined {
  return harbors.find((h) => h.id === id);
}

/** Can a person stand here? Islands and piers count. */
export function onLand(harbors: Harbor[], x: number, y: number): boolean {
  if (distanceToNearestShoreline(x, y) < 0) return true;
  for (const { pier } of harbors) if (pierClosest(pier, x, y).d <= pier.width / 2) return true;
  return false;
}

/** Is there an island or a pier within `margin` metres of a point? */
export function nearLand(harbors: Harbor[], x: number, y: number, margin: number): boolean {
  if (distanceToNearestShoreline(x, y) < margin) return true;
  for (const { pier } of harbors) if (pierClosest(pier, x, y).d <= pier.width / 2 + margin) return true;
  return false;
}
