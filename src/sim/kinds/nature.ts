import type { KindDef } from '../kinds.ts';

// What grows and lies on the land of its own accord. Each stands where it was put when its
// part of the world was first come near (see chunks.ts), and is in the way of whoever walks.
// Each can be worked for what it is made of (see components/resource.ts).

export const NATURE = {
  /** A tree. Only its trunk is in the way: its leaves spread well beyond it, overhead. */
  tree: {
    name: 'Tree',
    family: 'tree',
    // Its radius is that of its leaves at their least, so a click anywhere on them picks it.
    footprint: { size: [1.2, 1.2], round: true, radius: 2.6, blocks: ['ground', 'shot'] },
    // Three blows.
    health: { max: 100 },
    resource: { material: 'wood', gives: 'timber', qty: 4, regrows: 240 },
  },
  rock: {
    name: 'Rock',
    family: 'rock',
    footprint: { size: [2.6, 2.6], round: true, radius: 1.6, blocks: ['ground', 'shot'] },
    // Five blows.
    health: { max: 150 },
    resource: { material: 'stone', gives: 'stone', qty: 3, regrows: 600 },
  },
} satisfies Record<string, KindDef>;
