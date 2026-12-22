import { hash2 } from './math.ts';
import { directionAwayFromShape, distanceToShape } from './shapes.ts';
import type { Blob, Compound, Ripple, Shape } from './shapes.ts';

// The sea goes on for ever. Most of the land in it is generated: the sea is taken a cell at a
// time, and whether a cell holds an island, and what it is like, follows from where the cell
// is. So every client and the server agree on the map without it being sent. Some land is
// made by hand, as a piece, and set down in the sea; none is generated where a piece lies.

export const CELL = 700;
const ISLAND_CHANCE = 0.45;

/** Land made by hand: a shape, and a circle about (x, y) that holds all of it. */
interface Piece {
  x: number;
  y: number;
  reach: number;
  land: Compound;
  /** Ground that nothing grows on of its own accord, kept for building. */
  clear: Shape[];
}

/** The middle of the home island. It is set down so that the foot of the home pier is where it was when the island was small. */
const HOME_X = 350;
const HOME_Y = 275;
/** A point given by how far east and south of the middle of the home island it is, in metres. */
const home = (east: number, south: number) => ({ x: HOME_X + east, y: HOME_Y + south });

/**
 * The home island: about 1,300 m across, with a bay some 500 m wide let into its south shore,
 * big enough for a town and its harbours. A hook of land from each side narrows the mouth of
 * the bay to shelter it.
 */
const HOME_PIECE: Piece = {
  ...home(0, 0),
  reach: 850,
  land: {
    shape: 'compound',
    blend: 50,
    add: [
      {
        shape: 'compound',
        blend: 60,
        add: [{ shape: 'blob', ...home(0, 0), r: 640, ripples: [{ k: 2, amp: 0.07, phase: 0.6 }, { k: 3, amp: 0.05, phase: 2.1 }, { k: 5, amp: 0.03, phase: 4.0 }] }],
        cut: [
          // The bay. It is cut from well inland to far out past the shore, so that its edge crosses the shore squarely.
          { shape: 'capsule', x0: HOME_X, y0: HOME_Y + 450, x1: HOME_X, y1: HOME_Y + 1200, r: 250 },
          // A cove in its north-west corner.
          { shape: 'circle', ...home(-210, 330), r: 90 },
        ],
      },
      // The two hooks at the mouth of the bay.
      { shape: 'capsule', x0: HOME_X - 330, y0: HOME_Y + 480, x1: HOME_X - 200, y1: HOME_Y + 610, r: 45 },
      { shape: 'capsule', x0: HOME_X + 330, y0: HOME_Y + 470, x1: HOME_X + 210, y1: HOME_Y + 640, r: 45 },
    ],
    cut: [],
  },
  // The ground behind the head of the bay, where the town will stand, and the beach before it.
  clear: [{ shape: 'box', ...home(0, 80), length: 440, width: 280, rot: 0, round: 60 }],
};

/** Every piece of land made by hand. */
const PIECES: Piece[] = [HOME_PIECE];
/** No island is generated with its middle within this of the edge of a piece, in metres, so there is open water round it. */
const PIECE_WATER = 450;
/** Further than this from the edge of a piece, in metres, it is not land anywhere near. */
const PIECE_NEAR = 800;

/** The one piece of generated land in a cell of the sea, so far always a blob. */
export type Island = Blob;

const cache = new Map<string, Island | null>();

/** The island generated in a cell of the sea, if it has one. */
export function islandInCell(cx: number, cy: number): Island | null {
  const key = cx + ',' + cy;
  let isl = cache.get(key);
  if (isl !== undefined) return isl;

  isl = null;
  if (hash2(cx, cy, 0) < ISLAND_CHANCE) {
    const ripples: Ripple[] = [];
    for (let i = 0; i < 3; i++) {
      ripples.push({
        k: i + 2,
        amp: (0.22 * hash2(cx, cy, 10 + i)) / (i + 1),
        phase: hash2(cx, cy, 20 + i) * Math.PI * 2,
      });
    }
    const x = (cx + 0.3 + 0.4 * hash2(cx, cy, 1)) * CELL;
    const y = (cy + 0.3 + 0.4 * hash2(cx, cy, 2)) * CELL;
    const taken = PIECES.some((p) => Math.hypot(x - p.x, y - p.y) < p.reach + PIECE_WATER);
    if (!taken) isl = { shape: 'blob', x, y, r: 60 + 90 * hash2(cx, cy, 3), ripples };
  }
  cache.set(key, isl);
  return isl;
}

/** The land in a cell of the sea, as the shapes it is made of. None where the cell is open water. */
function landInCell(cx: number, cy: number): Shape[] {
  const isl = islandInCell(cx, cy);
  return isl ? [isl] : [];
}

// What the rest of the game may ask about land. Land is a list of shapes (`shapes.ts`), and
// nothing that asks these knows what shapes they are.

/** The shape of land whose edge is nearest a point. None if there is no land in the cells round it. */
function nearestLand(x: number, y: number): Shape | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  let nearest: Shape | null = null;
  let least = Infinity;
  for (let iy = cy - 1; iy <= cy + 1; iy++) {
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (const shape of landInCell(ix, iy)) {
        const d = distanceToShape(shape, x, y);
        if (d < least) {
          least = d;
          nearest = shape;
        }
      }
    }
  }
  for (const piece of PIECES) {
    if (Math.hypot(x - piece.x, y - piece.y) > piece.reach + PIECE_NEAR) continue;
    const d = distanceToShape(piece.land, x, y);
    if (d < least) {
      least = d;
      nearest = piece.land;
    }
  }
  return nearest;
}

/**
 * How far a point is from the nearest shoreline, in metres: more than nothing at sea, less
 * than nothing on land. Infinity where there is no land anywhere near.
 */
export function distanceToNearestShoreline(x: number, y: number): number {
  const land = nearestLand(x, y);
  return land ? distanceToShape(land, x, y) : Infinity;
}

/**
 * Which way to go from a point to get further from the nearest land, or further out of it:
 * a vector one metre long, along which distanceToNearestShoreline grows fastest. On a
 * shoreline it points straight out to sea. Nothing, (0, 0), where there is no land anywhere near.
 */
export function directionAwayFromNearestLand(x: number, y: number): { x: number; y: number } {
  const land = nearestLand(x, y);
  return land ? directionAwayFromShape(land, x, y) : { x: 0, y: 0 };
}

/** How far a point is from ground that a piece of land made by hand keeps clear for something: less than nothing on it, and Infinity where there is none. */
export function distanceToClearedGround(x: number, y: number): number {
  return Math.min(...PIECES.flatMap((p) => p.clear.map((shape) => distanceToShape(shape, x, y))));
}

/** Is this ground that nothing grows on of its own accord, because a piece of land made by hand keeps it for something? */
export function keptClear(x: number, y: number): boolean {
  return distanceToClearedGround(x, y) < 0;
}

/** How far apart the shoreline is measured when looking along a line for it, in metres. */
const STRIDE = 4;

/**
 * Going from a point in a straight line the way `angle` points, the first place that is no
 * more than `off` metres from the shoreline: nothing is the shoreline itself, less than
 * nothing is that far inland. From out at sea it finds a shore, or a place just off one. If
 * there is none within `reach` metres, it gives the place where it stopped looking.
 */
export function firstPointWithin(x: number, y: number, angle: number, off: number, reach = 3000): { x: number; y: number } {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const at = (t: number) => distanceToNearestShoreline(x + dx * t, y + dy * t) - off;
  let far = 0;
  while (far < reach && at(far) > 0) far += STRIDE;
  // It lies between the last two places measured: halve the gap until it is found to a centimetre.
  let near = Math.max(0, far - STRIDE);
  while (far - near > 0.01) {
    const mid = (near + far) / 2;
    if (at(mid) > 0) near = mid;
    else far = mid;
  }
  return { x: x + dx * far, y: y + dy * far };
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

/** How wide a pier is, and how far back up the beach it starts from where it leaves the shore, in metres. */
export const PIER_WIDTH = 4;
export const PIER_ASHORE = 8;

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
  const width = PIER_WIDTH;
  const start = at(-PIER_ASHORE);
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

/** Where a new game starts: the home island, its harbour and where the player stands. */
function makeHome() {
  const bay = home(0, 450);
  // The pier leaves the north shore of the bay, where the town will stand, and runs straight out from it.
  const foot = firstPointWithin(bay.x, bay.y, -Math.PI / 2, 0);
  const out = directionAwayFromNearestLand(foot.x, foot.y);
  const angle = Math.atan2(out.y, out.x);
  const harbor = layoutHarbor(0, 'Home Harbour', foot.x, foot.y, angle, 'large');
  return {
    /** The middle of the island, and how far from it the island reaches. */
    middle: home(0, 0),
    reach: HOME_PIECE.reach,
    /** The middle of the bay. */
    bay,
    pier: harbor.pier,
    harbor,
    /** On the beach at the foot of the pier, looking down it. */
    spawn: { x: foot.x - out.x * 12, y: foot.y - out.y * 12, facing: angle },
  };
}
export const HOME = makeHome();

// The harbours standing in a world are kept on the world (`world.harbors`), the home harbour
// first, and handed to whatever here needs to know where the piers are.

/** The harbour with this id, if it is among those standing. */
export function getHarbor(harbors: Harbor[], id: number): Harbor | undefined {
  return harbors.find((h) => h.id === id);
}
