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
  /** Ground that nothing grows on, kept open. */
  clear: Shape[];
}

/** The middle of the home island. It is set down so that the beach a player starts on is where it was when the island was small. */
const HOME_X = 350;
const HOME_Y = 275;
/** A point given by how far east and south of the middle of the home island it is, in metres. */
const home = (east: number, south: number) => ({ x: HOME_X + east, y: HOME_Y + south });

/**
 * The home island: about 1,300 m across, with a bay some 500 m wide let into its south shore,
 * big enough for a fleet to lie in. A hook of land from each side narrows the mouth of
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
  // The ground behind the head of the bay, and the beach before it.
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

/** Is this place on land? */
export function onLand(x: number, y: number): boolean {
  return distanceToNearestShoreline(x, y) < 0;
}

/** Is there land within `margin` metres of a point? */
export function nearLand(x: number, y: number, margin: number): boolean {
  return distanceToNearestShoreline(x, y) < margin;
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

/** How far a point is from ground that a piece of land made by hand keeps clear: less than nothing on it, and Infinity where there is none. */
export function distanceToClearedGround(x: number, y: number): number {
  return Math.min(...PIECES.flatMap((p) => p.clear.map((shape) => distanceToShape(shape, x, y))));
}

/** Is this ground that nothing grows on, because a piece of land made by hand keeps it clear? */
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

/** Where a new game starts: the home island, where ships lie there, and where the player stands. */
function makeHome() {
  const bay = home(0, 450);
  // The beach at the head of the bay, on its north shore, and the way straight out to sea from it.
  const foot = firstPointWithin(bay.x, bay.y, -Math.PI / 2, 0);
  const out = directionAwayFromNearestLand(foot.x, foot.y);
  const angle = Math.atan2(out.y, out.x);
  return {
    /** The middle of the island, and how far from it the island reaches. */
    middle: home(0, 0),
    reach: HOME_PIECE.reach,
    /** The middle of the bay. */
    bay,
    /** In the bay off the beach, where ships with nobody aboard lie at anchor. */
    anchorage: { x: foot.x + out.x * 80, y: foot.y + out.y * 80 },
    /** On the beach, looking out to sea. */
    spawn: { x: foot.x - out.x * 12, y: foot.y - out.y * 12, facing: angle },
  };
}
export const HOME = makeHome();
