import { addItem } from './items.ts';
import type { ItemId } from './items.ts';
import { STARTING_GRENADES, stepThrowers } from './components/thrower.ts';
import { makeRng, TAU } from './math.ts';
import { homeSpawns, respawnCreatures, separateCreatures, spawnCreature, stepCreatures } from './components/creature.ts';
import type { CreatureSpawn } from './components/creature.ts';
import { stepHealth } from './components/health.ts';
import { stepFighters } from './components/fighter.ts';
import { applyCommands } from './commands.ts';
import { stepBullets } from './components/bullet.ts';
import { stepBursts } from './components/burst.ts';
import { stepCannonballs } from './components/cannonball.ts';
import { stepTorpedoes } from './components/torpedo.ts';
import { stepDrift } from './components/drift.ts';
import { stepStacks } from './components/stack.ts';
import { remove, sweep } from './entities.ts';
import type { Entity } from './entities.ts';
import { def } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { createHomeBuilding, stepBuildings } from './components/building.ts';
import { harborsOf } from './components/pier.ts';
import { stepGuns, makeReady } from './components/guns.ts';
import { face } from './components/heading.ts';
import { mend } from './components/health.ts';
import { createShip, raise, separateShips, ships, SINK_TIME, stepGrounding, stepSinking } from './components/hull.ts';
import { clearIntents, stepPilots } from './components/intent.ts';
import { stepOrders } from './components/orders.ts';
import type { Ship } from './components/hull.ts';
import { berthPose, berthTaken, castOff, dockCheck, moor, stepMoorings } from './components/mooring.ts';
import type { DockRefusal } from './components/mooring.ts';
import { stepChunks } from './chunks.ts';
import { stepRegrowth } from './components/resource.ts';
import type { Regrowth } from './components/resource.ts';
import { nearLand, stepFootprints } from './components/footprint.ts';
import type { Obstacles } from './components/footprint.ts';
import { drive } from './components/motion.ts';
import { ENEMY_KINDS, MAX_ENEMIES, openWaterNearHome, respawnEnemies, spawnEnemy, stepPatrols } from './components/patrol.ts';
import { availableAction, canBoard, createPerson, goOverboard, interact as personInteract, isAboard, isAtHelm, putAshore, standAtHelm, stepWalking } from './components/place.ts';
import type { Action, Person } from './components/place.ts';
import { place } from './components/pos.ts';
import { makeWhole, stepBreakage } from './components/breakage.ts';
import type { SpotSort } from './components/breakage.ts';
import { stepSails, stow } from './components/sails.ts';
import { getHarbor, HOME } from './islands.ts';
import type { Harbor } from './islands.ts';

/** What shot can come down on. */
export type Surface = 'hull' | 'structure' | 'land' | 'water';

/** Things that happened this step, for the renderer (and later, the network) to react to. */
type Happening =
  | { type: 'fire'; x: number; y: number; dir: number }
  | { type: 'splash'; x: number; y: number }
  /** Shot came down: `shot` is its kind, `surface` is what on, `dir` the way it was going. On a hull, `ship` is hers and `z` how high it struck; on a structure, `on` is its kind. */
  | { type: 'impact'; x: number; y: number; shot: KindId; surface: Surface; dir: number; ship?: number; on?: KindId; z?: number }
  /** Something on a ship is broken by a hit: told to whoever she belongs to. */
  | { type: 'broke'; x: number; y: number; what: SpotSort }
  | { type: 'sunk'; x: number; y: number }
  | { type: 'swing'; x: number; y: number; dir: number; armed: boolean }
  | { type: 'shoot'; x: number; y: number; dir: number; item: ItemId }
  | { type: 'shot-spent'; x: number; y: number }
  /** A grenade leaves a hand, and one goes off. One that lands in the sea is a `splash`. */
  | { type: 'throw'; x: number; y: number }
  | { type: 'explode'; x: number; y: number }
  | { type: 'creature-hit'; x: number; y: number }
  | { type: 'creature-die'; x: number; y: number }
  | { type: 'player-hit'; x: number; y: number }
  | { type: 'player-die'; x: number; y: number; player: number }
  | { type: 'docked'; harbor: string }
  | { type: 'cast-off'; harbor: string }
  | { type: 'dock-refused'; harbor: string; reason: DockRefusal }
  | { type: 'supplied'; item: ItemId; x: number; y: number }
  | { type: 'built'; name: string; x: number; y: number }
  | { type: 'demolished'; name: string; x: number; y: number }
  /** A tool bites into a tree or a rock, and one is spent and comes down. */
  | { type: 'chop'; x: number; y: number }
  | { type: 'felled'; x: number; y: number }
  | { type: 'pickup'; item: ItemId; qty: number; into: 'hold' | 'pack' }
  | { type: 'no-room'; item: ItemId; into: 'hold' | 'pack' };

/** `to` names the one player an event concerns; without it, everyone in sight hears of it. */
export type GameEvent = Happening & { to?: number };

/** Someone playing: their ship, their body, and what they are currently asking for. */
export interface Player {
  id: number;
  name: string;
  /**
   * The ship they are aboard, or the one they were last aboard. They may own
   * others (see `fleet`); those lie wherever they were left.
   */
  ship: Ship;
  /** Their own body. */
  person: Person;
  input: PlayerInput;
  kills: number;
  /** What they have to spend. It is earned by sinking ships and lost when they die. */
  gold: number;
  /** May they do what only someone running the game may, such as putting themselves anywhere (see `teleport`)? */
  admin: boolean;
}

/**
 * The world: everything in it that a client may be shown. A client holds one of these,
 * rebuilt from each snapshot, and only reads it. It has no viewpoint: who is looking is
 * kept by whoever is looking.
 */
export interface World {
  time: number;
  /** Everyone in the world. The rules treat them all alike. */
  players: Player[];
  /** Everything in the world but the players, of whatever kind (see entities.ts): what sails, what is built or planned, what lives wild, what flies and what lies loose. */
  entities: Entity[];
  /** The harbours standing: the home harbour first, then each built one. Worked out again whenever one is built or taken down. */
  harbors: Harbor[];
  /** Everything that stands in the way, arranged for finding what is near a point (see footprint.ts). The server gathers them at the start of each step; a client is not sent them. */
  obstacles?: Obstacles;
}

/** The world, and what only the server needs to step it. */
export interface Game extends World {
  events: GameEvent[];
  /** Commands that have arrived since the last step, in the order they came. The next step carries them out first. */
  pending: { who: Player; command: unknown }[];
  rng: () => number;
  respawn: number;
  /** How many enemies the world keeps afloat at once. */
  maxEnemies: number;
  nextId: number;
  /** Seconds until each player's crew does its next piece of construction work, by the player's id. See stepBuildings. */
  workTimers: Map<number, number>;
  /** The chunks whose trees and rocks have been put into the world (see chunks.ts). */
  chunks: Set<string>;
  /** What has been felled or broken and is waiting to come back, soonest first (see resource.ts). */
  regrowth: Regrowth[];
  /** Where creatures live, and how long until each empty one is filled again. */
  creatureSpawns: CreatureSpawn[];
}

export interface PlayerInput {
  /** Rudder order while at the helm. */
  turn: number;
  /** Walk / swim direction while off the ship (world axes: x east, y south). */
  moveX?: number;
  moveY?: number;
  /** Swing at whatever is in front of you (on foot only). */
  attack?: boolean;
  /** The point in the world her turrets are to follow, while at the helm of a ship that has any. */
  aimAt?: { x: number; y: number };
  /** World angle to swing toward. Without it, a swing faces the nearest creature in range. */
  aim?: number;
}

/** A world with nobody in it yet. Players arrive through `addPlayer`. */
export function createWorld(seed = 1): Game {
  const game: Game = {
    time: 0,
    players: [],
    events: [],
    pending: [],
    rng: makeRng(seed),
    respawn: 0,
    maxEnemies: MAX_ENEMIES,
    nextId: 1,
    entities: [],
    harbors: harborsOf([]),
    workTimers: new Map(),
    chunks: new Set(),
    regrowth: [],
    creatureSpawns: homeSpawns(),
  };
  createHomeBuilding(game);
  for (let i = 0; i < game.creatureSpawns.length; i++) spawnCreature(game, i);
  // Start with one of each so every class is on show.
  for (const kind of ENEMY_KINDS) spawnEnemy(game, kind);
  return game;
}

/** The interact key: leave or take the helm, jump overboard, or climb aboard. */
/** What holding F would do right now. */
export type HoldAction = 'dock' | 'cast-off' | 'overboard' | 'refused';

export function holdAction(world: World, who: Player): HoldAction | null {
  const c = who.person;
  if (!isAboard(c)) return null;
  if (!isAtHelm(c)) return 'overboard';
  if (who.ship.mooring) return 'cast-off';
  const check = dockCheck(world, who.ship);
  if (!check) return 'overboard';
  return check.refusal ? 'refused' : 'dock';
}

/** Carry out the hold-F action: dock, cast off, or jump overboard. */
export function holdInteract(game: Game, who: Player): HoldAction | null {
  const action = holdAction(game, who);
  const ship = who.ship;
  if (action === 'overboard') goOverboard(who.person, ship, game);
  else if (action === 'cast-off') {
    const harbor = getHarbor(game.harbors, ship.mooring!.harbor);
    castOff(ship);
    game.events.push({ type: 'cast-off', harbor: harbor?.name ?? 'harbour', to: who.id });
  } else if (action === 'dock' || action === 'refused') {
    const check = dockCheck(game, ship)!;
    if (check.refusal) game.events.push({ type: 'dock-refused', harbor: check.harbor.name, reason: check.refusal, to: who.id });
    else {
      moor(ship, check.harbor, check.berth);
      game.events.push({ type: 'docked', harbor: check.harbor.name, to: who.id });
    }
  }
  return action;
}

/** Every ship a player owns, oldest first. */
export function fleet(world: World, who: Player): Ship[] {
  return ships(world).filter((s) => s.owner === who.id);
}

/** The player with this id, if they are in the world. */
export function playerById(world: World, id: number): Player | undefined {
  return world.players.find((p) => p.id === id);
}

/** Whose ship this is, if anyone's. */
export function ownerOf(world: World, ship: Ship): Player | null {
  if (ship.owner === undefined) return null;
  return world.players.find((p) => p.id === ship.owner) ?? null;
}

/** Is anyone aboard her? An owned ship with nobody aboard lies where she was left. */
export function crewed(world: World, ship: Ship): boolean {
  const owner = ownerOf(world, ship);
  return !!owner && owner.ship === ship && isAboard(owner.person);
}

/** The ship of theirs a player in the water or ashore could climb aboard right now: the nearest in reach. */
export function boardable(world: World, who: Player): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const s of ships(world)) {
    if (s.owner !== who.id || !canBoard(who.person, s)) continue;
    const d = Math.hypot(s.pos.x - who.person.pos.x, s.pos.y - who.person.pos.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** What pressing the interact key would do right now. */
export function action(world: World, who: Player): Action | null {
  const c = who.person;
  if (isAboard(c)) return availableAction(c, who.ship);
  return boardable(world, who) ? 'board' : null;
}

/** Climb aboard one of their ships. She becomes the ship they sail. */
export function board(who: Player, ship: Ship, world: World): boolean {
  if (ship.owner !== who.id || !canBoard(who.person, ship)) return false;
  who.ship = ship;
  personInteract(who.person, ship, world);
  return true;
}

export function interact(game: Game, who: Player): Action | null {
  if (isAboard(who.person)) return personInteract(who.person, who.ship, game);
  const ship = boardable(game, who);
  return ship && board(who, ship, game) ? 'board' : null;
}

/** Somewhere at home for a ship to lie: a free berth she fits, or failing that at anchor off the pier. */
function bringHome(game: Game, ship: Ship): void {
  drive(ship.motion, 0, 0);
  stow(ship.sails);
  raise(ship.hull);
  castOff(ship);
  const h = HOME.harbor;
  for (let i = 0; i < h.berths.length; i++) {
    if (def(ship, 'hull').length > h.berths[i].maxLength || berthTaken(game, h, i)) continue;
    const pose = berthPose(h.berths[i], def(ship, 'hull'));
    place(ship.pos, pose.x, pose.y);
    face(ship, pose.heading);
    moor(ship, h, i, true);
    return;
  }
  // No berth: anchor in the first clear spot in rows beyond the pier head.
  const out = HOME.spawn.facing;
  const others = ships(game).filter((o) => o !== ship);
  face(ship, out);
  for (let k = 0; k < 60; k++) {
    const along = 70 + Math.floor(k / 5) * 60;
    const across = ((k % 5) - 2) * 50;
    const x = HOME.pier.x1 + Math.cos(out) * along - Math.sin(out) * across;
    const y = HOME.pier.y1 + Math.sin(out) * along + Math.cos(out) * across;
    place(ship.pos, x, y);
    if (others.every((o) => Math.hypot(o.pos.x - x, o.pos.y - y) > 45)) return;
  }
}

/**
 * An admin puts themselves somewhere, for looking at the world and trying things out. At the
 * helm it is their ship that goes, and they with her, but only to open water. Otherwise it is
 * they alone: off whatever ship they are aboard, to stand or swim at the spot.
 */
export function teleport(game: Game, who: Player, x: number, y: number): void {
  if (!who.admin) return;
  const ship = who.ship;
  if (isAtHelm(who.person) && ship.hull.sinking === 0) {
    if (nearLand(game, x, y, def(ship, 'hull').length / 2)) return;
    castOff(ship);
    place(ship.pos, x, y);
    drive(ship.motion, 0, 0);
    return;
  }
  putAshore(who.person, x, y, who.person.heading);
}

/** Put a person on the home beach. */
function bringAshore(c: Person): void {
  putAshore(c, HOME.spawn.x, HOME.spawn.y, HOME.spawn.facing);
}

/** Someone joins the world: a ship at home, and them standing on the beach beside it. */
export function addPlayer(game: Game, name: string, kind: KindId = 'brig'): Player {
  const id = game.nextId++;
  const ship = createShip(game, kind, 0, 0, id);
  bringHome(game, ship);
  // Enough to try building: a few chests, a storehouse or a small harbour.
  addItem(ship.storage, 'timber', 24);
  addItem(ship.storage, 'iron', 8);
  const person = createPerson(game, id, ship);
  addItem(person.storage, 'grenade', STARTING_GRENADES);
  bringAshore(person);
  const player: Player = { id, name, ship, person, input: { turn: 0 }, kills: 0, gold: 0, admin: false };
  game.players.push(player);
  return player;
}

/** How many NPC ships ring a player who starts at sea, and how far off the nearest and the furthest lie. */
const START_NPCS = 5;
const START_RING_MIN = 90;
const START_RING_SPREAD = 80;

/**
 * A player who has just joined starts afloat instead of on the beach: their ship in open water,
 * them at her helm, and a ring of NPC ships close around them.
 */
export function startAtSea(game: Game, who: Player): void {
  const ship = who.ship;
  const at = openWaterNearHome(game);
  castOff(ship);
  place(ship.pos, at.x, at.y);
  face(ship, game.rng() * TAU - Math.PI);
  standAtHelm(who.person, ship);
  for (let i = 0; i < START_NPCS; i++) {
    // Evenly round the ship, with a little give so they do not form a perfect circle.
    const a = ((i + game.rng() * 0.5) / START_NPCS) * TAU;
    const d = START_RING_MIN + game.rng() * START_RING_SPREAD;
    const x = at.x + Math.cos(a) * d;
    const y = at.y + Math.sin(a) * d;
    // One that would lie on land is put in open water instead.
    spawnEnemy(game, undefined, nearLand(game, x, y, 35) ? undefined : { x, y });
  }
}

/** Another ship for someone who already has one. She arrives at home, empty, with nobody aboard. */
export function addShip(game: Game, who: Player, kind: KindId = 'brig'): Ship {
  const ship = createShip(game, kind, 0, 0, who.id);
  bringHome(game, ship);
  return ship;
}

/** Someone leaves, and their ships and their body go with them. */
export function removePlayer(game: Game, who: Player): void {
  game.players = game.players.filter((p) => p !== who);
  for (const s of fleet(game, who)) remove(s);
  remove(who.person);
}

/** Gold a player is paid for sinking a ship. */
export const BOUNTY = 100;

/** A player is paid this much gold. */
export function earn(who: Player, n: number): void {
  who.gold += n;
}

/** A player pays this much gold. Whoever calls this has checked that they have it. */
export function spend(who: Player, n: number): void {
  who.gold -= n;
}

/** A player has died, and all their gold is gone. */
export function loseGold(who: Player): void {
  who.gold = 0;
}

/**
 * A player's sunk ship comes back at home, empty. If they went down with her, they have died:
 * they wash up on the beach without their gold.
 */
function refloat(game: Game, who: Player, s: Ship): void {
  const wasAboard = who.ship === s && isAboard(who.person);
  mend(s.health, def(s, 'health'));
  makeReady(s.guns);
  makeWhole(s);
  bringHome(game, s);
  if (wasAboard) {
    bringAshore(who.person);
    loseGold(who);
  }
}

/** Ships that have finished sinking leave the world. A player's comes back at home; an enemy is gone. */
function removeSunk(game: Game): void {
  for (const s of ships(game)) {
    if (s.hull.sinking <= SINK_TIME) continue;
    const owner = ownerOf(game, s);
    if (owner) refloat(game, owner, s);
    else remove(s);
  }
}

/**
 * One step of the whole world: everything that happens in it, in the order it happens.
 * Each player's controls are whatever was last put in their `input`.
 */
export function stepGame(game: Game, dt: number): void {
  applyCommands(game);
  stepChunks(game);
  stepRegrowth(game);
  stepFootprints(game);

  // Decide: everything that acts is given its intent, by whoever is in charge of it.
  clearIntents(game);
  stepPilots(game);
  stepOrders(game);
  stepPatrols(game, dt);

  // Act.
  stepSinking(game, dt);
  stepMoorings(game, dt);
  stepSails(game, dt);
  stepGrounding(game, dt);
  stepGuns(game, dt);
  separateShips(game);
  stepWalking(game, dt);
  stepFighters(game, dt);
  stepBullets(game, dt);
  stepHealth(game, dt);
  stepBreakage(game, dt);
  stepCreatures(game, dt);
  separateCreatures(game);
  respawnCreatures(game, dt);
  stepBuildings(game, dt);
  stepCannonballs(game, dt);
  stepTorpedoes(game, dt);
  stepThrowers(game, dt);
  stepBursts(game, dt);
  stepDrift(game, dt);
  stepStacks(game, dt);
  removeSunk(game);
  respawnEnemies(game, dt);
  sweep(game);

  game.time += dt;
}
