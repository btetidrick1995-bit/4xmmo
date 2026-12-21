import { byId, create, each, remove } from '../entities.ts';
import { ownerOf } from '../game.ts';
import type { Game } from '../game.ts';
import { distanceToNearestShoreline } from '../islands.ts';
import { kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { damageBuilding } from './building.ts';
import type { BuildingEntity } from './building.ts';
import { older, spent } from './flight.ts';
import { firstObstacleBetween } from './footprint.ts';
import { shift } from './pos.ts';
import { damageShip, hullMetBetween, ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Cannonball: shot from a ship's gun. It flies straight, and holes the first ship it meets,
// other than the one that fired it. It flies over land and sea alike, and whatever stands in
// the way of shot stops it. It comes down where it was aimed, or as far off as its gun throws.

export interface CannonballDef {
  /** What one takes off the hull of a ship it hits, from a gun that makes no more of it than that. */
  damage: number;
}

export interface Cannonball {
  /** The ship that fired it, by id: it cannot hit her, and her owner is credited with what it sinks. */
  from: number;
  /** What it takes off the hull of a ship it hits: the damage of its kind, times the power of the gun it came from. */
  damage: number;
}

/** A gun goes off: a ball leaves this point at this speed, to fly for `life` seconds. `power` is the gun's: how much it makes of its shot. */
export function fireCannonball(game: Game, from: Ship, x: number, y: number, vx: number, vy: number, life: number, kind: KindId = 'cannonball', power = 1): void {
  const damage = kindDef(kind).cannonball!.damage * power;
  create(game, kind, { pos: { x, y }, motion: { vx, vy }, flight: { age: 0, life }, cannonball: { from: from.id, damage } });
}

/** Every cannonball flies on, and stops at the first ship it meets, at land, at anything in its way, or when it is spent. */
export function stepCannonballs(game: Game, dt: number): void {
  // Looked for only when there is a ball to ask for, and once for all of them.
  let all: Ship[] | null = null;
  for (const e of each(game, 'pos', 'motion', 'flight', 'cannonball')) {
    older(e.flight, dt);
    const x0 = e.pos.x;
    const y0 = e.pos.y;
    const x1 = x0 + e.motion.vx * dt;
    const y1 = y0 + e.motion.vy * dt;
    // Anything that stops shot, in the stretch it crosses this step, stops it there.
    const wall = firstObstacleBetween(game, x0, y0, x1, y1, 'shot');
    const dir = Math.atan2(e.motion.vy, e.motion.vx);
    if (wall) {
      const target = byId(game, wall.id);
      game.events.push({ type: 'impact', x: wall.x, y: wall.y, shot: e.kind, surface: 'structure', dir, on: target?.kind });
      if (target?.building) damageBuilding(game, target as BuildingEntity, e.cannonball.damage);
      remove(e);
      continue;
    }
    shift(e.pos, e.motion.vx * dt, e.motion.vy * dt);

    // The first ship along the stretch it crossed, other than the one that fired it.
    all ??= ships(game);
    let struck: Ship | null = null;
    let at = { x: x1, y: y1 };
    let nearest = Infinity;
    for (const s of all) {
      if (s.id === e.cannonball.from || s.hull.sinking > 0) continue;
      const met = hullMetBetween(s, x0, y0, x1, y1);
      if (!met) continue;
      const gone = (met.x - x0) ** 2 + (met.y - y0) ** 2;
      if (gone < nearest) {
        nearest = gone;
        struck = s;
        at = met;
      }
    }

    if (struck) {
      game.events.push({ type: 'impact', x: at.x, y: at.y, shot: e.kind, surface: 'hull', dir, ship: struck.id });
      const from = all.find((o) => o.id === e.cannonball.from);
      damageShip(game, struck, e.cannonball.damage, from ? ownerOf(game, from) : null);
    } else if (spent(e.flight)) {
      // It comes down where it was aimed, on the land or in the sea; that is the one time the shoreline is asked.
      game.events.push({ type: 'impact', x: x1, y: y1, shot: e.kind, surface: distanceToNearestShoreline(x1, y1) < 0 ? 'land' : 'water', dir });
    } else continue;
    remove(e);
  }
}
