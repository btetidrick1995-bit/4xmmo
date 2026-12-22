import { byId } from '../entities.ts';
import type { Entity } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { clamp, wrapAngle } from '../math.ts';
import { gunReach, orderFire, shotSpeed } from '../components/guns.ts';
import type { Ship } from '../components/hull.ts';
import type { Intent } from '../components/intent.ts';
import { castOff } from '../components/mooring.ts';
import { avoidLand } from '../components/patrol.ts';
import { speed } from '../components/motion.ts';
import { orderSail, SAIL_NOTCHES, topSpeed } from '../components/sails.ts';

// The attack order: sink a ship. Only a ship with guns can carry it out so far. She casts
// off if she is tied up, chases under full sail, and as she comes into range turns to put
// the other ship on her beam and shortens sail. Her guns fire when the other ship is in
// range and can be swung to bear on it. The order is done when the other ship goes down or is gone.
// A ship with no gun on any of her mounts cannot carry it out, and for her it is done at once.
// It is fought with her guns alone. Her torpedo tubes, if she has any, are never fired by it and
// count for nothing in it: a ship with tubes and no gun cannot carry it out either.
//
// She does not keep clear of ships in her line of fire, does not give up a chase she is
// losing, and like the move order does not find her way round an island.

export interface AttackOrder {
  do: 'attack';
  /** The ship to sink, by id. */
  target: number;
}

// These three are parts of the reach of her guns, which is that of whichever of them throws least far.
/** Further off than this she chases bow on; nearer, she starts to turn her side to the other ship. */
const CLOSE = 0.75;
/** From this near she holds the other ship square on her beam. */
const ABEAM = 0.5;
/** In range she carries sail for this much more than the other ship is making, in metres a second. */
const KEEP_UP = 0.5;
/** She fires from no further than this, so that shot does not fall short. */
const FIRE = 0.9;

/** The ship an attack order names, if she is still there to be attacked by this unit. */
export function attackTarget(world: World, e: Entity, order: AttackOrder): Ship | null {
  const t = byId(world, order.target);
  if (!t?.hull || !t.health || !t.pos || t === e || t.hull.sinking > 0) return null;
  // Not one of her own side.
  if (t.owner !== undefined && t.owner === e.owner) return null;
  return t as Ship;
}

/** May this be ordered at all? Checked when the order is given, and again each tick it is carried out. */
export function canAttack(world: World, e: Entity, order: AttackOrder): boolean {
  // Every range below is measured in reaches of her guns, so she must have one fitted. A torpedo tube is not one.
  return !!e.sails && !!e.hull && !!e.guns && gunReach(e as Ship, 'gun') > 0 && attackTarget(world, e, order) !== null;
}

/** Carry the order out for one tick, by writing the unit's intent and firing what bears. True when there is no more to do. */
export function stepAttack(game: Game, e: Entity & { intent: Intent }, order: AttackOrder): boolean {
  if (!canAttack(game, e, order)) return true;
  const ship = e as Ship;
  const target = attackTarget(game, e, order)!;
  if (ship.mooring) castOff(ship);

  // Aim at where the other ship will be when shot gets there. Shot leaves at the speed of the gun whatever way she is going.
  const reach = gunReach(ship, 'gun');
  const gap = Math.hypot(target.pos.x - ship.pos.x, target.pos.y - ship.pos.y);
  const flight = gap / shotSpeed(ship, 'gun');
  const dx = target.pos.x + target.motion.vx * flight - ship.pos.x;
  const dy = target.pos.y + target.motion.vy * flight - ship.pos.y;
  const range = Math.hypot(dx, dy) / reach;

  // In the ship's own frame: how far out to starboard the aim point lies, which side she turns to face it.
  const abeam = -dx * Math.sin(ship.heading) + dy * Math.cos(ship.heading);
  // Her turrets are kept on the other ship as she closes, so that they are ready when she is in range.
  e.intent.aimAt = { x: ship.pos.x + dx, y: ship.pos.y + dy };
  // Within range, whatever guns can bear on it fire.
  if (range < FIRE) orderFire(ship, ship.pos.x + dx, ship.pos.y + dy, 'gun');

  // Chasing, all the sail she has. In range, the least that keeps up with the other ship, so she neither runs past nor is left behind.
  let notch = SAIL_NOTCHES;
  if (range <= CLOSE) {
    const pace = speed(target.motion) + KEEP_UP;
    notch = 1;
    while (notch < SAIL_NOTCHES && topSpeed(ship, notch / SAIL_NOTCHES) < pace) notch++;
  }
  orderSail(ship.sails, notch);
  e.intent.anchor = false;
  const dodge = avoidLand(ship, game, range * reach);
  if (dodge !== 0) {
    e.intent.turn = dodge;
    return false;
  }
  // Far off she steers for the other ship. As the range closes she turns away, to whichever side is the shorter turn, until she is beam on.
  const swing = (clamp((CLOSE - range) / (CLOSE - ABEAM), 0, 1) * Math.PI) / 2;
  const bearing = Math.atan2(dy, dx);
  const want = bearing + (abeam > 0 ? -swing : swing);
  e.intent.turn = clamp(wrapAngle(want - ship.heading) * 2, -1, 1);
  return false;
}
