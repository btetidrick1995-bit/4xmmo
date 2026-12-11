import type { KindDef } from '../kinds.ts';

// What grows and lies on the land of its own accord. Each stands where it was put when its
// part of the world was first come near (see chunks.ts), and is in the way of whoever walks.

export const NATURE = {
  /** A tree. Only its trunk is in the way: its leaves spread well beyond it, overhead. */
  tree: {
    name: 'Tree',
    family: 'tree',
    // Its radius is that of its leaves at their least, so a click anywhere on them picks it.
    footprint: { size: [1.2, 1.2], round: true, radius: 2.6, blocks: ['ground', 'shot'] },
  },
  rock: {
    name: 'Rock',
    family: 'rock',
    footprint: { size: [2.6, 2.6], round: true, radius: 1.6, blocks: ['ground', 'shot'] },
  },
} satisfies Record<string, KindDef>;
