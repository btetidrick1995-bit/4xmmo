import type { Game } from '../game.ts';
import { def } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { GUNS } from '../kinds/guns.ts';
import type { GunId } from '../kinds/guns.ts';
import { fireCannonball } from './cannonball.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Guns: a ship's guns. Each stands at a place on her, faces a way, and loads on its own.
// What a gun is (how long it takes to load, how far it throws, what it fires) is its row in
// `kinds/guns.ts`. A side is ordered to fire, and its guns go off one after another from the
// bow rather than all at once.

/** Where one gun stands on a ship, and which it is. */
export interface Mount {
  /** Where it stands, in metres forward of midships and to starboard of her middle line. */
  x: number;
  y: number;
  /** The way it fires, in radians clockwise from her bow: negative to port, positive to starboard. */
  face: number;
  gun: GunId;
}

export interface GunsDef {
  /** Every gun she has. */
  mounts: Mount[];
}

/** One gun's state. */
export interface Gun {
  /** Seconds until it is loaded again (0 = ready). */
  reload: number;
  /** Seconds until it fires, if it has been ordered to; -1 if it has not. */
  fireIn: number;
}

/** A ship's guns, one for each of the mounts in her kind, in the same order. */
export type Guns = Gun[];

export type Side = 0 | 1; // 0 = port, 1 = starboard

/** Seconds from one gun of a side to the next, as they go off. */
const RIPPLE = 0.09;

/** The cannon's numbers, for what does not yet ask a ship's own guns: the attack order's aim and the fans drawn for the player. */
export const MUZZLE_SPEED = GUNS.cannon.speed;
export const GUN_RANGE = GUNS.cannon.range;
export const GUN_SPREAD = GUNS.cannon.spread;

/** Guns for a ship new to the world: all loaded. */
export function loaded(d: GunsDef): Guns {
  return d.mounts.map(() => ({ reload: 0, fireIn: -1 }));
}

/** Everything loaded and nothing about to fire, at once: for a ship made new again. */
export function makeReady(guns: Guns): void {
  for (const g of guns) {
    g.reload = 0;
    g.fireIn = -1;
  }
}

/** Which side a mount is on: port if it faces to port, starboard if to starboard. Nothing for one that faces fore or aft. */
export function sideOf(m: Mount): Side | null {
  return m.face < 0 ? 0 : m.face > 0 ? 1 : null;
}

/** The indexes of a ship's mounts that are on a side, bow first. */
function onSide(ship: Ship, side: Side): number[] {
  const { mounts } = def(ship, 'guns');
  return mounts.flatMap((m, i) => (sideOf(m) === side ? [i] : [])).sort((a, b) => mounts[b].x - mounts[a].x);
}

/** How ready a side is to fire, 0 to 1: the average of its guns, each as far loaded as it is. */
export function sideLoaded(ship: Ship, side: Side): number {
  const mine = onSide(ship, side);
  if (!mine.length) return 0;
  const { mounts } = def(ship, 'guns');
  let total = 0;
  for (const i of mine) total += ship.guns[i].fireIn >= 0 ? 0 : 1 - ship.guns[i].reload / GUNS[mounts[i].gun].reload;
  return total / mine.length;
}

/** Order a side to fire: every gun on it that is loaded goes off in turn, bow first. Returns false if there was none to. */
export function orderFire(ship: Ship, side: Side): boolean {
  if (ship.hull.sinking > 0) return false;
  let n = 0;
  for (const i of onSide(ship, side)) {
    const g = ship.guns[i];
    if (g.reload > 0 || g.fireIn >= 0) continue;
    g.fireIn = n++ * RIPPLE;
  }
  return n > 0;
}

/** Every ship's guns: one that is loading loads, and one that has been ordered to fire fires when its time comes. */
export function stepGuns(game: Game, dt: number): void {
  for (const s of ships(game)) {
    const { mounts } = def(s, 'guns');
    for (let i = 0; i < mounts.length; i++) {
      const g = s.guns[i];
      if (g.reload > 0) g.reload = Math.max(0, g.reload - dt);
      if (g.fireIn < 0) continue;
      g.fireIn -= dt;
      if (g.fireIn > 0) continue;
      fireGun(game, s, mounts[i]);
      g.fireIn = -1;
      g.reload = GUNS[mounts[i].gun].reload;
    }
  }
}

function fireGun(game: Game, ship: Ship, m: Mount): void {
  const gun = GUNS[m.gun];
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const x = ship.pos.x + fx * m.x - fy * m.y;
  const y = ship.pos.y + fy * m.x + fx * m.y;
  const dir = ship.heading + m.face + (game.rng() * 2 - 1) * gun.spread;
  const speed = gun.speed * (1 + (game.rng() - 0.5) * 0.08);
  const flight = (gun.range / gun.speed) * (1 + (game.rng() - 0.5) * 0.1);
  fireCannonball(game, ship, x, y, ship.motion.vx + Math.cos(dir) * speed, ship.motion.vy + Math.sin(dir) * speed, flight, gun.shot as KindId);
  game.events.push({ type: 'fire', x, y, dir });
}
