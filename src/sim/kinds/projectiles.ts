import type { KindDef } from '../kinds.ts';

// What flies: shot from a gun, loosed from a weapon, thrown by hand. And the torpedo, which is launched as shot is and runs through the water.

export const PROJECTILES = {
  /** What a cannon fires. */
  cannonball: {
    name: 'Cannonball',
    family: 'cannonball',
    cannonball: { damage: 8 },
  },
  /** What a light cannon fires. */
  'light-cannonball': {
    name: 'Light cannonball',
    family: 'cannonball',
    cannonball: { damage: 5 },
  },
  /** What a heavy cannon fires. */
  'heavy-cannonball': {
    name: 'Heavy cannonball',
    family: 'cannonball',
    cannonball: { damage: 12 },
  },
  /** What a deck gun fires. It flies and is drawn as a cannonball is. */
  shell: {
    name: 'Shell',
    family: 'cannonball',
    cannonball: { damage: 9 },
  },
  /** What a torpedo tube launches. It runs through the water, where the others fly. */
  torpedo: {
    name: 'Torpedo',
    family: 'torpedo',
    torpedo: { damage: 40 },
  },
  /** What a hand weapon looses: a ball, a pellet or an arrow, according to the weapon. */
  shot: {
    name: 'Shot',
    family: 'shot',
  },
  /** Thrown by hand. It does half of what a cannonball does, to every ship in reach of where it goes off. */
  grenade: {
    name: 'Grenade',
    family: 'grenade',
    burst: { radius: 4, damage: 4 },
  },
} satisfies Record<string, KindDef>;
