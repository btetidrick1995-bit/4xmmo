import type { Entity } from '../entities.ts';
import type { World } from '../game.ts';
import { kindDef } from '../kinds.ts';

// Footprint: the ground something takes up. Anything with a footprint is an obstacle, and
// stops shot: a tree, a rock. Every footprint is round.
//
// What is fired asks what the first obstacle is between where it was and where it is, since it
// goes too far in one step to ask only about where it ends. Nothing outside this file handles
// the shape of an obstacle to see whether something has run into it, so that another way of
// answering can be tried by changing this file alone.
//
// The way used here: the world is divided into squares called buckets, and each bucket lists
// the obstacles that reach into it. A question looks only in the buckets round its point,
// and measures to the true edge of each obstacle it finds there. The buckets only narrow
// down what to measure; nothing is rounded off to them.

export interface FootprintDef {
  /** How far across it is, in metres. */
  across: number;
}

/** One thing in the way: which entity it is, by id, and its outline in the world. */
interface Obstacle {
  id: number;
  x: number;
  y: number;
  r: number;
}

/** The obstacles of a world, by the bucket each reaches into. */
export type Obstacles = Map<number, Obstacle[]>;

/** The side of a bucket, in metres. An obstacle further off than this is not found. */
const BUCKET = 16;
/** The number a bucket is kept under. Good for 500 km either way from the middle of the world. */
const bucket = (bx: number, by: number) => (bx + 32768) * 65536 + (by + 32768);

/** Is this standing in the way? */
function inTheWay(e: Entity): e is Entity & { pos: { x: number; y: number } } {
  return !e.removed && !!e.pos;
}

/** Go through everything in the world and put each obstacle in the buckets it reaches into. */
function gather(world: World): Obstacles {
  const all: Obstacles = new Map();
  for (const e of world.entities) {
    const def = kindDef(e.kind).footprint;
    if (!def || !inTheWay(e)) continue;
    const { x, y } = e.pos;
    const r = def.across / 2;
    const obstacle = { id: e.id, x, y, r };
    // Every bucket it touches.
    for (let by = Math.floor((y - r) / BUCKET); by <= Math.floor((y + r) / BUCKET); by++) {
      for (let bx = Math.floor((x - r) / BUCKET); bx <= Math.floor((x + r) / BUCKET); bx++) {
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
    sum = (sum + Math.imul(e.id + 1, 2654435761)) | 0;
  }
  return sum;
}

/** What each world's obstacles added up to when they were last gathered. */
const tallies = new WeakMap<Obstacles, number>();

/**
 * At the start of each step of the world, the obstacles are gathered again if anything has
 * come to stand in the way or stopped since they last were. Nothing that stands is ever moved.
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

/** The nearest obstacle to a point, and how far off its edge is: less than nothing inside it. None further off than a bucket is wide is sure to be found. */
function nearest(world: World, x: number, y: number): { obstacle: Obstacle | null; d: number } {
  const all = obstaclesOf(world);
  const bx = Math.floor(x / BUCKET);
  const by = Math.floor(y / BUCKET);
  let obstacle: Obstacle | null = null;
  let d = Infinity;
  for (let j = by - 1; j <= by + 1; j++) {
    for (let i = bx - 1; i <= bx + 1; i++) {
      const list = all.get(bucket(i, j));
      if (!list) continue;
      for (const o of list) {
        const od = Math.hypot(x - o.x, y - o.y) - o.r;
        if (od < d) {
          d = od;
          obstacle = o;
        }
      }
    }
  }
  return { obstacle, d };
}

/** Something in flight is taken to have met an obstacle when it is this near its edge, in metres. */
const TOUCH = 0.01;

/**
 * The first obstacle met going in a straight line from one point
 * to another: which entity it is, by id, and the place just short of it where it was met.
 * Nothing, if the way is clear. A line that starts inside an obstacle meets it where it starts.
 */
export function firstObstacleBetween(world: World, x0: number, y0: number, x1: number, y1: number): { id: number; x: number; y: number } | null {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const dx = length > 0 ? (x1 - x0) / length : 0;
  const dy = length > 0 ? (y1 - y0) / length : 0;
  // Nothing is nearer than the nearest obstacle, so it is safe to go that far along the line and look again.
  let gone = 0;
  for (;;) {
    const x = x0 + dx * gone;
    const y = y0 + dy * gone;
    const { obstacle, d } = nearest(world, x, y);
    if (obstacle && d <= TOUCH) return { id: obstacle.id, x, y };
    if (gone >= length) return null;
    // Where nothing was found, nothing is within a bucket's width.
    gone = Math.min(length, gone + Math.min(d, BUCKET));
  }
}
