import { spotsOf } from './components/breakage.ts';
import { canBoard } from './components/place.ts';
import { board, ownerOf } from './game.ts';
import { byId, each } from './entities.ts';
import type { With } from './entities.ts';
import type { Game, Player, World } from './game.ts';
import { ITEMS, storageStacks, storageUsed } from './items.ts';
import { creatures } from './components/creature.ts';
import type { CreatureEntity, CreatureState } from './components/creature.ts';
import { def as componentDef, kindDef } from './kinds.ts';
import { GUNS } from './kinds/guns.ts';
import { pointInHull, ships } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { speed } from './components/motion.ts';
import { clearOrders, orderPoint } from './components/orders.ts';
import type { Order } from './components/orders.ts';
import type { Layer } from './components/footprint.ts';
import { isAboard } from './components/place.ts';

// Inspecting things. Anything in the world can be selected, looked at and acted
// on, and it all goes through one shape: each kind of entity has an adapter
// that says how to find it, whether a point is on it, how to describe it, and
// what can be done to it. The client never needs to know what kind it has.
//
// Descriptions and actions are plain data, and an action is carried out by
// `act(game, ref, id)`, so a server can answer the same three questions.

export type EntityKind = 'creature' | 'drop' | 'ship' | 'nature';

/** A selection: which thing, by kind and id. Never a live object. */
export interface Ref {
  kind: EntityKind;
  id: number;
}

export type Tone = 'good' | 'warn' | 'bad' | 'dim' | 'plan';

/** One line of a description. */
export type Line =
  | { t: 'text'; left: string; right?: string; tone?: Tone }
  | { t: 'head'; text: string }
  | { t: 'bar'; frac: number; tone?: Tone };

export interface Info {
  title: string;
  /** Where it is and how big, for the selection ring. */
  x: number;
  y: number;
  r: number;
  lines: Line[];
}

export interface ActionDef {
  id: string;
  label: string;
  /** False: shown greyed out, with the label saying why. */
  enabled: boolean;
  danger?: boolean;
  /** A line of small print under the button, such as a cost. */
  note?: string;
}

interface Inspectable<T> {
  all(world: World): T[];
  /** Is this world point on it? `slop` is extra reach in metres so small things stay clickable when zoomed out. */
  hit(world: World, e: T, x: number, y: number, slop: number): boolean;
  bounds(world: World, e: T): { x: number; y: number; r: number };
  /** `who` is the player looking: what you are told and offered depends on who you are and where you stand. */
  describe(world: World, e: T, who: Player): { title: string; lines: Line[] };
  actions(world: World, e: T, who: Player): ActionDef[];
  act(game: Game, e: T, id: string, who: Player): void;
}

// --- Creatures -------------------------------------------------------------------------

const CREATURE_STATE: Record<CreatureState, [string, Tone?]> = {
  idle: ['Wandering'],
  chase: ['Coming for you', 'warn'],
  windup: ['About to strike', 'bad'],
  recover: ['Recovering'],
  return: ['Going home'],
};

const creature: Inspectable<CreatureEntity> = {
  all: (world) => [...creatures(world)],
  hit: (_g, m, x, y, slop) => Math.hypot(m.pos.x - x, m.pos.y - y) < componentDef(m, 'body').radius + 0.4 + slop,
  bounds: (_g, m) => ({ x: m.pos.x, y: m.pos.y, r: componentDef(m, 'body').radius + 0.9 }),
  describe: (_g, m) => {
    const [state, tone] = CREATURE_STATE[m.creature.state];
    const { hp } = m.health;
    const { max } = componentDef(m, 'health');
    const { damage, speed } = componentDef(m, 'creature');
    return {
      title: kindDef(m.kind).name,
      lines: [
        { t: 'text', left: 'Doing', right: state, tone },
        { t: 'head', text: 'HEALTH' },
        { t: 'bar', frac: hp / max, tone: hp / max < 0.35 ? 'bad' : 'good' },
        { t: 'text', left: 'Health', right: `${Math.max(0, Math.ceil(hp))} / ${max}` },
        { t: 'text', left: 'Hits for', right: String(damage) },
        { t: 'text', left: 'Speed', right: `${speed.toFixed(1)} m/s` },
        { t: 'head', text: 'CAN DROP' },
        ...componentDef(m, 'loot').rolls.map((d): Line => ({ t: 'text', left: ITEMS[d.item].name, right: d.chance >= 1 ? 'always' : `${Math.round(d.chance * 100)}%` })),
      ],
    };
  },
  actions: () => [],
  act: () => {},
};

// --- Floating loot ------------------------------------------------------------------------

const drop: Inspectable<With<'pos' | 'stack'>> = {
  all: (world) => [...each(world, 'pos', 'stack')],
  hit: (_g, d, x, y, slop) => Math.hypot(d.pos.x - x, d.pos.y - y) < 1.2 + slop,
  bounds: (_g, d) => ({ x: d.pos.x, y: d.pos.y, r: 1.6 }),
  describe: (_g, d) => {
    const def = ITEMS[d.stack.item];
    return {
      title: def.name,
      lines: [
        { t: 'text', left: 'Loot lying loose', tone: 'dim' },
        { t: 'text', left: 'Quantity', right: String(d.stack.qty) },
        { t: 'text', left: 'Space each', right: String(def.volume) },
        { t: 'text', left: def.bulk ? 'Too big to carry: sail over it to collect' : 'Walk, swim or sail over it to collect', tone: 'dim' },
      ],
    };
  },
  actions: () => [],
  act: () => {},
};

// --- Trees and rocks ----------------------------------------------------------------------

/** What each layer is called when saying what something is in the way of. */
const STOPS: Record<Layer, string> = { ground: 'whoever walks', shot: 'what is fired or thrown' };

/** What stands on the land of its own accord: whatever takes up ground. */
const nature: Inspectable<With<'pos'>> = {
  all: (world) => [...each(world, 'pos')].filter((e) => kindDef(e.kind).footprint),
  hit: (_g, e, x, y, slop) => Math.hypot(e.pos.x - x, e.pos.y - y) < componentDef(e, 'footprint').radius + slop,
  bounds: (_g, e) => ({ x: e.pos.x, y: e.pos.y, r: componentDef(e, 'footprint').radius + 0.4 }),
  describe: (_g, e) => {
    const { size, blocks } = componentDef(e, 'footprint');
    const lines: Line[] = [
      { t: 'text', left: 'Part of the land', tone: 'dim' },
      { t: 'text', left: 'Across', right: `${size[0].toFixed(1)} m` },
      { t: 'text', left: `In the way of ${blocks.map((layer) => STOPS[layer]).join(', and of ')}`, tone: 'dim' },
    ];
    return { title: kindDef(e.kind).name, lines };
  },
  actions: () => [],
  act: () => {},
};

// --- Ships --------------------------------------------------------------------------------

const ship: Inspectable<Ship> = {
  all: (world) => ships(world),
  // Inside her hull, with a metre to spare so she is easy to click.
  hit: (_g, s, x, y, slop) => pointInHull(s, x, y, slop + 1),
  bounds: (_g, s) => ({ x: s.pos.x, y: s.pos.y, r: componentDef(s, 'hull').length / 2 + 3 }),
  describe: (world, s, who) => {
    const mine = s.owner === who.id;
    const owner = ownerOf(world, s);
    const lines: Line[] = [];
    const order = mine ? s.orders?.[0] : undefined;
    if (mine) lines.push({ t: 'text', left: 'Crew', right: s === who.ship && isAboard(who.person) ? 'You are aboard' : 'Nobody aboard', tone: s === who.ship && isAboard(who.person) ? undefined : 'dim' });
    lines.push(
      { t: 'text', left: 'Status', right: s.hull.sinking > 0 ? 'Sinking' : speed(s.motion) < 0.3 ? 'Stopped' : 'Under way', tone: s.hull.sinking > 0 ? 'bad' : undefined },
      { t: 'text', left: 'Speed', right: `${(speed(s.motion) * 1.944).toFixed(1)} kn` },
      ...(order ? [{ t: 'text' as const, left: 'Orders', right: `${orderText(world, s, order)}${s.orders!.length > 1 ? `, then ${s.orders!.length - 1} more` : ''}` }] : []),
      { t: 'head', text: 'HULL' },
      { t: 'bar', frac: s.health.hp / componentDef(s, 'health').max, tone: s.health.hp / componentDef(s, 'health').max < 0.35 ? 'bad' : 'good' },
      { t: 'text', left: 'Hull', right: `${Math.max(0, Math.ceil(s.health.hp))} / ${componentDef(s, 'health').max}` },
      { t: 'text', left: 'Length', right: `${componentDef(s, 'hull').length} m` },
      // Every gun she has fitted, torpedo tubes among them. An empty mount is not counted.
      { t: 'text', left: 'Guns', right: String(s.guns.mounts.filter((g) => g.gun !== null).length) },
      { t: 'text', left: 'Hold', right: mine ? `${storageUsed(s.storage)} / ${s.storage.capacity}` : String(s.storage.capacity) },
    );
    // What has been shot away, which anyone can see.
    const lost = s.breakage.broken.map((i) => spotsOf(s.kind)[i].sort);
    if (lost.length) lines.push({ t: 'text', left: 'Broken', right: [...new Set(lost)].map((sort) => `${lost.filter((l) => l === sort).length} ${sort}`).join(', '), tone: 'bad' });
    // What you know depends on whose ship it is.
    if (mine) for (const st of storageStacks(s.storage).slice(0, 6)) lines.push({ t: 'text', left: ITEMS[st.id].name, right: String(st.qty) });
    else lines.push({ t: 'text', left: 'Cargo unknown until she is sunk', tone: 'dim' });
    // Her guns, which anyone can see: how many she has of each sort, in the order they first stand along her, and last how many of her mounts are empty.
    const sorts = new Map<string, number>();
    let empty = 0;
    for (const g of s.guns.mounts) {
      if (g.gun === null) empty++;
      else sorts.set(GUNS[g.gun].name, (sorts.get(GUNS[g.gun].name) ?? 0) + 1);
    }
    lines.push({ t: 'head', text: 'GUNS' });
    for (const [name, n] of sorts) lines.push({ t: 'text', left: name, right: `× ${n}` });
    if (empty) lines.push({ t: 'text', left: 'Empty mount', right: `× ${empty}`, tone: 'dim' });
    return { title: mine ? `Your ship · ${kindDef(s.kind).name}` : owner ? `${owner.name} · ${kindDef(s.kind).name}` : kindDef(s.kind).name, lines };
  },
  actions: (_g, s, who) => {
    if (s.owner !== who.id) return [];
    const out: ActionDef[] = [];
    if (canBoard(who.person, s)) out.push({ id: 'board', label: 'Climb aboard', enabled: true });
    if (s.orders?.length) out.push({ id: 'stop', label: 'Call off her orders', enabled: true });
    return out;
  },
  act: (_g, s, id, who) => {
    if (id === 'board') board(who, s);
    if (id === 'stop') clearOrders(s);
  },
};

/** What a ship is doing about the first of her orders, in a few words. */
function orderText(world: World, s: Ship, order: Order): string {
  const at = orderPoint(world, s, order);
  const off = at ? `${Math.hypot(at.x - s.pos.x, at.y - s.pos.y).toFixed(0)} m off` : '';
  switch (order.do) {
    case 'move':
      return `Sailing to a point ${off}`;
    case 'attack': {
      const target = byId(world, order.target);
      return target && at ? `Attacking a ${kindDef(target.kind).name.toLowerCase()} ${off}` : 'Attacking';
    }
    case 'gather': {
      const goods = byId(world, order.from)?.stack;
      return at ? `Gathering ${goods ? ITEMS[goods.item].name.toLowerCase() : 'what floats near'} ${off}` : 'Gathering';
    }
  }
}

/** Every kind of thing that can be inspected, in the order clicks are tried: what sits on top first. */
const KINDS: [EntityKind, Inspectable<{ id: number }>][] = [
  ['creature', creature as unknown as Inspectable<{ id: number }>],
  ['drop', drop as unknown as Inspectable<{ id: number }>],
  ['ship', ship as unknown as Inspectable<{ id: number }>],
  ['nature', nature as unknown as Inspectable<{ id: number }>],
];
const BY_KIND = new Map(KINDS);

function resolve(world: World, ref: Ref): { e: { id: number }; kind: Inspectable<{ id: number }> } | null {
  const kind = BY_KIND.get(ref.kind)!;
  const e = kind.all(world).find((o) => o.id === ref.id);
  return e ? { e, kind } : null;
}

/** The topmost thing at a world point. `slop` widens small targets (pass a few screen pixels' worth of metres). */
export function pickAt(world: World, x: number, y: number, slop = 0): Ref | null {
  for (const [name, kind] of KINDS) {
    for (const e of kind.all(world)) if (kind.hit(world, e, x, y, slop)) return { kind: name, id: e.id };
  }
  return null;
}

/** Everything the detail view shows about a thing, or null if it no longer exists. */
export function inspect(world: World, ref: Ref, who: Player): { info: Info; actions: ActionDef[] } | null {
  const r = resolve(world, ref);
  if (!r) return null;
  const b = r.kind.bounds(world, r.e);
  const d = r.kind.describe(world, r.e, who);
  // Distance is common to everything: from the ship if you are aboard her, else from you.
  const me = isAboard(who.person) ? who.ship.pos : who.person.pos;
  const dist = Math.hypot(b.x - me.x, b.y - me.y);
  const self = ref.kind === 'ship' && r.e === who.ship && isAboard(who.person);
  const lines = [...d.lines];
  if (!self) lines.splice(1, 0, { t: 'text', left: 'Distance', right: `${dist.toFixed(0)} m` });
  return { info: { title: d.title, ...b, lines }, actions: r.kind.actions(world, r.e, who) };
}

/** Carry out one of the actions `inspect` offered. */
export function act(game: Game, ref: Ref, id: string, who: Player): void {
  const r = resolve(game, ref);
  if (!r) return;
  if (!r.kind.actions(game, r.e, who).some((a) => a.id === id && a.enabled)) return;
  r.kind.act(game, r.e, id, who);
}
