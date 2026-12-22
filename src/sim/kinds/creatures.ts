import type { KindDef } from '../kinds.ts';

// What lives wild on the islands.

export const CREATURES = {
  /** Slow, tough-shelled and found on beaches. A first thing to punch. */
  crab: {
    name: 'Crab',
    family: 'creature',
    health: { max: 20 },
    body: { radius: 0.7 },
    creature: { speed: 2.6, damage: 5, reach: 0.9, windup: 0.45, cooldown: 1.1, aggro: 7, leash: 22 },
  },
  /** Lives inland, hits hard and nearly keeps pace with a running person. */
  boar: {
    name: 'Boar',
    family: 'creature',
    health: { max: 50 },
    body: { radius: 0.9 },
    creature: { speed: 5.6, damage: 12, reach: 1.1, windup: 0.55, cooldown: 1.4, aggro: 11, leash: 40 },
  },
  /**
   * Lives over the shallows and swoops on anyone walking the beach. A peck does
   * little, and it is gone again before a fist can answer: quicker than a person
   * runs, and easy to kill for anyone who can reach it. It wheels away after each
   * attack instead of standing its ground, and it leaves a swimmer alone.
   */
  gull: {
    name: 'Seagull',
    family: 'creature',
    health: { max: 12 },
    body: { radius: 0.5, flies: true },
    creature: { speed: 8, damage: 4, reach: 0.9, windup: 0.4, cooldown: 2, aggro: 10, leash: 30 },
  },
} satisfies Record<string, KindDef>;
