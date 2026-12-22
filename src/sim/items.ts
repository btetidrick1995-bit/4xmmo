import { fullDamage, WEAPONS } from './kinds/weapons.ts';
import type { WeaponDef } from './kinds/weapons.ts';

// Items and storage. What a person carries is an item with a volume, and their pack has a
// capacity in the same units, which is what keeps them to one weapon.

export type ItemId = 'cutlass' | 'mace' | 'pistol' | 'musket' | 'blunderbuss' | 'bow' | 'grenade';

export interface ItemDef {
  id: ItemId;
  name: string;
  /** Space one unit takes up. */
  volume: number;
  /** How it fights, if this is a weapon. A person fights with the hardest-hitting one they carry. */
  weapon?: WeaponDef;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  cutlass: { id: 'cutlass', name: 'Cutlass', volume: 6, weapon: WEAPONS.cutlass },
  pistol: { id: 'pistol', name: 'Pistol', volume: 6, weapon: WEAPONS.pistol },
  musket: { id: 'musket', name: 'Musket', volume: 9, weapon: WEAPONS.musket },
  blunderbuss: { id: 'blunderbuss', name: 'Blunderbuss', volume: 8, weapon: WEAPONS.blunderbuss },
  bow: { id: 'bow', name: 'Bow', volume: 6, weapon: WEAPONS.bow },
  mace: { id: 'mace', name: 'Mace', volume: 7, weapon: WEAPONS.mace },
  // Thrown, not wielded, so it is not a weapon as the others are: see grenades.ts.
  grenade: { id: 'grenade', name: 'Grenade', volume: 1 / 3 },
};

/** What a person can carry on them: one weapon and a few grenades, and not two weapons. */
export const PACK_CAPACITY = 10;

/** Room to keep goods in, as a kind gives it. */
export interface StorageDef {
  /** How much it holds, in the units every item's volume is in. */
  capacity: number;
}

export interface Storage {
  capacity: number;
  items: Partial<Record<ItemId, number>>;
}

export function createStorage(capacity: number): Storage {
  return { capacity, items: {} };
}

/** Hold exactly these, in place of whatever was there: for one brought back from a save. Anything there is no longer such a thing as is left out. Nothing is checked against the room there is. */
export function restoreItems(s: Storage, items: Partial<Record<ItemId, number>>): void {
  s.items = Object.fromEntries(Object.entries(items).filter(([id]) => id in ITEMS));
}

export function storageUsed(s: Storage): number {
  let used = 0;
  for (const id in s.items) used += (s.items[id as ItemId] ?? 0) * ITEMS[id as ItemId].volume;
  return used;
}

/** Put in as many as fit. Returns how many went in. */
export function addItem(s: Storage, id: ItemId, qty: number): number {
  const room = Math.floor((s.capacity - storageUsed(s)) / ITEMS[id].volume + 1e-9);
  const n = Math.max(0, Math.min(qty, room));
  if (n > 0) s.items[id] = (s.items[id] ?? 0) + n;
  return n;
}

/** Take out up to `qty`. Returns how many came out. */
export function removeItem(s: Storage, id: ItemId, qty: number): number {
  const n = Math.min(qty, s.items[id] ?? 0);
  if (n > 0) {
    s.items[id] = (s.items[id] ?? 0) - n;
    if (!s.items[id]) delete s.items[id];
  }
  return n;
}

/** The weapon someone carrying this would fight with: the hardest-hitting one in it. Null means fists. */
export function wieldedItem(s: Storage): ItemId | null {
  let best: ItemId | null = null;
  for (const id in s.items) {
    const w = ITEMS[id as ItemId].weapon;
    if (w && fullDamage(w) > fullDamage(best ? ITEMS[best].weapon! : WEAPONS.fists)) best = id as ItemId;
  }
  return best;
}

/** How someone carrying this fights: with their best weapon, or their fists. */
export function wielded(s: Storage): WeaponDef {
  const item = wieldedItem(s);
  return item ? ITEMS[item].weapon! : WEAPONS.fists;
}
