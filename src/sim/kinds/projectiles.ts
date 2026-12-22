import type { KindDef } from '../kinds.ts';

// What a person sends flying: shot loosed from a hand weapon, and a grenade thrown by hand. What
// a ship's guns and tubes fire is in `guns.ts`, beside the guns.

export const PROJECTILES = {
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
