import type { Cost } from '../components/building.ts';
import type { Mount } from '../components/guns.ts';

// Guns: what a ship's gun is. A gun is a row here, and a ship's guns name the row each stands
// on: how long it takes to load, how fast and how far it throws what it fires, how wide it
// strays, and which kind of shot it fires. Where a gun stands on the ship is for the ship's row.

/** How big a gun is, and how big a gun a mount has room for: 1 is small, 2 medium, 3 large. */
export type GunSize = 1 | 2 | 3;

export interface GunDef {
  /** What a player is shown it as. */
  name: string;
  /** How big it is. It goes only on a mount that takes a gun this big or bigger. */
  size: GunSize;
  /** The materials it takes to have one fitted, out of the hold of the ship it goes on. */
  cost: Cost;
  /** How much it makes of its shot: what a hit takes off a hull is the shot's damage times this. 1 for a plain gun, more for a better one. */
  power: number;
  /** Seconds to load it again after it has fired. */
  reload: number;
  /** How fast shot leaves it, in metres a second. */
  speed: number;
  /** How far shot flies before it comes down, in metres. */
  range: number;
  /** Half-angle of the random scatter of each shot, in radians. */
  spread: number;
  /** The id of the kind of shot it fires: a kind that has a `cannonball`. `checkKinds` sees that it is one. */
  shot: string;
}

/** How fast shot leaves any of them, in metres a second. */
const SPEED = 120;

/**
 * Every gun there is. The bigger the gun, the further it throws and the harder its shot hits,
 * and the longer it takes to load: each does about as much in a minute as the others.
 */
export const GUNS = {
  'light-cannon': { name: 'Light cannon', size: 1, cost: { iron: 2 }, power: 1, reload: 4, speed: SPEED, range: 170, spread: 0.035, shot: 'light-cannonball' },
  cannon: { name: 'Cannon', size: 2, cost: { iron: 4, timber: 2 }, power: 1, reload: 6, speed: SPEED, range: 228, spread: 0.035, shot: 'cannonball' },
  'heavy-cannon': { name: 'Heavy cannon', size: 3, cost: { iron: 8, timber: 4 }, power: 1, reload: 9, speed: SPEED, range: 260, spread: 0.035, shot: 'heavy-cannonball' },
} satisfies Record<string, GunDef>;

export type GunId = keyof typeof GUNS;

/**
 * A broadside: one gun at each place along the ship, on the rail of each side, facing
 * straight out and able to swing about 35 degrees either way. `at` is how far forward of
 * midships each stands, and `beam` is how wide the ship is where they stand. Each mount has
 * room for the gun named and for any smaller, and for none bigger.
 */
export function broadside(gun: GunId, at: number[], beam: number): Mount[] {
  return at.flatMap((x) => [
    { x, y: -beam / 2, face: -Math.PI / 2, arc: 0.6, takes: GUNS[gun].size, standard: gun },
    { x, y: beam / 2, face: Math.PI / 2, arc: 0.6, takes: GUNS[gun].size, standard: gun },
  ]);
}
