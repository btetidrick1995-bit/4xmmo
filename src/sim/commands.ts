import { transfer } from './items.ts';
import type { ItemId } from './items.ts';
import { ITEMS } from './items.ts';
import { fit, fitBlock, orderFire } from './components/guns.ts';
import type { MountType } from './components/guns.ts';
import { becomeBlock, rebuild } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { GUNS } from './kinds/guns.ts';
import type { GunId } from './kinds/guns.ts';
import { canOrder, giveOrder, readOrder } from './components/orders.ts';
import type { Order } from './components/orders.ts';
import { fitPart, orderSail, partBlock } from './components/sails.ts';
import { partDef } from './kinds/parts.ts';
import type { PartSlot } from './kinds/parts.ts';
import { byId } from './entities.ts';
import { holdInteract, interact, spend, teleport } from './game.ts';
import { throwGrenade } from './components/thrower.ts';
import type { Game, Player } from './game.ts';
import { act } from './inspect.ts';
import type { Ref } from './inspect.ts';
import { BUILDABLE, buildings, cancelJob, hasJob, markDemolish, markUpgrade, placeGhost } from './components/building.ts';
import { counterpart, nearContainer } from './components/storage.ts';
import { kindDef, KINDS } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { isAtHelm } from './components/place.ts';

// Commands: everything a player can do besides holding the controls. A client
// sends them to the server, which applies them here on that player's behalf.
// This is the only door, so it checks everything it is handed.

export type Command =
  | { c: 'sail'; d: 1 | -1 }
  /** Fire at a point in the world with whatever can bear on it: her guns, or her torpedo tubes if `type` is 'tube'. */
  | { c: 'fire'; x: number; y: number; type?: MountType }
  /** Stand another gun on one of the mounts of a ship of yours, in place of the one there. `mount` is its place in her kind's list of mounts. */
  | { c: 'fit'; ship: number; mount: number; gun: GunId }
  /** Change a ship of yours for one of another kind, where she lies, for that kind's price in gold. 'upgrade' is a building's. */
  | { c: 'upgrade-ship'; ship: number; to: KindId }
  /** Have a part fitted to a ship of yours, in place of the one she has in that slot, for its price in gold: a row of SAILCLOTH for `cloth`, of RUDDERS for `rudder`. */
  | { c: 'fit-part'; ship: number; slot: PartSlot; part: string }
  /** The F key: take or leave the helm, climb aboard. */
  | { c: 'interact' }
  /** Hold F: dock, cast off, or jump overboard. */
  | { c: 'hold' }
  /** An admin puts themselves, or the ship they are steering, at a spot in the world. */
  | { c: 'teleport'; x: number; y: number }
  /** Throw a grenade at a spot in the world. */
  | { c: 'throw'; x: number; y: number }
  /** Set out a piece to be built. `rot` is the way it faces, for a piece that turns. */
  | { c: 'place'; kind: KindId; x: number; y: number; rot?: number }
  | { c: 'upgrade' | 'demolish' | 'cancel'; id: number }
  /** One of the actions the detail view offered on something. */
  | { c: 'act'; ref: Ref; id: string }
  /** Give a unit of yours an order: after those it has, or in place of them. */
  | { c: 'order'; unit: number; order: Order; queue?: boolean }
  /** Move items between an open container and whatever it trades with: `in` puts them into the container. */
  | { c: 'transfer'; building: number; item: ItemId; qty: number; dir: 'in' | 'out' };

const REF_KINDS = ['creature', 'drop', 'ship', 'building', 'nature'];
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * A command has arrived from a player. It waits here until the next step of the world,
 * so that nothing changes the world between steps.
 */
export function queueCommand(game: Game, who: Player, command: unknown): void {
  game.pending.push({ who, command });
}

/** Carry out every command that is waiting, in the order they came. One from a player who has since left is dropped. */
export function applyCommands(game: Game): void {
  for (const { who, command } of game.pending.splice(0)) {
    if (game.players.includes(who)) applyCommand(game, who, command);
  }
}

/** Carry out a command for a player. Anything malformed or not allowed is ignored. */
export function applyCommand(game: Game, who: Player, raw: unknown): void {
  if (typeof raw !== 'object' || raw === null) return;
  const cmd = raw as Record<string, unknown>;
  const ship = who.ship;
  const atHelm = isAtHelm(who.person) && ship.hull.sinking === 0;
  switch (cmd.c) {
    case 'sail':
      if (!atHelm) return;
      if (cmd.d === 1 && !ship.mooring) orderSail(ship.sails, ship.sails.notch + 1);
      if (cmd.d === -1) orderSail(ship.sails, ship.sails.notch - 1);
      return;
    case 'fire':
      // Anything but a plain 'tube' is taken as her guns, as a command with no type is.
      if (atHelm && num(cmd.x) && num(cmd.y)) orderFire(ship, cmd.x, cmd.y, cmd.type === 'tube' ? 'tube' : 'gun');
      return;
    case 'fit': {
      const s = num(cmd.ship) ? byId(game, cmd.ship) : undefined;
      if (!s?.guns || !s.hull || !Number.isInteger(cmd.mount) || typeof cmd.gun !== 'string' || !Object.hasOwn(GUNS, cmd.gun)) return;
      const mount = cmd.mount as number;
      const gun = cmd.gun as GunId;
      if (fitBlock(s as Ship, mount, gun, who) !== '') return;
      // The gun is paid for in the player's gold, which fitBlock has seen is enough. The gun taken off is given up, and nothing is paid back for it.
      spend(who, GUNS[gun].price);
      fit(s as Ship, mount, gun);
      return;
    }
    case 'upgrade-ship': {
      const s = num(cmd.ship) ? byId(game, cmd.ship) : undefined;
      if (!s?.hull || !s.guns || typeof cmd.to !== 'string' || !Object.hasOwn(KINDS, cmd.to)) return;
      const to = cmd.to as KindId;
      if (becomeBlock(s as Ship, to, who) !== '') return;
      // becomeBlock has seen that her kind may be changed for this one, so it is a ship with a price, and that the player has the gold.
      spend(who, kindDef(to).hull!.price!);
      rebuild(s as Ship, to);
      return;
    }
    case 'fit-part': {
      const s = num(cmd.ship) ? byId(game, cmd.ship) : undefined;
      const row = partDef(cmd.slot, cmd.part);
      if (!s?.hull || !s.guns || !s.sails || !row) return;
      const slot = cmd.slot as PartSlot;
      const part = cmd.part as string;
      if (partBlock(s as Ship, slot, part, who) !== '') return;
      // The part is paid for in the player's gold, which partBlock has seen is enough. The one taken off is given up, and nothing is paid back for it.
      spend(who, row.price);
      fitPart(s.sails, slot, part);
      return;
    }
    case 'interact':
      interact(game, who);
      return;
    case 'hold':
      holdInteract(game, who);
      return;
    case 'teleport':
      if (num(cmd.x) && num(cmd.y)) teleport(game, who, cmd.x, cmd.y);
      return;
    case 'throw':
      if (num(cmd.x) && num(cmd.y)) throwGrenade(game, who, cmd.x, cmd.y);
      return;
    case 'place':
      if (num(cmd.x) && num(cmd.y) && BUILDABLE.includes(cmd.kind as KindId)) placeGhost(game, cmd.kind as KindId, cmd.x, cmd.y, who.person.pos, who.id, num(cmd.rot) ? cmd.rot : 0);
      return;
    case 'upgrade':
    case 'demolish':
    case 'cancel': {
      const s = [...buildings(game)].find((o) => o.id === cmd.id);
      if (!s) return;
      if (cmd.c === 'upgrade') markUpgrade(s, who.id);
      else if (cmd.c === 'demolish') markDemolish(game, s, who.id);
      else if (hasJob(s)) cancelJob(game, s);
      return;
    }
    case 'order': {
      const unit = num(cmd.unit) ? byId(game, cmd.unit) : undefined;
      const order = readOrder(cmd.order);
      if (!unit?.orders || unit.owner !== who.id || !order || !canOrder(game, unit, order)) return;
      giveOrder(unit as typeof unit & { orders: Order[] }, order, cmd.queue === true);
      return;
    }
    case 'act': {
      const ref = cmd.ref as Ref | undefined;
      if (!ref || !REF_KINDS.includes(ref.kind) || !num(ref.id) || typeof cmd.id !== 'string') return;
      act(game, { kind: ref.kind, id: ref.id }, cmd.id, who);
      return;
    }
    case 'transfer': {
      // Only with the container you are standing at.
      const s = nearContainer(game, who);
      if (!s || s.id !== cmd.building || !s.storage) return;
      if (typeof cmd.item !== 'string' || !(cmd.item in ITEMS) || !num(cmd.qty) || cmd.qty < 1) return;
      const other = counterpart(game, s, who).storage;
      const qty = Math.floor(cmd.qty);
      if (cmd.dir === 'in') transfer(other, s.storage, cmd.item as ItemId, qty);
      else if (cmd.dir === 'out') transfer(s.storage, other, cmd.item as ItemId, qty);
      return;
    }
  }
}
