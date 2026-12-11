import { create, each, remove } from '../entities.ts';
import { ownerOf } from '../game.ts';
import type { Game } from '../game.ts';
import { distanceToNearestShoreline } from '../islands.ts';
import { def } from '../kinds.ts';
import { older, spent } from './flight.ts';
import { firstObstacleBetween } from './footprint.ts';
import { shift } from './pos.ts';
import { damageShip, pointInHull, ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Cannonball: shot from a ship's gun. It flies straight, and holes the first ship it comes
// down inside, other than the one that fired it. Land stops it, and whatever stands in the way
// of shot, and so does the sea in the end.

export interface CannonballDef {
  /** What one takes off the hull of a ship it hits. */
  damage: number;
}

export interface Cannonball {
  /** The ship that fired it, by id: it cannot hit her, and her owner is credited with what it sinks. */
  from: number;
}

/** A gun goes off: a ball leaves this point at this speed, to fly for `life` seconds. */
export function fireCannonball(game: Game, from: Ship, x: number, y: number, vx: number, vy: number, life: number): void {
  create(game, 'cannonball', { pos: { x, y }, motion: { vx, vy }, flight: { age: 0, life }, cannonball: { from: from.id } });
}

/** Every cannonball flies on, and stops at the first ship it meets, at land, at anything in its way, or when it is spent. */
export function stepCannonballs(game: Game, dt: number): void {
  for (const e of each(game, 'pos', 'motion', 'flight', 'cannonball')) {
    older(e.flight, dt);
    // Anything that stops shot, in the stretch it crosses this step, stops it there.
    const wall = firstObstacleBetween(game, e.pos.x, e.pos.y, e.pos.x + e.motion.vx * dt, e.pos.y + e.motion.vy * dt, 'shot');
    if (wall) {
      game.events.push({ type: 'thud', x: wall.x, y: wall.y });
      remove(e);
      continue;
    }
    shift(e.pos, e.motion.vx * dt, e.motion.vy * dt);
    const { x, y } = e.pos;

    const struck = ships(game).find((s) => s.id !== e.cannonball.from && s.hull.sinking === 0 && pointInHull(s, x, y));
    if (struck) {
      game.events.push({ type: 'hit', x, y });
      const from = ships(game).find((o) => o.id === e.cannonball.from);
      damageShip(game, struck, def(e, 'cannonball').damage, from ? ownerOf(game, from) : null);
    } else if (distanceToNearestShoreline(x, y) < 0) game.events.push({ type: 'thud', x, y });
    else if (spent(e.flight)) game.events.push({ type: 'splash', x, y });
    else continue;
    remove(e);
  }
}
