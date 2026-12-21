import { create, each, remove } from '../entities.ts';
import type { With } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { directionAwayFromNearestLand, distanceToNearestShoreline, HOME, pierClosest } from '../islands.ts';
import { addItem, createStorage, removeItem, storageStacks } from '../items.ts';
import type { ItemId } from '../items.ts';
import { kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { distanceToNearestObstacle, outline, stepFootprints } from './footprint.ts';
import { distanceToShape } from '../shapes.ts';
import { hurt, mend, unhurt } from './health.ts';
import { harborOf, harborsOf } from './pier.ts';
import { dropItems, spill } from './stack.ts';
import { sources } from './supply.ts';
import { ships } from './hull.ts';

// Building: something put up by players, modelled on Factorio's blueprints.
//
// Placing one costs nothing and builds nothing: it leaves a ghost, a plan drawn on the
// ground. Ghosts are then built for you, out of materials carried from a ship's hold
// while she lies stopped nearby, or from a storehouse in reach. The same goes for
// improving one and for taking one down: you mark the job, and the crew does it when
// there is somewhere to supply or receive the materials.
//
// Each player has a crew of their own, which does one piece of work at a time on the jobs
// that player asked for, oldest first. Nobody waits behind anybody else's building.

export type Cost = Partial<Record<ItemId, number>>;

export interface BuildingDef {
  /** The materials it takes to build. */
  cost: Cost;
  /** Where it may stand: on an island, or running out to sea from a shoreline. */
  site: 'land' | 'shore';
  /** The kind it can be improved into, by id. */
  upgradeTo?: string;
  /**
   * It can be set out facing any way, as a wall can. It is then not put on the whole-metre
   * grid, and an end of it set down near an end of another is joined to it.
   */
  turns?: boolean;
}

export interface Building {
  /** A ghost is only a plan until its materials have been delivered. */
  built: boolean;
  /** Materials delivered so far toward the current job (building the ghost, or the upgrade). */
  delivered: Cost;
  /** Marked to be improved into this kind. */
  upgrade: KindId | null;
  /** Marked to be taken down. */
  demolish: boolean;
  /** The item the last delivery attempt could not find, for the HUD. */
  missing: ItemId | null;
  /** The player who asked for the job in hand, by id: it waits its turn among their jobs. Not saved, so after a restart it is nobody's. */
  askedBy?: number;
  /** Part of the world, not built by anyone: it cannot be removed. */
  fixed?: boolean;
}

/** Everything a building has. `heading` is the way a pier runs; it means nothing for the rest. */
export type BuildingEntity = With<'pos' | 'heading' | 'building'>;

/** What a player can set out with the hammer (bigger kinds are reached by improving these). */
export const BUILDABLE: KindId[] = ['chest', 'storehouse', 'wall', 'harbor-small'];
/** An end of something that turns, set down within this of an end of another, is joined to it, in metres. */
const JOIN = 1;
/** Seconds per unit of material carried to a site, or per building taken down. */
export const WORK_TIME = 0.35;
/** How far from themselves a person can set something out to be built, in metres. */
export const BUILD_REACH = 6;
const HARBOR_SPACING = 70;
const SHORE_SNAP = 30;

/** Every building and ghost in the world, oldest first. */
export function buildings(world: World): Generator<BuildingEntity> {
  return each(world, 'pos', 'heading', 'building');
}

/** A building's numbers, by kind. */
function defOf(kind: KindId): BuildingDef {
  return kindDef(kind).building!;
}

/** How much clear ground a kind needs round its middle, in metres. */
function radiusOf(kind: KindId): number {
  return kindDef(kind).footprint?.radius ?? 1;
}

/** Put the home harbour into a new world as a building: already built, and permanent. */
export function createHomeBuilding(game: Game): void {
  create(
    game,
    'harbor-large',
    {
      pos: { x: HOME.pier.x0 + Math.cos(HOME.spawn.facing) * 8, y: HOME.pier.y0 + Math.sin(HOME.spawn.facing) * 8 },
      heading: HOME.spawn.facing,
      building: { built: true, delivered: {}, upgrade: null, demolish: false, missing: null, fixed: true },
    },
    HOME.harbor.id,
  );
  stepFootprints(game);
}

export function costEntries(cost: Cost): [ItemId, number][] {
  return (Object.entries(cost) as [ItemId, number][]).filter(([, n]) => n > 0);
}

/** What a building's current job needs in total: the build cost for a ghost, the difference for an upgrade. */
export function jobCost(e: BuildingEntity): Cost {
  const b = e.building;
  if (!b.built) return defOf(e.kind).cost;
  if (!b.upgrade) return {};
  const from = defOf(e.kind).cost;
  const out: Cost = {};
  for (const [item, n] of costEntries(defOf(b.upgrade).cost)) out[item] = Math.max(0, n - (from[item] ?? 0));
  return out;
}

/** 0..1: how much of the current job's material has arrived. */
export function jobProgress(e: BuildingEntity): number {
  let need = 0;
  let have = 0;
  for (const [item, n] of costEntries(jobCost(e))) {
    need += n;
    have += Math.min(n, e.building.delivered[item] ?? 0);
  }
  return need ? have / need : 1;
}

export function hasJob(e: BuildingEntity): boolean {
  const b = e.building;
  return !b.built || b.upgrade !== null || b.demolish;
}

// --- Damage -------------------------------------------------------------------------

/** Take this much off a built structure. True if that brings it down. Ghosts, fixed pieces and anything with no health are left alone. */
export function damageBuilding(game: Game, e: BuildingEntity, amount: number): boolean {
  const hp = kindDef(e.kind).health;
  if (!e.building.built || e.building.fixed || !e.health || !hp || e.removed) return false;
  if (!hurt(e.health, amount)) return false;
  // It comes down: what it held spills out, and it is no longer in the way.
  if (e.storage) spill(game, e.storage, e.pos.x, e.pos.y, 2);
  game.events.push({ type: 'destroyed', name: kindDef(e.kind).name, x: e.pos.x, y: e.pos.y });
  remove(e);
  game.harbors = harborsOf(game.entities);
  stepFootprints(game);
  return true;
}

/** Hurt every built structure whose footprint the blast reaches. */
export function damageBuildingsNear(game: Game, x: number, y: number, radius: number, amount: number): void {
  for (const e of buildings(game)) {
    if (!e.building.built || !e.health) continue;
    if (distanceToShape(outline(e, kindDef(e.kind).footprint!), x, y) > radius) continue;
    damageBuilding(game, e, amount);
  }
}

// --- Placement ---------------------------------------------------------------------

export interface Placement {
  ok: boolean;
  /** Why not, when it is not. */
  reason: string;
  /** Where the building would actually go: snapped to the grid, or to the shoreline. */
  x: number;
  y: number;
  rot: number;
}

/**
 * Where a building would go if placed at a point, and whether it may. `by` is whoever is
 * placing it: it has to go within their reach. Without one, only the ground is considered.
 */
export function checkPlacement(world: World, kind: KindId, x: number, y: number, by?: { x: number; y: number }, rot = 0): Placement {
  const p = defOf(kind).turns ? fitsTurned(world, kind, x, y, rot) : fits(world, kind, x, y);
  // For a harbour, where the pier meets the shore is what has to be in reach.
  if (p.ok && by && Math.hypot(p.x - by.x, p.y - by.y) > BUILD_REACH) return { ...p, ok: false, reason: 'Too far away' };
  return p;
}

/** The two ends of something that turns, standing at a point and facing a way. */
function endsOf(kind: KindId, x: number, y: number, rot: number): { x: number; y: number }[] {
  const half = kindDef(kind).footprint!.size[0] / 2;
  return [-half, half].map((d) => ({ x: x + Math.cos(rot) * d, y: y + Math.sin(rot) * d }));
}

/**
 * Whether the ground will take something that turns, such as a wall, at a point and facing a
 * way. An end near the end of another is first joined to it. Then it must stand on dry land
 * along its whole length, and lie across nothing: its ends may touch what is there, its middle may not.
 */
function fitsTurned(world: World, kind: KindId, x: number, y: number, rot: number): Placement {
  const [length, width] = kindDef(kind).footprint!.size;
  const others = [...buildings(world)].filter((e) => defOf(e.kind).site === 'land');
  join: for (const end of endsOf(kind, x, y, rot)) {
    for (const e of others) {
      if (!defOf(e.kind).turns) continue;
      for (const theirs of endsOf(e.kind, e.pos.x, e.pos.y, e.heading)) {
        if (Math.hypot(theirs.x - end.x, theirs.y - end.y) > JOIN) continue;
        x += theirs.x - end.x;
        y += theirs.y - end.y;
        break join;
      }
    }
  }
  const p = { x, y, rot };
  // Places along its middle line, stopping far enough short of each end that another may meet it there square on.
  const span = length - 2.2 * width;
  const along = [-0.5, -0.25, 0, 0.25, 0.5].map((t) => ({ x: x + Math.cos(rot) * t * span, y: y + Math.sin(rot) * t * span }));
  if (endsOf(kind, x, y, rot).some((end) => distanceToNearestShoreline(end.x, end.y) >= -0.7)) return { ok: false, reason: 'Must stand on dry land', ...p };
  for (const at of along) {
    // What is planned is not yet in the way of anyone, so it is asked of each building's own outline, and then of trees and rocks.
    for (const e of others) {
      const shape = outline(e, kindDef(e.kind).footprint!);
      if (distanceToShape(shape, at.x, at.y) < width / 2 - 0.1) return { ok: false, reason: 'Something is already there', ...p };
    }
    if (distanceToNearestObstacle(world, at.x, at.y, 'ground') < width / 2 - 0.1) return { ok: false, reason: 'Something is already there', ...p };
  }
  return { ok: true, reason: '', ...p };
}

/** Whether the ground will take a building at a point, whoever is asking. */
function fits(world: World, kind: KindId, x: number, y: number): Placement {
  if (defOf(kind).site === 'land') {
    // Whole-metre grid.
    const p = { x: Math.round(x), y: Math.round(y), rot: 0 };
    const r = radiusOf(kind);
    if (distanceToNearestShoreline(p.x, p.y) >= -r - 0.7) return { ok: false, reason: 'Must stand on dry land', ...p };
    for (const e of buildings(world)) {
      if (defOf(e.kind).site === 'land' && Math.hypot(e.pos.x - p.x, e.pos.y - p.y) < r + radiusOf(e.kind)) return { ok: false, reason: 'Something is already there', ...p };
    }
    // Nor where a tree or a rock stands, or anything else in the way of whoever walks.
    if (distanceToNearestObstacle(world, p.x, p.y, 'ground') < r) return { ok: false, reason: 'Something is already there', ...p };
    return { ok: true, reason: '', ...p };
  }

  // A harbour snaps to the nearest shoreline and runs straight out to sea.
  const off = distanceToNearestShoreline(x, y);
  if (off >= SHORE_SNAP || off < -SHORE_SNAP) return { ok: false, reason: 'Place it on a shoreline', x, y, rot: 0 };
  const seaward = directionAwayFromNearestLand(x, y);
  const rot = Math.atan2(seaward.y, seaward.x);
  const p = { x: x - seaward.x * off, y: y - seaward.y * off, rot };
  const planned = [...buildings(world)].filter((e) => !e.building.built && defOf(e.kind).site === 'shore').map((e) => e.pos);
  const feet = [...world.harbors.map((h) => ({ x: h.pier.x0, y: h.pier.y0 })), ...planned];
  for (const f of feet) {
    if (Math.hypot(f.x - p.x, f.y - p.y) < HARBOR_SPACING) return { ok: false, reason: 'Too close to another harbour', ...p };
  }
  // The largest pier this could grow into must reach open water.
  for (const out of [40, 80, 110]) {
    if (distanceToNearestShoreline(p.x + Math.cos(rot) * out, p.y + Math.sin(rot) * out) < 15) return { ok: false, reason: 'Not enough open water', ...p };
  }
  return { ok: true, reason: '', ...p };
}

/** Leave a ghost. Costs nothing; it is built when materials arrive. `by` is where whoever is placing it stands, who must be within reach, `who` is the player whose job it is, and `rot` is the way it faces, for a kind that turns. */
export function placeGhost(game: Game, kind: KindId, x: number, y: number, by?: { x: number; y: number }, who?: number, rot = 0): BuildingEntity | null {
  const p = checkPlacement(game, kind, x, y, by, rot);
  if (!p.ok) return null;
  return create(game, kind, {
    pos: { x: p.x, y: p.y },
    heading: p.rot,
    building: { built: false, delivered: {}, upgrade: null, demolish: false, missing: null, askedBy: who },
  }) as BuildingEntity;
}

/** The building or ghost under a point, if any: the newest first. */
export function buildingAt(world: World, x: number, y: number): BuildingEntity | null {
  for (const e of [...buildings(world)].reverse()) {
    if (defOf(e.kind).turns) {
      if (distanceToShape(outline(e, kindDef(e.kind).footprint!), x, y) < 0.3) return e;
    } else if (defOf(e.kind).site === 'land') {
      if (Math.hypot(e.pos.x - x, e.pos.y - y) < radiusOf(e.kind) + 0.3) return e;
    } else {
      const h = harborOf(e);
      if (h && pierClosest(h.pier, x, y).d < 4) return e;
    }
  }
  return null;
}

// --- Marking jobs -------------------------------------------------------------------

/** Why a built building cannot be marked to be improved, or '' if it can. */
export function upgradeBlock(e: BuildingEntity): string {
  const b = e.building;
  if (!b.built) return 'Not built yet';
  if (!defOf(e.kind).upgradeTo) return 'Nothing to upgrade to';
  if (b.demolish) return 'Marked for removal';
  if (b.upgrade) return 'Already marked for upgrade';
  return '';
}

/** Mark a built building to be improved, as a job of this player's. Returns why not, or '' on success. */
export function markUpgrade(e: BuildingEntity, who?: number): string {
  const block = upgradeBlock(e);
  if (block) return block;
  e.building.upgrade = defOf(e.kind).upgradeTo as KindId;
  e.building.delivered = {};
  e.building.askedBy = who;
  return '';
}

export function demolishBlock(world: World, e: BuildingEntity): string {
  const b = e.building;
  if (b.fixed) return 'It is part of the island';
  if (b.built && b.demolish) return 'Already marked for removal';
  if (b.built && ships(world).some((ship) => ship.mooring?.harbor === e.id && ship.hull.sinking === 0)) return 'A ship is moored there';
  return '';
}

/** Mark a building to be taken down, as a job of this player's; a ghost is simply cancelled. Returns why not, or ''. */
export function markDemolish(game: Game, e: BuildingEntity, who?: number): string {
  if (!e.building.built) {
    cancelJob(game, e);
    return '';
  }
  const block = demolishBlock(game, e);
  if (block) return block;
  if (e.building.upgrade) cancelJob(game, e);
  e.building.demolish = true;
  e.building.askedBy = who;
  return '';
}

/**
 * Call off whatever is planned for a building: cancel a ghost, an upgrade or a
 * removal. Materials already delivered go back to the ship if she is in reach,
 * and are otherwise left on the ground.
 */
export function cancelJob(game: Game, e: BuildingEntity): void {
  const b = e.building;
  if (b.demolish) {
    b.demolish = false;
    delete b.askedBy;
    return;
  }
  if (b.built && !b.upgrade) return;
  giveBack(game, e, b.delivered);
  b.delivered = {};
  b.upgrade = null;
  delete b.askedBy;
  if (!b.built) remove(e);
}

// --- The work ------------------------------------------------------------------------

function giveBack(game: Game, e: BuildingEntity, items: Cost): void {
  // A building being taken down cannot receive its own materials.
  const stores = sources(game, e.pos, e.building.demolish ? e : null);
  for (const [item, n] of costEntries(items)) {
    let left = n;
    for (const store of stores) left -= addItem(store, item, left);
    if (left > 0) dropItems(game, e.pos.x, e.pos.y, item, left, 2);
  }
}

function finish(game: Game, e: BuildingEntity): void {
  const b = e.building;
  if (!b.built) {
    b.built = true;
    const cap = kindDef(e.kind).storage?.capacity;
    if (cap) e.storage = createStorage(cap);
    const hp = kindDef(e.kind).health;
    if (hp) e.health = unhurt(hp);
  } else if (b.upgrade) {
    e.kind = b.upgrade;
    b.upgrade = null;
    // A bigger store keeps what it held, and comes out whole.
    const cap = kindDef(e.kind).storage?.capacity;
    if (cap && e.storage) e.storage.capacity = cap;
    const hp = kindDef(e.kind).health;
    if (hp) {
      if (e.health) mend(e.health, hp);
      else e.health = unhurt(hp);
    }
  }
  b.delivered = {};
  b.missing = null;
  delete b.askedBy;
  game.harbors = harborsOf(game.entities);
  stepFootprints(game);
  game.events.push({ type: 'built', name: kindDef(e.kind).name, x: e.pos.x, y: e.pos.y });
}

function takeDown(game: Game, e: BuildingEntity): void {
  giveBack(game, e, defOf(e.kind).cost);
  if (e.storage) for (const { id, qty } of storageStacks(e.storage)) dropItems(game, e.pos.x, e.pos.y, id, qty, 2);
  remove(e);
  game.harbors = harborsOf(game.entities);
  stepFootprints(game);
  game.events.push({ type: 'demolished', name: kindDef(e.kind).name, x: e.pos.x, y: e.pos.y });
}

/** The queue for jobs that no player in the world asked for: those in a world brought back from a save, and those of someone who has left. */
const NOBODY = 0;

/**
 * Every player's crew, and one more for the jobs that are nobody's, does a piece of work
 * every WORK_TIME on the oldest of its jobs that can be served.
 */
export function stepBuildings(game: Game, dt: number): void {
  const here = new Set(game.players.map((p) => p.id));
  const queues = new Map<number, BuildingEntity[]>();
  for (const e of buildings(game)) {
    if (!hasJob(e)) continue;
    const who = e.building.askedBy !== undefined && here.has(e.building.askedBy) ? e.building.askedBy : NOBODY;
    queues.set(who, [...(queues.get(who) ?? []), e]);
  }
  // A crew with nothing to do keeps no timer: it starts on its next job at once.
  const timers = new Map<number, number>();
  for (const [who, jobs] of queues) {
    const left = Math.max(0, (game.workTimers.get(who) ?? 0) - dt);
    timers.set(who, left === 0 && work(game, jobs) ? WORK_TIME : left);
  }
  game.workTimers = timers;
}

/** One crew's turn: the oldest of these jobs that can be served gets one unit of material carried to it, or is taken down. True if that took the crew's time. */
function work(game: Game, jobs: BuildingEntity[]): boolean {
  for (const e of jobs) {
    const b = e.building;
    // A storehouse cannot build or improve itself out of its own stock while it is only a plan,
    // but a built one may pay for its own upgrade.
    const stores = sources(game, e.pos, b.demolish ? e : null);
    if (!stores.length) continue;
    if (b.demolish) {
      takeDown(game, e);
      return true;
    }
    b.missing = null;
    let waiting = false;
    for (const [item, n] of costEntries(jobCost(e))) {
      if ((b.delivered[item] ?? 0) >= n) continue;
      waiting = true;
      if (!stores.some((store) => removeItem(store, item, 1) === 1)) {
        b.missing ??= item;
        continue;
      }
      b.delivered[item] = (b.delivered[item] ?? 0) + 1;
      game.events.push({ type: 'supplied', item, x: e.pos.x, y: e.pos.y });
      if (jobProgress(e) >= 1) finish(game, e);
      return true;
    }
    // Nothing was owed after all: it is finished, and that costs the crew no time.
    if (!waiting) {
      finish(game, e);
      return false;
    }
  }
  return false;
}
