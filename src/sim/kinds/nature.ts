import type { KindDef } from '../kinds.ts';

// What grows and lies on the land of its own accord. Each stands where it was put when its
// part of the world was first come near (see chunks.ts), and stops shot.

export const NATURE = {
  /** A tree. Only its trunk stops shot, not its leaves. */
  tree: {
    name: 'Tree',
    family: 'tree',
    footprint: { across: 1.2 },
  },
  rock: {
    name: 'Rock',
    family: 'rock',
    footprint: { across: 2.6 },
  },
} satisfies Record<string, KindDef>;
