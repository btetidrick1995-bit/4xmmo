import type { Entity } from '../entities.ts';
import type { World } from '../game.ts';
import { distanceToNearestShoreline } from '../islands.ts';
import { kindDef } from '../kinds.ts';
import { directionAwayFromShape, distanceToShape } from '../shapes.ts';
import type { Shape } from '../shapes.ts';

// Footprint: the ground something takes up, and what it stops. Anything with a footprint
// that stops something is an obstacle: a building now, and in time a rock, a tree, a wall.
//
// Whatever moves asks two questions of the obstacles, as it asks two of the shoreline: how
// far is the nearest, and which way leads away from it. What is fired or thrown goes too far
// in one step for that, and asks a third: what is the first thing between where it was and
// where it is. Nothing outside this file handles
// the shape of an obstacle to see whether something has run into it, so that another way of
// answering can be tried by changing this file alone.
//
// The way used here: the world is divided into squares called buckets, and each bucket lists
// the obstacles that reach into it. A question looks only in the buckets round its point,
// and measures to the true shape of each obstacle it finds there. The buckets only narrow
// down what to measure; nothing is rounded off to them.

/**
 * What moves, moves in one of these, and an obstacle says which of them it stops.
 * `ground` is whatever goes on foot or on wheels, `water` is whatever floats or swims, and
 * `shot` is whatever is fired or thrown. What flies is in none of them, and nothing stops it.
 */
export type Layer = 'ground' | 'water' | 'shot';
export const LAYERS: Layer[] = ['ground', 'water', 'shot'];

export interface FootprintDef {
  /** How wide and how deep it is, in metres: a rectangle about where it stands, turned the way it faces. */
  size: [number, number];
  /** It is round, and as far across as it is wide. Left out, it is the rectangle. */
  round?: boolean;
  /** Nothing else may be built within this of its middle. */
  radius: number;
  /** What it stops. Nothing, if things pass over it. */
  blocks: Layer[];
  /** What it bears up over water: a pier or a bridge carries what goes on the `ground`. Left out, it carries nothing. */
  carries?: Layer[];
  /** How far ahead of where it stands its middle lies, the way it faces, in metres. Left out, it stands on its middle. */
  ahead?: number;
}

/** One thing in the way: its outline in the world, and what it stops. */
interface Obstacle {
  /** The entity it is, by id. */
  id: number;
  shape: Shape;
  blocks: Layer[];
  carries: Layer[];
}

/** The obstacles of a world, by the bucket each reaches into. */
export type Obstacles = Map<number, Obstacle[]>;

/** The side of a bucket, in metres. An obstacle further off than this is not found. */
const BUCKET = 16;
/** The number a bucket is kept under. Good for 500 km either way from the middle of the world. */
const bucket = (bx: number, by: number) => (bx + 32768) * 65536 + (by + 32768);

/** The outline of an entity that takes up ground, where it stands now. */
export function outline(e: Entity & { pos: { x: number; y: number } }, def: FootprintDef): Shape & { shape: 'box' | 'circle' } {
  const rot = e.heading ?? 0;
  const ahead = def.ahead ?? 0;
  const x = e.pos.x + Math.cos(rot) * ahead;
  const y = e.pos.y + Math.sin(rot) * ahead;
  if (def.round) return { shape: 'circle', x, y, r: def.size[0] / 2 };
  return { shape: 'box', x, y, length: def.size[0], width: def.size[1], rot, round: 0 };
}

/** Is this standing in the way? Something planned and not yet built is not. */
function inTheWay(e: Entity): e is Entity & { pos: { x: number; y: number } } {
  return !e.removed && !!e.pos && (!e.building || e.building.built);
}

/** Go through everything in the world and put each obstacle in the buckets it reaches into. */
function gather(world: World): Obstacles {
  const all: Obstacles = new Map();
  for (const e of world.entities) {
    const def = kindDef(e.kind).footprint;
    const carries = def?.carries ?? [];
    if (!def || (def.blocks.length === 0 && carries.length === 0) || !inTheWay(e)) continue;
    const shape = outline(e, def);
    const obstacle = { id: e.id, shape, blocks: def.blocks, carries };
    // Every bucket that a circle round the whole of it touches.
    const r = Math.hypot(def.size[0], def.size[1]) / 2;
    for (let by = Math.floor((shape.y - r) / BUCKET); by <= Math.floor((shape.y + r) / BUCKET); by++) {
      for (let bx = Math.floor((shape.x - r) / BUCKET); bx <= Math.floor((shape.x + r) / BUCKET); bx++) {
        const key = bucket(bx, by);
        const list = all.get(key);
        if (list) list.push(obstacle);
        else all.set(key, [obstacle]);
      }
    }
  }
  return all;
}

/** A number that changes whenever something comes to stand in the way, or stops: what is standing, added up. */
function tally(world: World): number {
  let sum = 0;
  for (const e of world.entities) {
    if (!kindDef(e.kind).footprint || !inTheWay(e)) continue;
    // Its kind counts too, since a building improved into another has another footprint.
    sum = (sum + Math.imul(e.id + 1, 2654435761) + e.kind.length * 97 + e.kind.charCodeAt(e.kind.length - 1)) | 0;
  }
  return sum;
}

/** What each world's obstacles added up to when they were last gathered. */
const tallies = new WeakMap<Obstacles, number>();

/**
 * At the start of each step of the world, the obstacles are gathered again if anything has
 * come to stand in the way or stopped since they last were. So what was built or taken down
 * in the last step is in the way, or out of it, in this. Nothing that stands is ever moved.
 */
export function stepFootprints(world: World): void {
  const now = tally(world);
  if (world.obstacles && tallies.get(world.obstacles) === now) return;
  world.obstacles = gather(world);
  tallies.set(world.obstacles, now);
}

/** What a client has gathered, by the list of entities it was gathered from. A client never changes a list, it is given a new one. */
const gathered = new WeakMap<Entity[], Obstacles>();

/** The obstacles of a world. The server keeps them on the world; a client is sent the world without them, and they are gathered once for each world it is given. */
function obstaclesOf(world: World): Obstacles {
  if (world.obstacles) return world.obstacles;
  let all = gathered.get(world.entities);
  if (!all) gathered.set(world.entities, (all = gather(world)));
  return all;
}

/** The nearest obstacle to a point that stops what moves in a layer, and how far off its edge is. Nothing further off than `within` is looked for. */
function nearest(world: World, x: number, y: number, layer: Layer, within: number): { obstacle: Obstacle | null; d: number } {
  const all = obstaclesOf(world);
  const reach = Math.ceil(within / BUCKET);
  const bx = Math.floor(x / BUCKET);
  const by = Math.floor(y / BUCKET);
  let obstacle: Obstacle | null = null;
  let d = Infinity;
  for (let j = by - reach; j <= by + reach; j++) {
    for (let i = bx - reach; i <= bx + reach; i++) {
      const list = all.get(bucket(i, j));
      if (!list) continue;
      for (const o of list) {
        if (!o.blocks.includes(layer)) continue;
        const od = distanceToShape(o.shape, x, y);
        if (od < d) {
          d = od;
          obstacle = o;
        }
      }
    }
  }
  return { obstacle, d };
}

/**
 * How far a point is from the edge of the nearest obstacle that stops what moves in a layer,
 * in metres: less than nothing inside one. Every obstacle within `within` metres is found, and
 * none much further off; where none is found the answer is Infinity.
 */
export function distanceToNearestObstacle(world: World, x: number, y: number, layer: Layer, within = BUCKET): number {
  return nearest(world, x, y, layer, within).d;
}

/** Is a point on something that bears up what moves in a layer: a pier, for someone on foot? */
export function carriedByObstacle(world: World, x: number, y: number, layer: Layer): boolean {
  const all = obstaclesOf(world);
  const list = all.get(bucket(Math.floor(x / BUCKET), Math.floor(y / BUCKET)));
  return !!list && list.some((o) => o.carries.includes(layer) && distanceToShape(o.shape, x, y) <= 0);
}

/** Can someone on foot stand here? On land, or on something that carries them over the water. */
export function onLand(world: World, x: number, y: number): boolean {
  return distanceToNearestShoreline(x, y) < 0 || carriedByObstacle(world, x, y, 'ground');
}

/** Is there land, or anything that stops a ship, within `margin` metres of a point? */
export function nearLand(world: World, x: number, y: number, margin: number): boolean {
  return distanceToNearestShoreline(x, y) < margin || distanceToNearestObstacle(world, x, y, 'water', margin) < margin;
}

/**
 * Which way to go from a point to get further from the nearest obstacle, or further out of
 * it: a vector one metre long. (0, 0) where there is none near.
 */
export function directionAwayFromNearestObstacle(world: World, x: number, y: number, layer: Layer): { x: number; y: number } {
  const { obstacle } = nearest(world, x, y, layer, BUCKET);
  return obstacle ? directionAwayFromShape(obstacle.shape, x, y) : { x: 0, y: 0 };
}

/**
 * Where something round would be after obstacles had pushed it clear: the point itself if it
 * touches none, or else moved straight out of the nearest until it only touches it. Something
 * moved each step and then put here slides along whatever it meets.
 */
export function clearOfObstacles(world: World, x: number, y: number, radius: number, layer: Layer): { x: number; y: number } {
  const { obstacle, d } = nearest(world, x, y, layer, BUCKET);
  if (!obstacle || d >= radius) return { x, y };
  const away = directionAwayFromShape(obstacle.shape, x, y);
  return { x: x + away.x * (radius - d), y: y + away.y * (radius - d) };
}

/** Something in flight is taken to have met an obstacle when it is this near its edge, in metres. */
const TOUCH = 0.01;

/**
 * The first obstacle that stops what moves in a layer, going in a straight line from one point
 * to another: which entity it is, by id, and the place just short of it where it was met.
 * Nothing, if the way is clear. A line that starts inside an obstacle meets it where it starts.
 */
export function firstObstacleBetween(world: World, x0: number, y0: number, x1: number, y1: number, layer: Layer): { id: number; x: number; y: number } | null {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const dx = length > 0 ? (x1 - x0) / length : 0;
  const dy = length > 0 ? (y1 - y0) / length : 0;
  // Nothing is nearer than the nearest obstacle, so it is safe to go that far along the line and look again.
  let gone = 0;
  for (;;) {
    const x = x0 + dx * gone;
    const y = y0 + dy * gone;
    const { obstacle, d } = nearest(world, x, y, layer, BUCKET);
    if (obstacle && d <= TOUCH) return { id: obstacle.id, x, y };
    if (gone >= length) return null;
    // Where nothing was found, nothing is within a bucket's width.
    gone = Math.min(length, gone + Math.min(d, BUCKET));
  }
}
