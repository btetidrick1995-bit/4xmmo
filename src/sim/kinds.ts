import type { BodyDef } from './components/body.ts';
import type { BuildingDef } from './components/building.ts';
import type { BurstDef } from './components/burst.ts';
import type { CannonballDef } from './components/cannonball.ts';
import type { CreatureDef } from './components/creature.ts';
import type { DriftDef } from './components/drift.ts';
import { LAYERS } from './components/footprint.ts';
import type { FootprintDef } from './components/footprint.ts';
import type { GunsDef, MountType } from './components/guns.ts';
import type { HullDef } from './components/hull.ts';
import type { HealthDef } from './components/health.ts';
import type { LootDef } from './components/loot.ts';
import type { PatrolDef } from './components/patrol.ts';
import type { PierDef } from './components/pier.ts';
import type { ResourceDef } from './components/resource.ts';
import type { SailsDef } from './components/sails.ts';
import type { StorageDef } from './components/storage.ts';
import type { SupplyDef } from './components/supply.ts';
import type { StackDef } from './components/stack.ts';
import type { BreakageDef } from './components/breakage.ts';
import type { TorpedoDef } from './components/torpedo.ts';
import type { Entity } from './entities.ts';
import { each } from './entities.ts';
import type { Component, With } from './entities.ts';
import type { World } from './game.ts';
import { ITEMS } from './items.ts';
import { BUILDINGS } from './kinds/buildings.ts';
import { CREATURES } from './kinds/creatures.ts';
import { NATURE } from './kinds/nature.ts';
import { DROPS } from './kinds/drops.ts';
import { PEOPLE } from './kinds/people.ts';
import { PROJECTILES } from './kinds/projectiles.ts';
import { AMMO, GUNS } from './kinds/guns.ts';
import type { GunDef } from './kinds/guns.ts';
import { partDef, RUDDERS, SAILCLOTH } from './kinds/parts.ts';
import { SHIPS } from './kinds/ships.ts';

// Kinds: the sorts of entity there are. A kind is data, written once and never changed while
// the game runs. It says which components that sort of thing has, and gives each its numbers.
// A new kind is a new row in one of the tables in kinds/; no rule needs to change for it.

/** Which painter draws it, on the client. Nothing else about how a kind looks is kept here. */
export type Family = 'drop' | 'cannonball' | 'shell' | 'torpedo' | 'shot' | 'grenade' | 'creature' | 'building' | 'ship' | 'person' | 'tree' | 'rock';

export interface KindDef {
  /** What to call one of them. */
  name: string;
  family: Family;

  // One optional field for each component that has numbers. Each is described in its own file in components/.
  body?: BodyDef;
  breakage?: BreakageDef;
  building?: BuildingDef;
  burst?: BurstDef;
  cannonball?: CannonballDef;
  creature?: CreatureDef;
  drift?: DriftDef;
  footprint?: FootprintDef;
  guns?: GunsDef;
  health?: HealthDef;
  hull?: HullDef;
  loot?: LootDef;
  patrol?: PatrolDef;
  pier?: PierDef;
  resource?: ResourceDef;
  sails?: SailsDef;
  storage?: StorageDef;
  supply?: SupplyDef;
  stack?: StackDef;
  torpedo?: TorpedoDef;
}

/** Every kind there is, by id. */
export const KINDS = { ...DROPS, ...AMMO, ...PROJECTILES, ...CREATURES, ...BUILDINGS, ...NATURE, ...SHIPS, ...PEOPLE } satisfies Record<string, KindDef>;
export type KindId = keyof typeof KINDS;

/** The most circles a hull may have: every question asked of a hull goes through each of them. */
export const MAX_HULL_CIRCLES = 16;

/** A kind, by id, as any kind: every component it might have is there to ask for. */
export function kindDef(kind: KindId): KindDef {
  return KINDS[kind];
}

/**
 * A component's numbers for this entity's kind. For a system that has asked for entities with
 * that component, so the kind is known to have it; anything else is a mistake in a kind, and throws.
 */
export function def<K extends Exclude<keyof KindDef, 'name' | 'family'>>(entity: { kind: KindId }, component: K): NonNullable<KindDef[K]> {
  const found = (KINDS[entity.kind] as KindDef)[component];
  if (!found) throw new Error(`kind '${entity.kind}' has no ${component}`);
  return found;
}

/** Does this entity's kind have the component? For components that are only numbers, which an entity holds nothing for. */
export function has(entity: Entity, component: Exclude<keyof KindDef, 'name' | 'family'>): boolean {
  return (KINDS[entity.kind] as KindDef)[component] !== undefined;
}

/** Every entity of a family that has all of these components, oldest first. For the client, which draws by family. */
export function* eachOf<K extends Component>(world: World, family: Family, ...has: K[]): Generator<With<K>> {
  for (const e of each(world, ...has)) if ((KINDS[e.kind] as KindDef).family === family) yield e;
}

/** Every sort of mount and of gun there is, for `checkKinds` to hold a row against. */
const MOUNT_TYPES: readonly MountType[] = ['gun', 'turret', 'tube'];

/**
 * What is wrong with the kinds as written, one line each; nothing if all is well. The server
 * will not start with a kind that fails, so a mistake is found then and not when one first appears.
 */
export function checkKinds(): string[] {
  const wrong: string[] = [];
  for (const [id, kind] of Object.entries(KINDS) as [string, KindDef][]) {
    const say = (what: string) => wrong.push(`${id}: ${what}`);
    if (!kind.name) say('has no name');
    if (kind.body && !(kind.body.radius > 0)) say('body.radius must be more than 0');
    if (kind.health && !(kind.health.max > 0)) say('health.max must be more than 0');
    if (kind.creature) {
      if (!kind.health) say('a creature needs health');
      if (!kind.body) say('a creature needs a body');
      const { speed, damage, reach, windup, cooldown, aggro, leash } = kind.creature;
      if (![speed, damage, reach, windup, cooldown, aggro, leash].every((n) => n > 0)) say('every number of a creature must be more than 0');
    }
    for (const roll of kind.loot?.rolls ?? []) {
      if (!(roll.item in ITEMS)) say(`loot names an item that does not exist: ${roll.item}`);
      if (!(roll.chance > 0 && roll.chance <= 1)) say(`loot of ${roll.item}: chance must be more than 0 and at most 1`);
      if (!(Number.isInteger(roll.min) && Number.isInteger(roll.max) && roll.min >= 1 && roll.max >= roll.min)) say(`loot of ${roll.item}: min and max must be whole numbers, 1 or more, min no more than max`);
    }
    if (kind.building) {
      const { cost, site, upgradeTo } = kind.building;
      for (const [item, n] of Object.entries(cost)) {
        if (!(item in ITEMS)) say(`building.cost names an item that does not exist: ${item}`);
        if (!(Number.isInteger(n) && n! >= 1)) say(`building.cost of ${item} must be a whole number, 1 or more`);
      }
      if (site === 'shore' && !kind.pier) say('a building on a shore needs a pier');
      if (site === 'land' && !kind.footprint) say('a building on land needs a footprint');
      const to = upgradeTo === undefined ? undefined : (KINDS as Record<string, KindDef>)[upgradeTo];
      if (upgradeTo !== undefined && !to?.building) say(`building.upgradeTo names a kind that is not a building: ${upgradeTo}`);
      else if (to && to.building!.site !== site) say(`building.upgradeTo names a kind that stands somewhere else: ${upgradeTo}`);
    }
    if (kind.hull && !(kind.hull.length > 0 && kind.hull.beam > 0)) say('hull.length and hull.beam must be more than 0');
    if (kind.hull && !(kind.hull.height > 0)) say('hull.height must be more than 0');
    if (kind.hull?.circles) {
      const { circles } = kind.hull;
      if (!circles.length || circles.length > MAX_HULL_CIRCLES) say(`hull.circles must have from 1 to ${MAX_HULL_CIRCLES} circles`);
      if (!circles.every(([x, y, r]) => Number.isFinite(x) && Number.isFinite(y) && r > 0)) say('every circle of a hull needs a place and a radius of more than 0');
    }
    if (kind.hull?.wheel !== undefined && !(Math.abs(kind.hull.wheel) < kind.hull.length / 2)) say(`hull.wheel must be within her length: ${kind.hull.wheel}`);
    if (kind.hull?.price !== undefined && !(Number.isFinite(kind.hull.price) && kind.hull.price >= 0)) say(`hull.price must be a number, 0 or more: ${kind.hull.price}`);
    for (const better of kind.hull?.upgradeTo ?? []) {
      const to = (KINDS as Record<string, KindDef>)[better];
      if (!to?.hull || better === id) say(`hull.upgradeTo names a kind that is not another ship: ${better}`);
      else if (!(Number.isFinite(to.hull.price) && to.hull.price! >= 0)) say(`hull.upgradeTo names a ship that has no price: ${better}`);
    }
    if (kind.sails) {
      if (!kind.hull) say('sails need a hull');
      const { speed, accel, turn, masts } = kind.sails;
      if (![speed, accel, turn].every((n) => n > 0)) say('sails.speed, sails.accel and sails.turn must be more than 0');
      // A ship with no masts is one that is driven by an engine: her sails row is then how she steams.
      if (!masts.every((m) => m.yard > 0)) say('every yard needs a width of more than 0');
      const { standard } = kind.sails;
      if (standard && !partDef('cloth', standard.cloth)) say(`sails.standard names a cloth that does not exist: ${standard.cloth}`);
      if (standard && !partDef('rudder', standard.rudder)) say(`sails.standard names a rudder that does not exist: ${standard.rudder}`);
    }
    if (kind.guns) {
      if (!kind.hull) say('guns need a hull');
      for (const m of kind.guns.mounts) {
        // A mount that names no standard gun is empty on a new ship, and there is nothing of it to check.
        if (m.standard !== undefined) {
          if (!(m.standard in GUNS)) say(`a mount names a gun that does not exist: ${m.standard}`);
          else if ((GUNS[m.standard] as GunDef).type !== m.type) say(`a mount carries as standard a gun that is not the sort it takes: ${m.standard}`);
          else if (GUNS[m.standard].size > m.takes) say(`a mount has no room for the gun it carries as standard: ${m.standard}`);
        }
        if (!MOUNT_TYPES.includes(m.type)) say(`every mount takes a gun, a turret or a tube: ${m.type}`);
        if (![1, 2, 3].includes(m.takes)) say('every mount takes a gun of size 1, 2 or 3');
        if (![m.x, m.y, m.face].every(Number.isFinite) || !(m.arc > 0 && m.arc <= Math.PI)) say('every mount needs a place, a way it faces, and an arc of more than 0 and at most half a turn');
      }
    }
    if (kind.patrol) {
      if (!kind.sails || !kind.health || !kind.storage) say('a ship that patrols needs sails, health and storage');
      const [least, most] = kind.patrol.cargo;
      if (!(kind.patrol.weight > 0)) say('patrol.weight must be more than 0');
      if (!(least >= 0 && most >= least)) say('patrol.cargo must be the least and then the most, neither below 0');
    }
    if (kind.storage && !(kind.storage.capacity > 0)) say('storage.capacity must be more than 0');
    if (kind.supply && !(kind.supply.range > 0)) say('supply.range must be more than 0');
    if (kind.footprint && !(kind.footprint.radius > 0 && kind.footprint.size.every((n) => n > 0))) say('footprint.size and footprint.radius must be more than 0');
    if (kind.resource) {
      if (!kind.health) say('a resource needs health, which is how much work it takes');
      if (!kind.footprint) say('a resource needs a footprint');
      if (!(kind.resource.gives in ITEMS)) say(`a resource gives an item that does not exist: ${kind.resource.gives}`);
      if (!(kind.resource.qty > 0 && kind.resource.regrows > 0)) say('resource.qty and resource.regrows must be more than 0');
    }
    if (kind.footprint && !kind.footprint.blocks.every((l) => LAYERS.includes(l))) say('footprint.blocks names a layer there is not');
    if (kind.burst && !(kind.burst.radius > 0 && kind.burst.damage > 0)) say('burst.radius and burst.damage must be more than 0');
    if (kind.cannonball && !(kind.cannonball.damage > 0 && kind.cannonball.hole > 0)) say('cannonball.damage and cannonball.hole must be more than 0');
    if (kind.torpedo && !(kind.torpedo.damage > 0 && kind.torpedo.hole > 0)) say('torpedo.damage and torpedo.hole must be more than 0');
    if (kind.breakage && !kind.hull) say('only a ship has breakage');
    if (!(kind.breakage?.also ?? []).every((s) => s.health > 0 && s.r > 0 && s.top > 0)) say('everything in breakage.also needs a radius, a top and a health of more than 0');
    if (kind.drift && !(kind.drift.drag >= 0)) say('drift.drag must be 0 or more');
    if (kind.stack) {
      const { life, settle, bundle } = kind.stack;
      if (!(life > 0)) say('stack.life must be more than 0');
      if (!(settle >= 0 && settle < life)) say('stack.settle must be between 0 and stack.life');
      if (!(Number.isInteger(bundle) && bundle >= 1)) say('stack.bundle must be a whole number, 1 or more');
    }
  }
  for (const [id, gun] of Object.entries(GUNS) as [string, GunDef][]) {
    if (!gun.name) wrong.push(`gun ${id}: it needs a name`);
    if (!MOUNT_TYPES.includes(gun.type)) wrong.push(`gun ${id}: it must be a gun, a turret or a tube: ${gun.type}`);
    if (gun.barrels !== undefined && !(Number.isInteger(gun.barrels) && gun.barrels >= 1)) wrong.push(`gun ${id}: its barrels must be a whole number, 1 or more: ${gun.barrels}`);
    if (![1, 2, 3].includes(gun.size)) wrong.push(`gun ${id}: its size must be 1, 2 or 3`);
    if (!(Number.isFinite(gun.length) && gun.length > 0)) wrong.push(`gun ${id}: its length must be a number above 0`);
    const better = gun.upgradeTo !== undefined ? (GUNS as Record<string, GunDef>)[gun.upgradeTo] : undefined;
    if (gun.upgradeTo !== undefined && (!better || better.size !== gun.size || gun.upgradeTo === id)) wrong.push(`gun ${id}: what it is changed for must be another gun of the same size: ${gun.upgradeTo}`);
    if (!(Number.isFinite(gun.price) && gun.price >= 0)) wrong.push(`gun ${id}: its price must be a number, 0 or more: ${gun.price}`);
    if (!(gun.reload > 0 && gun.speed > 0 && gun.range > 0 && gun.power > 0 && gun.spread >= 0)) wrong.push(`gun ${id}: reload, speed, range and power must be more than 0, and spread 0 or more`);
    if (gun.swing !== undefined && !(gun.swing > 0)) wrong.push(`gun ${id}: how fast it swings must be more than 0: ${gun.swing}`);
    const shot = (KINDS as Record<string, KindDef>)[gun.shot];
    if (!shot?.cannonball && !shot?.torpedo) wrong.push(`gun ${id}: it fires a kind that is neither a cannonball nor a torpedo: ${gun.shot}`);
  }
  for (const [id, cloth] of Object.entries(SAILCLOTH)) {
    if (!cloth.name) wrong.push(`sailcloth ${id}: it needs a name`);
    if (!(Number.isFinite(cloth.price) && cloth.price >= 0)) wrong.push(`sailcloth ${id}: its price must be a number, 0 or more: ${cloth.price}`);
    if (!(cloth.speed > 0 && cloth.accel > 0)) wrong.push(`sailcloth ${id}: speed and accel must be more than 0`);
  }
  for (const [id, rudder] of Object.entries(RUDDERS)) {
    if (!rudder.name) wrong.push(`rudder ${id}: it needs a name`);
    if (!(Number.isFinite(rudder.price) && rudder.price >= 0)) wrong.push(`rudder ${id}: its price must be a number, 0 or more: ${rudder.price}`);
    if (!(rudder.turn > 0)) wrong.push(`rudder ${id}: turn must be more than 0`);
  }
  return wrong;
}
