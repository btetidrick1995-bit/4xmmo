import type { Game, World } from '../game.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { clamp } from '../math.ts';
import { mendGun, wreckGun } from './guns.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Breakage: what a hit does to a ship besides taking from her health. It leaves a hole in her
// side, which is only for show, and it may break one of her spots: a mast, a gun, a funnel, her
// rudder. A broken mast or funnel slows her, a broken gun cannot fire, and with her rudder broken
// she turns slowly. Left alone for a while, her crew put her spots right one at a time. A hole
// stays until she is made new.
//
// A ship is one entity however much of her can break: her spots are a list in her kind, and she
// holds only what has been done to each.

/** What can break. */
export type SpotSort = 'mast' | 'gun' | 'funnel' | 'house' | 'rudder';

export interface Spot {
  sort: SpotSort;
  /** Which of that sort it is: a mast by its place in her sails, a gun by its mount. */
  n: number;
  /** Where it stands, in metres forward of midships and to starboard, and how far round that a shot meets it. */
  x: number;
  y: number;
  r: number;
  /** How high above the water it goes, in metres. */
  top: number;
  /** How much it takes to break it. */
  health: number;
}

export interface BreakageDef {
  /** What she has that can break besides her masts, guns and rudder, which are worked out from the rest of her row. */
  also: Spot[];
}

/** A hole in her: metres forward of midships, to starboard, and above the water, and how far across it goes from its middle. */
export type Hole = [x: number, y: number, z: number, r: number];

export interface Breakage {
  /** What each of her spots has taken, in the order of `spotsOf`. */
  taken: number[];
  /** The spots that are broken, by their places in that order. */
  broken: number[];
  /** The holes in her, oldest first. */
  holes: Hole[];
}

/** The most holes kept: past this the oldest is forgotten. All of them are sent whenever there is another. */
const MOST_HOLES = 14;
/** How far a mast stands above the water for the width of its yard, as she is drawn. */
const MAST_FOR_YARD = 2.75;
/** A shot strikes this far beyond the edge of the hole it makes, as so many times the size of the hole. */
const STRIKES = 2;
/** A shot that hits a mast has mostly missed her: it takes this much of what it would from her hull. */
export const ALOFT = 0.4;
/** Seconds without a hit before her crew start to put things right, and what each thing takes them. */
export const REST = 25;
export const MENDS_IN = 12;

const known = new Map<KindId, Spot[]>();

/** Everything on a kind of ship that can break. */
export function spotsOf(kind: KindId): Spot[] {
  let spots = known.get(kind);
  if (spots) return spots;
  const { hull, sails, guns, breakage } = kindDef(kind);
  const { length, beam, height } = hull!;
  spots = [
    ...sails!.masts.map((m, n): Spot => ({ sort: 'mast', n, x: m.x, y: 0, r: 0.5, top: height + m.yard * MAST_FOR_YARD, health: 16 + beam * 2 })),
    ...guns!.mounts.map((m, n): Spot => ({ sort: 'gun', n, x: m.x, y: m.y, r: 0.9, top: height + 1.2, health: m.type === 'gun' ? 16 : 40 })),
    { sort: 'rudder', n: 0, x: -length * 0.48, y: 0, r: 0.8, top: 1, health: 14 + beam * 2 },
    ...(breakage?.also ?? []),
  ];
  known.set(kind, spots);
  return spots;
}

/** Nothing the matter with her. */
export function unbroken(kind: KindId): Breakage {
  return { taken: spotsOf(kind).map(() => 0), broken: [], holes: [] };
}

/** Is this spot of hers broken? */
export function isBroken(ship: Ship, sort: SpotSort, n = 0): boolean {
  const spots = spotsOf(ship.kind);
  return ship.breakage.broken.some((i) => spots[i].sort === sort && spots[i].n === n);
}

/** How much of what drives her is left, 0 to 1: her masts, each by the width of its yard, or her funnels. */
export function driveLeft(ship: Ship): number {
  if (!ship.breakage.broken.length) return 1;
  const spots = spotsOf(ship.kind);
  const { masts } = def(ship, 'sails');
  let [all, lost] = [0, 0];
  spots.forEach((s, i) => {
    if (s.sort !== 'mast' && s.sort !== 'funnel') return;
    const share = s.sort === 'mast' ? masts[s.n].yard : 1;
    all += share;
    if (ship.breakage.broken.includes(i)) lost += share;
  });
  return all ? 1 - lost / all : 1;
}

/** A point in the world in a ship's own frame. */
function aboard(ship: Ship, x: number, y: number): [number, number] {
  const [fx, fy] = [Math.cos(ship.heading), Math.sin(ship.heading)];
  const [dx, dy] = [x - ship.pos.x, y - ship.pos.y];
  return [dx * fx + dy * fy, dy * fx - dx * fy];
}

/**
 * A shot has struck her at a point in the world, `z` metres above the water. It makes a hole
 * `hole` metres in radius if it is her hull that was struck, and whatever stands near takes
 * `damage`. What breaks is told to whoever she belongs to.
 */
export function breakAt(game: Game, ship: Ship, x: number, y: number, z: number, damage: number, hole: number): void {
  const b = ship.breakage;
  const { height, beam } = def(ship, 'hull');
  const [lx, ly] = aboard(ship, x, y);
  const holed = z <= height;
  if (holed) {
    const tenth = (v: number) => Math.round(v * 10) / 10;
    b.holes.push([tenth(lx), tenth(ly), tenth(z), hole]);
    if (b.holes.length > MOST_HOLES) b.holes.shift();
  }
  spotsOf(ship.kind).forEach((s, i) => {
    if (b.broken.includes(i) || z > s.top) return;
    // What stands on her other side is out of its way.
    if (s.y * ly < 0) return;
    // A shot into her side goes in as far as her middle, so it reaches the foot of a mast.
    const across = Math.max(0, Math.abs(ly - s.y) - (holed ? beam / 2 : 0));
    if (Math.hypot(lx - s.x, across) > s.r + hole * STRIKES) return;
    b.taken[i] += damage;
    if (b.taken[i] < s.health) return;
    b.broken.push(i);
    if (s.sort === 'gun') wreckGun(ship.guns, s.n);
    if (ship.owner !== undefined) game.events.push({ type: 'broke', x, y, what: s.sort, to: ship.owner });
  });
}

/** Where a straight run at a height first meets one of her masts or funnels, above her side, or null if it goes between them. */
export function rigMet(ship: Ship, x0: number, y0: number, x1: number, y1: number, z: number): { x: number; y: number } | null {
  const [ax, ay] = aboard(ship, x0, y0);
  const [bx, by] = aboard(ship, x1, y1);
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy || 1e-9;
  let first = Infinity;
  spotsOf(ship.kind).forEach((s, i) => {
    if ((s.sort !== 'mast' && s.sort !== 'funnel' && s.sort !== 'house') || z > s.top || ship.breakage.broken.includes(i)) return;
    const t = clamp(((s.x - ax) * dx + (s.y - ay) * dy) / long, 0, 1);
    if (t < first && Math.hypot(ax + dx * t - s.x, ay + dy * t - s.y) < s.r + 0.2) first = t;
  });
  return first <= 1 ? { x: x0 + (x1 - x0) * first, y: y0 + (y1 - y0) * first } : null;
}

/** One of her spots is whole again. */
function mendSpot(ship: Ship, i: number): void {
  const b = ship.breakage;
  b.broken = b.broken.filter((k) => k !== i);
  b.taken[i] = 0;
  const s = spotsOf(ship.kind)[i];
  if (s.sort === 'gun') mendGun(ship.guns, s.n);
}

/** A new gun stands on a mount, whatever became of the old one. */
export function replaced(ship: Ship, mount: number): void {
  const i = spotsOf(ship.kind).findIndex((s) => s.sort === 'gun' && s.n === mount);
  if (i >= 0) mendSpot(ship, i);
}

/** Made new: every spot whole and every hole closed. */
export function makeWhole(ship: Ship): void {
  for (const i of [...ship.breakage.broken]) mendSpot(ship, i);
  ship.breakage = unbroken(ship.kind);
}

/** Crews put right what is broken, one thing at a time, once their ship has not been hit for a while. */
export function stepBreakage(world: World, dt: number): void {
  // How many things there has been time for. It is counted from when she was last hurt, so there is nothing to keep.
  const done = (since: number) => Math.floor((since - REST) / MENDS_IN);
  for (const s of ships(world)) {
    if (!s.breakage.broken.length || s.hull.sinking > 0) continue;
    const { sinceHurt } = s.health;
    if (sinceHurt > REST && done(sinceHurt) > done(sinceHurt - dt)) mendSpot(s, s.breakage.broken[0]);
  }
}
