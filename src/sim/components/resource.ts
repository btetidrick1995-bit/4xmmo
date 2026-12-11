import { create, each, remove } from '../entities.ts';
import type { Entity, With } from '../entities.ts';
import type { Game } from '../game.ts';
import { addItem } from '../items.ts';
import type { ItemId } from '../items.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { wrapAngle } from '../math.ts';
import { distanceToNearestObstacle } from './footprint.ts';
import { hurt, unhurt } from './health.ts';
import { dropItems } from './stack.ts';
import { sources } from './supply.ts';

// Resource: something that can be worked until it gives up what it is made of. A tree is
// felled for timber, a rock broken for stone. How much work one takes is its health. When it
// is spent it goes from the world, and comes back where it stood after a time. It is only
// numbers: what it has left is its health.
//
// Everyone has an axe and a pickaxe to hand, as everyone has a hammer: they are not things
// carried, because a pack is sized to hold one weapon and a few pocketfuls and no more. What a
// resource is made of is kept, so that tools which are carried, and are better at one
// material than another, can be told apart when there are some.

/** What a resource is made of. */
export type Material = 'wood' | 'stone';

export interface ResourceDef {
  /** What it is made of. */
  material: Material;
  /** What it gives when it is spent, and how many. */
  gives: ItemId;
  qty: number;
  /** Seconds after it is spent until another stands where it stood. */
  regrows: number;
}

/** Something spent, waiting to come back: what kind, where, and the time on the world's clock when it is due. */
export interface Regrowth {
  at: number;
  kind: KindId;
  x: number;
  y: number;
}

/** What one blow takes off the health of what it lands on. */
const BLOW = 34;
/** A tool reaches this far from the middle of whoever swings it to the edge of what it works on, in metres. */
const REACH = 1.6;
/** What lies within this of where they face is worked on, in radians. */
const ARC = (70 * Math.PI) / 180;
/** If something stands where one is due to come back, it waits this many seconds and tries again. */
const WAIT = 30;

type ResourceEntity = With<'pos' | 'health'>;

/** Every resource standing in the world. */
function resources(game: Game): ResourceEntity[] {
  return [...each(game, 'pos', 'health')].filter((e) => kindDef(e.kind).resource);
}

/** Put a thing that stands of its own accord into the world: a tree, a rock. Whole, if it is one that can be worked. */
export function sprout(game: Game, kind: KindId, x: number, y: number): Entity {
  const health = kindDef(kind).health;
  return create(game, kind, health ? { pos: { x, y }, health: unhurt(health) } : { pos: { x, y } });
}

/** What a resource gives goes into the nearest store that serves the spot and has room: a ship lying by, a storehouse. What no store takes is left lying there. */
function deliver(game: Game, x: number, y: number, item: ItemId, qty: number): void {
  for (const store of sources(game, { x, y })) qty -= addItem(store, item, qty);
  if (qty > 0) dropItems(game, x, y, item, qty, 1);
}

/**
 * Someone swings at what is in front of them, and the blow lands on each resource in reach.
 * One that is spent gives up what it is made of, goes from the world, and is put down to come back.
 */
export function work(game: Game, by: With<'pos' | 'heading'>): void {
  for (const e of resources(game)) {
    const dx = e.pos.x - by.pos.x;
    const dy = e.pos.y - by.pos.y;
    if (Math.hypot(dx, dy) - def(e, 'footprint').size[0] / 2 > REACH) continue;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - by.heading)) > ARC) continue;
    const resource = def(e, 'resource');
    const spent = hurt(e.health, BLOW);
    game.events.push({ type: spent ? 'felled' : 'chop', x: e.pos.x, y: e.pos.y });
    if (!spent) continue;
    deliver(game, e.pos.x, e.pos.y, resource.gives, resource.qty);
    remove(e);
    regrowLater(game, { at: game.time + resource.regrows, kind: e.kind, x: e.pos.x, y: e.pos.y });
  }
}

/** Put something down to come back. The queue is kept in the order they are due, soonest first. */
function regrowLater(game: Game, due: Regrowth): void {
  let i = game.regrowth.length;
  while (i > 0 && game.regrowth[i - 1].at > due.at) i--;
  game.regrowth.splice(i, 0, due);
}

/** Everything whose time has come stands again where it stood, unless something is now in its way. */
export function stepRegrowth(game: Game): void {
  while (game.regrowth.length > 0 && game.regrowth[0].at <= game.time) {
    const due = game.regrowth.shift()!;
    const room = kindDef(due.kind).footprint!.size[0] / 2;
    if (distanceToNearestObstacle(game, due.x, due.y, 'ground') < room) regrowLater(game, { ...due, at: game.time + WAIT });
    else sprout(game, due.kind, due.x, due.y);
  }
}
