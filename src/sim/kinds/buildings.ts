import { HARBOR_TIERS, PIER_ASHORE, PIER_WIDTH } from '../islands.ts';
import type { HarborTier } from '../islands.ts';
import type { KindDef } from '../kinds.ts';

// What players put up: places to keep goods, and harbours to keep ships.

/**
 * How far a storehouse reaches. Meant to cover a whole island of ordinary size
 * (and its harbours), but still a distance: an island the size of a continent
 * needs several.
 */
const STOREHOUSE_RANGE = 600;

/** What every storehouse has: it holds more with each improvement, and supplies building sites all around it. */
const STOREHOUSE = {
  family: 'building',
  footprint: { size: [7, 5], radius: 4, blocks: ['ground', 'shot'] },
  supply: { range: STOREHOUSE_RANGE },
} satisfies Partial<KindDef>;

/**
 * The ground a harbour's pier takes up: from a little way up the beach out to its head. It stops
 * ships and bears up whoever walks on it. It must agree with `layoutHarbor`, which says where the berths are.
 */
const pierFootprint = (tier: HarborTier) => {
  const length = HARBOR_TIERS[tier].length;
  return { size: [length + PIER_ASHORE, PIER_WIDTH] as [number, number], ahead: (length - PIER_ASHORE) / 2, radius: 1, blocks: ['water' as const], carries: ['ground' as const] };
};

export const BUILDINGS = {
  chest: {
    name: 'Storage chest',
    family: 'building',
    building: { cost: { timber: 2 }, site: 'land' },
    footprint: { size: [1.2, 0.9], radius: 0.8, blocks: ['ground'] },
    health: { max: 40 },
    storage: { capacity: 200, open: true },
  },
  storehouse: { ...STOREHOUSE, name: 'Storehouse', health: { max: 160 }, building: { cost: { timber: 10, iron: 2 }, site: 'land', upgradeTo: 'storehouse-2' }, storage: { capacity: 2500, open: true } },
  'storehouse-2': { ...STOREHOUSE, name: 'Large storehouse', health: { max: 240 }, building: { cost: { timber: 24, iron: 6 }, site: 'land', upgradeTo: 'storehouse-3' }, storage: { capacity: 8000, open: true } },
  'storehouse-3': { ...STOREHOUSE, name: 'Great storehouse', health: { max: 320 }, building: { cost: { timber: 50, iron: 16 }, site: 'land' }, storage: { capacity: 25000, open: true } },
  /** A length of wall. Lengths set end to end, turned as needed, make a wall round whatever is to be kept. */
  wall: {
    name: 'Wall',
    family: 'building',
    building: { cost: { stone: 2 }, site: 'land', turns: true },
    footprint: { size: [4, 1], radius: 0.6, blocks: ['ground', 'shot'] },
    health: { max: 80 },
  },
  'harbor-small': {
    name: 'Small harbour',
    family: 'building',
    building: { cost: { timber: 8, iron: 2 }, site: 'shore', upgradeTo: 'harbor-large' },
    pier: { tier: 'small' },
    footprint: pierFootprint('small'),
  },
  'harbor-large': {
    name: 'Large harbour',
    family: 'building',
    building: { cost: { timber: 20, iron: 6 }, site: 'shore' },
    pier: { tier: 'large' },
    footprint: pierFootprint('large'),
  },
} satisfies Record<string, KindDef>;
