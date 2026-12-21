import type { Button } from '../buttons.ts';
import { batteryOf, fitBlock, sideOf } from '../sim/components/guns.ts';
import type { Battery, Mount, MountType } from '../sim/components/guns.ts';
import { becomeBlock } from '../sim/components/hull.ts';
import type { Ship } from '../sim/components/hull.ts';
import type { Player } from '../sim/game.ts';
import { def, kindDef } from '../sim/kinds.ts';
import type { KindId } from '../sim/kinds.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import type { GunDef, GunId, GunSize } from '../sim/kinds/guns.ts';
import { partBlock } from '../sim/components/sails.ts';
import { PART_SLOTS, partDef, partsFor, RUDDERS, SAILCLOTH } from '../sim/kinds/parts.ts';
import type { ClothId, PartSlot, RudderId } from '../sim/kinds/parts.ts';
import type { State } from '../state.ts';
import { refitting } from '../view.ts';

// The refit screen: the one place a player changes what their ship carries, paid for in gold.
// It is a panel of two columns. The left column is everything about the ship that can be changed,
// a section at a time, one row for each thing: today that is one section, her guns, with a row
// for each mount. The right column lists what could go where the chosen row is, each with its
// price, and greyed with the reason when it cannot be bought. Under both columns, across the
// panel, are her sails and rudder: the sailcloths that can be bought on the left and the rudders
// on the right. She has one of each and there is nowhere to choose first, so a click on one has
// it fitted at once. Across the foot of the panel are the kinds of ship she can be changed for,
// each with its price, and a click on a kind changes her for it at once.

const BACK = 'rgba(8, 24, 36, 0.92)';
const TEXT = '#e8f3f8';
const DIM = 'rgba(232, 243, 248, 0.6)';
const FAINT = 'rgba(232, 243, 248, 0.35)';
const GOLD = '#ffc857';
const ROW_FILL = 'rgba(255, 255, 255, 0.06)';
const CHOSEN_FILL = 'rgba(40, 110, 190, 0.9)';
const BUY_FILL = 'rgba(40, 110, 190, 0.35)';
const FONT = 'system-ui, sans-serif';

/** The panel stands at the left of the view, under the counts of ships sunk and of gold, so that the ship in the middle of the view can be seen as her guns change. */
const LEFT = 16;
const TOP = 60;
const WIDTH = 600;
/** How wide the left column is. The right column has the rest. */
const LIST = 228;
const PAD = 14;
const GAP = 16;
/** How tall the title, a section's heading and the line of help at the foot are. */
const TITLE = 48;
const HEAD = 24;
const FOOT = 34;
/** How tall a row of the left column is, and how tall one of the right, which has two lines. */
const ROW = 26;
const CHOICE = 44;
/** The panel keeps this far above the foot of the view, clear of the ship's panel there. Its rows are made shorter to fit, down to `MIN_ROW`. */
const BELOW = 224;
const MIN_ROW = 18;
/** How far each section across the panel stands below what is above it. */
const SECTION_GAP = 10;
/** How far apart the sailcloths and the rudders stand, side by side. */
const PARTS_GAP = 12;

/** The order her mounts are listed in, a battery at a time. */
const BATTERY_ORDER: Battery[] = ['port', 'starboard', 'centre', 'tubes'];
const SIDE_NAMES = ['Port', 'Starboard'];
const SIZE_NAMES: Record<GunSize, string> = { 1: 'small', 2: 'medium', 3: 'large' };
/** What a mount is called after its side, by the sort it is: nothing for a plain gun's. */
const SORT_NAMES: Record<MountType, string> = { gun: '', turret: ' turret', tube: ' tube' };

/** One mount as the screen lists it: its place in her kind's list, and what it is called. */
interface Row {
  i: number;
  name: string;
}

/**
 * Her mounts in the order they are listed: the guns of the port side from the bow, then those of
 * the starboard side, then any on her middle line, and last her torpedo tubes, port side first.
 * Each is named for its side and its place along it, as "Port 2", a turret as "Centre turret 1",
 * and a tube as "Port tube 1".
 */
function rows(mounts: Mount[]): Row[] {
  // A tube is listed with the tubes, and is named for the side it is on as well.
  const side = (m: Mount): number => sideOf(m) ?? 2;
  const group = (m: Mount): number => BATTERY_ORDER.indexOf(batteryOf(m)) * 3 + (m.type === 'tube' ? side(m) : 0);
  return mounts
    .map((m, i) => ({ m, i }))
    .sort((a, b) => group(a.m) - group(b.m) || b.m.x - a.m.x || a.i - b.i)
    .map(({ m, i }, at, all) => {
      const first = all.findIndex((o) => group(o.m) === group(m));
      return { i, name: `${SIDE_NAMES[side(m)] ?? 'Centre'}${SORT_NAMES[m.type]} ${at - first + 1}` };
    });
}

/** What to say of a gun under its name: how hard it hits, with how many shots at once if it has more than one barrel, how far it throws and how long it takes to load. It is kept short, since the reason a gun cannot be bought is written on the same line at the right. */
function numbers(gun: GunDef): string {
  const shot = kindDef(gun.shot as KindId);
  const damage = shot.cannonball?.damage ?? shot.torpedo?.damage;
  const barrels = gun.barrels ?? 1;
  const hits = damage !== undefined ? `Hits for ${+(damage * gun.power).toFixed(1)}${barrels > 1 ? ` × ${barrels}` : ''} · ` : '';
  return `${hits}${gun.range} m · ${gun.reload} s to load`;
}

/**
 * Draw the refit screen for the ship the player is steering, and return where its buttons are.
 * It draws nothing, and has no buttons, if there is no such ship or the screen is shut.
 */
export function drawRefit(ctx: CanvasRenderingContext2D, s: State): Button[] {
  const ship = refitting(s);
  if (!s.refit || !ship) return [];
  const { width: w, height: h } = s.viewport;
  const { mounts } = def(ship, 'guns');
  const list = rows(mounts);
  const chosen = s.refit.mount !== null && mounts[s.refit.mount] ? s.refit.mount : null;
  // Only the guns of the sort the chosen mount takes, and that there is room for on it, are listed: the smallest first, and of a size the cheapest first.
  const guns = chosen === null ? [] : (Object.keys(GUNS) as GunId[]).filter((id) => (GUNS[id] as GunDef).type === mounts[chosen].type && GUNS[id].size <= mounts[chosen].takes).sort((a, b) => GUNS[a].size - GUNS[b].size || GUNS[a].price - GUNS[b].price);

  // The kinds of ship she can be changed for, and how much of the panel's height they take at its foot: none if there are none.
  const kinds = (def(ship, 'hull').upgradeTo ?? []) as KindId[];
  const kindsHeight = kinds.length ? SECTION_GAP + HEAD + kinds.length * CHOICE : 0;

  // The sailcloths and rudders listed, and how much of the panel's height they take under the two columns: as much as the longer list.
  const parts = PART_SLOTS.map((slot) => ({ slot, ids: bought(slot) }));
  const partsHeight = SECTION_GAP + HEAD + Math.max(...parts.map((p) => p.ids.length)) * CHOICE;

  // The size of the panel: as tall as the longer of its columns and what is under them, with the rows shortened if the view is not tall enough.
  const W = Math.min(WIDTH, w - LEFT * 2);
  const room = h - TOP - BELOW - TITLE - HEAD - FOOT - partsHeight - kindsHeight;
  const row = Math.max(MIN_ROW, Math.min(ROW, Math.floor(room / Math.max(1, list.length))));
  const columns = Math.max(list.length * row, guns.length * CHOICE, CHOICE);
  const H = TITLE + HEAD + columns + partsHeight + kindsHeight + FOOT;
  const x0 = LEFT;
  const y0 = TOP;

  // While the screen is open the mouse works it and nothing else: the first button covers the whole
  // view and does nothing, so a click beside the panel reaches neither another panel's buttons nor the world.
  const buttons: Button[] = [{ x: 0, y: 0, w, h, press: { do: 'nothing' } }];

  ctx.fillStyle = BACK;
  ctx.beginPath();
  ctx.roundRect(x0, y0, W, H, 12);
  ctx.fill();

  // The title, and the gold there is to spend.
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(`Refit your ${kindDef(ship.kind).name.toLowerCase()}`, x0 + PAD, y0 + 26);
  ctx.textAlign = 'right';
  ctx.fillStyle = GOLD;
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText(`${s.me.gold} gold`, x0 + W - PAD, y0 + 26);

  drawMounts(ctx, x0 + PAD, y0 + TITLE, row, ship, list, chosen, buttons);
  const rx = x0 + PAD + LIST + GAP;
  drawGuns(ctx, rx, y0 + TITLE, x0 + W - PAD - rx, ship, s.me, list, chosen, guns, buttons);
  drawParts(ctx, x0 + PAD, y0 + TITLE + HEAD + columns + SECTION_GAP, W - PAD * 2, ship, s.me, parts, buttons);
  if (kinds.length) drawKinds(ctx, x0 + PAD, y0 + TITLE + HEAD + columns + partsHeight + SECTION_GAP, W - PAD * 2, ship, s.me, kinds, buttons);

  ctx.textAlign = 'center';
  ctx.fillStyle = DIM;
  ctx.font = `12px ${FONT}`;
  ctx.fillText('Click a mount, then a gun to buy it · What is taken off is given up · R or Esc to close', x0 + W / 2, y0 + H - 16);
  return buttons;
}

/** A section's heading: small capitals over its rows. */
function heading(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  ctx.font = `600 10px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = DIM;
  ctx.fillText(text.toUpperCase(), x, y + HEAD / 2 + 2);
}

/** The left column: a row for each of her mounts, saying which gun stands on it. A click on one chooses it. */
function drawMounts(ctx: CanvasRenderingContext2D, x: number, y0: number, row: number, ship: Ship, list: Row[], chosen: number | null, buttons: Button[]): void {
  const fittedCount = ship.guns.mounts.filter((g) => g.gun !== null).length;
  heading(ctx, x, y0, `Guns · ${fittedCount} of ${list.length} mounts filled`);
  list.forEach(({ i, name }, r) => {
    const y = y0 + HEAD + r * row;
    const gun = ship.guns.mounts[i].gun;
    ctx.fillStyle = i === chosen ? CHOSEN_FILL : ROW_FILL;
    ctx.fillRect(x, y, LIST, row - 3);
    ctx.font = `13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.fillText(name, x + 8, y + (row - 3) / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = gun === null ? (i === chosen ? DIM : FAINT) : i === chosen ? TEXT : DIM;
    ctx.fillText(gun === null ? 'empty' : GUNS[gun].name, x + LIST - 8, y + (row - 3) / 2);
    buttons.push({ x, y, w: LIST, h: row - 3, press: { do: 'choose-mount', mount: i } });
  });
}

/**
 * The right column: every gun there is room for on the chosen mount, with its price. One that can be
 * bought is a button; one that cannot is greyed, with the reason the rules give.
 */
function drawGuns(ctx: CanvasRenderingContext2D, x: number, y0: number, width: number, ship: Ship, me: Player, list: Row[], chosen: number | null, guns: GunId[], buttons: Button[]): void {
  if (chosen === null) {
    heading(ctx, x, y0, 'Guns');
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = DIM;
    ctx.fillText(list.length ? 'Choose a mount to see what could stand on it.' : 'She has nowhere to carry a gun.', x, y0 + HEAD + CHOICE / 2);
    return;
  }
  const takes = def(ship, 'guns').mounts[chosen].takes;
  heading(ctx, x, y0, `${list.find((r) => r.i === chosen)!.name} · room for a ${SIZE_NAMES[takes]} gun${takes > 1 ? ' or smaller' : ''}`);
  guns.forEach((id, r) => {
    const gun: GunDef = GUNS[id];
    const y = y0 + HEAD + r * CHOICE;
    const block = fitBlock(ship, chosen, id, me);
    ctx.fillStyle = block ? ROW_FILL : BUY_FILL;
    ctx.beginPath();
    ctx.roundRect(x, y, width, CHOICE - 4, 6);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = block ? DIM : TEXT;
    ctx.fillText(gun.name, x + 10, y + 13);
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = block ? FAINT : DIM;
    ctx.fillText(numbers(gun), x + 10, y + 29);
    ctx.textAlign = 'right';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = block ? FAINT : GOLD;
    ctx.fillText(`${gun.price} gold`, x + width - 10, y + 13);
    if (block) {
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = DIM;
      ctx.fillText(block, x + width - 10, y + 29);
    } else buttons.push({ x, y, w: width, h: CHOICE - 4, press: { do: 'fit', ship: ship.id, mount: chosen, gun: id } });
  });
}

/** The parts for a slot that the screen lists: those that are paid for. One that costs nothing is what a ship has anyway, and there is nothing to buy. */
function bought(slot: PartSlot): string[] {
  return partsFor(slot).filter((id) => partDef(slot, id)!.price > 0);
}

/** How much more a part makes of one of her kind's numbers, as "+10% speed". */
function more(times: number, of: string): string {
  const percent = Math.round((times - 1) * 100);
  return `${percent < 0 ? '−' : '+'}${Math.abs(percent)}% ${of}`;
}

/** What to say of a part under its name: what it makes of how she sails. */
function partNumbers(slot: PartSlot, id: string): string {
  if (slot === 'rudder') return more(RUDDERS[id as RudderId].turn, 'turning');
  const cloth = SAILCLOTH[id as ClothId];
  return `${more(cloth.speed, 'speed')} · ${more(cloth.accel, 'acceleration')}`;
}

/**
 * Across the panel, under the guns: the sailcloths that can be bought on the left, and the rudders
 * on the right, each with its price. One that can be bought is a button, and a click on it has it
 * fitted at once; the one she has is marked as fitted; one that cannot be bought is greyed, with
 * the reason the rules give.
 */
function drawParts(ctx: CanvasRenderingContext2D, x0: number, y0: number, width: number, ship: Ship, me: Player, parts: { slot: PartSlot; ids: string[] }[], buttons: Button[]): void {
  const { cloth, rudder } = ship.sails.fitted;
  heading(ctx, x0, y0, `Sails and rudder · she has ${SAILCLOTH[cloth].name} and a ${RUDDERS[rudder].name}`);
  const each = (width - PARTS_GAP * (parts.length - 1)) / parts.length;
  parts.forEach(({ slot, ids }, column) => {
    const x = x0 + column * (each + PARTS_GAP);
    ids.forEach((id, r) => {
      const part = partDef(slot, id)!;
      const y = y0 + HEAD + r * CHOICE;
      const has = ship.sails.fitted[slot] === id;
      const block = partBlock(ship, slot, id, me);
      ctx.fillStyle = has ? CHOSEN_FILL : block ? ROW_FILL : BUY_FILL;
      ctx.beginPath();
      ctx.roundRect(x, y, each, CHOICE - 4, 6);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = block && !has ? DIM : TEXT;
      ctx.fillText(part.name, x + 10, y + 13);
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = block && !has ? FAINT : DIM;
      ctx.fillText(partNumbers(slot, id), x + 10, y + 29);
      ctx.textAlign = 'right';
      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = has ? TEXT : block ? FAINT : GOLD;
      ctx.fillText(has ? 'Fitted' : `${part.price} gold`, x + each - 10, y + 13);
      if (block && !has) {
        ctx.font = `11px ${FONT}`;
        ctx.fillStyle = DIM;
        ctx.fillText(block, x + each - 10, y + 29);
      } else if (!block) buttons.push({ x, y, w: each, h: CHOICE - 4, press: { do: 'fit-part', ship: ship.id, slot, part: id } });
    });
  });
}

/** What to say of a kind of ship under its name: how long she is, how many guns she carries when new and on how many mounts, how much she can take and how much she holds. */
function shipNumbers(kind: KindId): string {
  const d = kindDef(kind);
  const mounts = d.guns!.mounts;
  const carried = mounts.filter((m) => m.standard !== undefined).length;
  const guns = carried === mounts.length ? `${carried} guns` : `${carried} guns on ${mounts.length} mounts`;
  return `${d.hull!.length} m long · ${guns} · hull ${d.health!.max} · hold ${d.storage!.capacity.toLocaleString('en-US')}`;
}

/**
 * Across the foot of the panel: every kind of ship she can be changed for, with its price. One that
 * can be paid for is a button, and a click on it changes her at once; one that cannot is greyed, with
 * the reason the rules give.
 */
function drawKinds(ctx: CanvasRenderingContext2D, x: number, y0: number, width: number, ship: Ship, me: Player, kinds: KindId[], buttons: Button[]): void {
  heading(ctx, x, y0, 'Change her for another ship · made whole, cargo kept, guns not carried over');
  kinds.forEach((to, r) => {
    const d = kindDef(to);
    const y = y0 + HEAD + r * CHOICE;
    const block = becomeBlock(ship, to, me);
    ctx.fillStyle = block ? ROW_FILL : BUY_FILL;
    ctx.beginPath();
    ctx.roundRect(x, y, width, CHOICE - 4, 6);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = block ? DIM : TEXT;
    ctx.fillText(d.name, x + 10, y + 13);
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = block ? FAINT : DIM;
    ctx.fillText(shipNumbers(to), x + 10, y + 29);
    ctx.textAlign = 'right';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = block ? FAINT : GOLD;
    ctx.fillText(`${d.hull!.price} gold`, x + width - 10, y + 13);
    if (block) {
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = DIM;
      ctx.fillText(block, x + width - 10, y + 29);
    } else buttons.push({ x, y, w: width, h: CHOICE - 4, press: { do: 'upgrade-ship', ship: ship.id, to } });
  });
}
