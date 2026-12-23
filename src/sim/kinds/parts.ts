// Parts: what a ship's sails are made of, and her rudder. A part is a row here, and a ship's
// sails name the row of each that is fitted to her. A row multiplies what her kind gives: a
// ship with sailcloth of speed 1.1 is a tenth faster than her kind is with plain canvas. Which
// part a ship has when she is new is for her kind's row to say.

/** A cloth her sails may be made of. */
export interface ClothDef {
  /** What a player is shown it as. */
  name: string;
  /** What it costs to have fitted, in gold, paid by the player whose ship it goes on. */
  price: number;
  /** What it makes of her top speed: her kind's is multiplied by this. */
  speed: number;
  /** What it makes of how quickly she gains speed: her kind's is multiplied by this. */
  accel: number;
}

/** A rudder she may be steered with. */
export interface RudderDef {
  /** What a player is shown it as. */
  name: string;
  /** What it costs to have fitted, in gold, paid by the player whose ship it goes on. */
  price: number;
  /** What it makes of how quickly she turns: her kind's is multiplied by this. */
  turn: number;
}

/** Every cloth there is. Canvas is what a ship has unless her kind says otherwise, and changes nothing. */
export const SAILCLOTH = {
  canvas: { name: 'Canvas sails', price: 0, speed: 1, accel: 1 },
  fine: { name: 'Fine sails', price: 150, speed: 1.1, accel: 1.15 },
} satisfies Record<string, ClothDef>;

/** Every rudder there is. The plain one is what a ship has unless her kind says otherwise, and changes nothing. */
export const RUDDERS = {
  plain: { name: 'Plain rudder', price: 0, turn: 1 },
  balanced: { name: 'Balanced rudder', price: 150, turn: 1.15 },
} satisfies Record<string, RudderDef>;

export type ClothId = keyof typeof SAILCLOTH;
export type RudderId = keyof typeof RUDDERS;

/** The places on a ship a part goes: `cloth` takes a row of SAILCLOTH, and `rudder` a row of RUDDERS. */
export type PartSlot = 'cloth' | 'rudder';

/** The slots there are, in the order they are listed to a player. */
export const PART_SLOTS: PartSlot[] = ['cloth', 'rudder'];

/** The ids of the parts that go in a slot, in the order they are written above. */
export function partsFor(slot: PartSlot): string[] {
  return Object.keys(slot === 'cloth' ? SAILCLOTH : RUDDERS);
}

/** The name and price of the part with this id that goes in this slot, or nothing if there is none. `slot` and `part` may be anything a client has sent. */
export function partDef(slot: unknown, part: unknown): { name: string; price: number } | undefined {
  if (typeof part !== 'string') return undefined;
  if (slot === 'cloth' && Object.hasOwn(SAILCLOTH, part)) return SAILCLOTH[part as ClothId];
  if (slot === 'rudder' && Object.hasOwn(RUDDERS, part)) return RUDDERS[part as RudderId];
  return undefined;
}
