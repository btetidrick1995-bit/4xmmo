// Headless sanity check of the sailing model: node scripts/sim-check.ts
import { PERSON_RADIUS } from '../src/sim/components/place.ts';
import { availableAction, goOverboard, helmPosition, isAboard, isAtHelm, isSwimming, putAshore, standAtHelm, standOnDeck, WALK_SPEED } from '../src/sim/components/place.ts';
import { action, addPlayer, addShip, BOUNTY, earn, spend, fleet, holdAction, holdInteract, interact, playerById, removePlayer, stepGame } from '../src/sim/game.ts';
import { addItem, createStorage, storageStacks, storageUsed, transfer } from '../src/sim/items.ts';
import { creatures, spawnCreature } from '../src/sim/components/creature.ts';
import type { CreatureEntity } from '../src/sim/components/creature.ts';
import { remove } from '../src/sim/entities.ts';
import { createWorld } from '../src/sim/game.ts';
import { wrapAngle } from '../src/sim/math.ts';
import { CHUNK } from '../src/sim/chunks.ts';
import { looseBullet } from '../src/sim/components/bullet.ts';
import { lob } from '../src/sim/components/burst.ts';
import { carriedByObstacle, directionAwayFromNearestObstacle, distanceToNearestObstacle, firstObstacleBetween, onLand } from '../src/sim/components/footprint.ts';
import { berthPose, castOff, DOCK_RANGE, DOCK_TIME, dockCheck, freeBerths, moor } from '../src/sim/components/mooring.ts';
import { counterpart, nearContainer } from '../src/sim/components/storage.ts';
import { sources, SUPPLY_RANGE, supplier } from '../src/sim/components/supply.ts';
import { face } from '../src/sim/components/heading.ts';
import { act, inspect, pickAt } from '../src/sim/inspect.ts';
import { applyCommand, queueCommand } from '../src/sim/commands.ts';
import { BLAST_RADIUS, STARTING_GRENADES, THROW_RANGE, THROW_TIME, throwGrenade } from '../src/sim/components/thrower.ts';
import { flatBuilding, loneShip, seenBy, shipAt, soloGame, buildingsOf } from './solo.ts';
import { dropItems } from '../src/sim/components/stack.ts';
import { byId, each, remove as removeEntity } from '../src/sim/entities.ts';
import type { Component, Entity } from '../src/sim/entities.ts';
import { checkKinds, def, eachOf, kindDef, KINDS, MAX_HULL_CIRCLES } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import type { World } from '../src/sim/game.ts';
import type { Game, Player, PlayerInput } from '../src/sim/game.ts';
import { pierClosest } from '../src/sim/islands.ts';
import { Ledger, Picture, toldNothing } from '../src/net/changes.ts';
import { between, decode } from '../src/net/wire.ts';
import type { Snapshot } from '../src/net/wire.ts';
import { damageShip } from '../src/sim/components/hull.ts';
import { BUILD_REACH, WORK_TIME, cancelJob, checkPlacement, demolishBlock, jobProgress, markDemolish, markUpgrade, placeGhost as place, upgradeBlock } from '../src/sim/components/building.ts';
import { fireCannonball } from '../src/sim/components/cannonball.ts';
import { heightOf } from '../src/sim/components/flight.ts';
import { breakAt, isBroken, MENDS_IN, REST, rigMet, spotsOf } from '../src/sim/components/breakage.ts';
import { gunReady, takesOrder } from '../src/sim/components/guns.ts';
import { handling } from '../src/sim/components/sails.ts';
import { fireTorpedo } from '../src/sim/components/torpedo.ts';
import { GUNS } from '../src/sim/kinds/guns.ts';
import type { GunDef } from '../src/sim/kinds/guns.ts';
import { batteryLoaded, batteryOf, bears, canFire, fit, fitBlock, gunReach, gunsToward, hasBattery, makeReady, muzzle, muzzleOn, pivot as pivotOf, restoreGuns, orderFire, shotSpeed, sideOf } from '../src/sim/components/guns.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { becomeBlock, collideShip, hullMetBetween, hullShape, pointInHull, rebuild, separateShips, SINK_TIME } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { drive, speed } from '../src/sim/components/motion.ts';
import { ARRIVE } from '../src/sim/orders/move.ts';
import { ENEMY_KINDS, spawnEnemy } from '../src/sim/components/patrol.ts';
import { orderSail, partBlock, restoreParts, sail, stow, topSpeed } from '../src/sim/components/sails.ts';
import { blobRadius, directionAwayFromShape, distanceToShape } from '../src/sim/shapes.ts';
import type { Shape } from '../src/sim/shapes.ts';
import { measure, traceWithin } from '../src/render/contour.ts';
import { directionAwayFromNearestLand, distanceToNearestShoreline, firstPointWithin, getHarbor, HOME, islandInCell } from '../src/sim/islands.ts';

const STEP = 1 / 60;
/** The harbours of a world where nothing has been built, for checks that sail a ship with no world round it. */
/** A world with nothing in it but the home harbour. */
const HOME_ONLY = createWorld(1);

/** How far a storehouse reaches. */
const STOREHOUSE_RANGE = kindDef('storehouse').supply!.range;

/** Leave a ghost, and hand it back readable flat. */
const placeGhost = (...args: Parameters<typeof place>) => {
  const e = place(...args);
  return e && flatBuilding(e);
};

/** A kind of creature laid out flat, as the checks read one. */
function flatKind(id: 'crab' | 'boar' | 'gull') {
  const k = kindDef(id);
  return { id, name: k.name, maxHp: k.health!.max, radius: k.body!.radius, flies: k.body!.flies, ...k.creature! };
}
const CRAB = flatKind('crab');
const BOAR = flatKind('boar');
const GULL = flatKind('gull');
const FLAT_KINDS: Record<string, ReturnType<typeof flatKind>> = { crab: CRAB, boar: BOAR, gull: GULL };

/** A creature as the checks read and move one: laid out flat, over the entity itself. */
class CreatureView {
  e: CreatureEntity;
  constructor(e: CreatureEntity) { this.e = e; }
  get id() { return this.e.id; }
  get kind() { return FLAT_KINDS[this.e.kind]; }
  get x() { return this.e.pos.x; }
  set x(v: number) { this.e.pos.x = v; }
  get y() { return this.e.pos.y; }
  set y(v: number) { this.e.pos.y = v; }
  get hp() { return this.e.health.hp; }
  get state() { return this.e.creature.state; }
  get homeX() { return this.e.creature.homeX; }
  set homeX(v: number) { this.e.creature.homeX = v; }
  get homeY() { return this.e.creature.homeY; }
  set homeY(v: number) { this.e.creature.homeY = v; }
}
const viewOf = (e: CreatureEntity) => new CreatureView(e);
/** Every creature in a world. */
/** The world as this player's client would have it, had they just joined. */
function seenOf(g: Game, who: Player): Snapshot {
  const ledger = new Ledger();
  ledger.look(g);
  return new Picture().add(JSON.parse(ledger.tell(g, who, toldNothing(), 1, 0, [])));
}
const creaturesOf = (g: World) => [...creatures(g)].map(viewOf);
/** Is it still in the world? */
const alive = (m: CreatureView) => !m.e.removed;
/** Take every creature out of a world. */
const clearCreatures = (g: World) => { for (const e of creatures(g)) remove(e); };

/** The bullets in flight in a world or a snapshot, laid out flat for the checks to read. */
function shotsIn(world: { entities: Entity[] }) {
  return world.entities.filter((e) => e.bullet && !e.removed).map((e) => ({ id: e.id, ...e.pos!, ...e.motion!, ...e.flight!, item: e.bullet!.item }));
}

/** The grenades in the air in a world or a snapshot, laid out flat for the checks to read. */
function grenadesIn(world: { entities: Entity[] }) {
  return world.entities.filter((e) => e.kind === 'grenade' && !e.removed).map((e) => ({ id: e.id, ...e.pos!, ...e.motion!, ...e.flight! }));
}

/** The loose goods in a world, laid out flat for the checks to read. */
function drops(world: World) {
  return [...each(world, 'pos', 'motion', 'stack')].map((e) => ({ id: e.id, ...e.pos, ...e.motion, ...e.stack }));
}

/** One step of the world with the player's controls held as given. */
function tick(g: Game, input: PlayerInput, dt: number): void {
  g.local.input = input;
  stepGame(g, dt);
}

// Open water for the sailing and gunnery checks: the first cell centre with no island within 450 m.
let SPAWN = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (distanceToNearestShoreline(p.x, p.y) >= 450) { SPAWN = p; break search; }
    }
let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}

function run(seconds: number, setup: (s: Ship) => void, turn = 0) {
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  setup(s);
  let t = 0;
  for (let i = 0; i < seconds / STEP; i++) {
    sail(s, turn, STEP);
    collideShip(s, HOME_ONLY, STEP);
    t += STEP;
  }
  return s;
}

const full = run(40, (s) => { s.sails.notch = 3; });
check('full sail reaches top speed and holds it', Math.abs(speed(full.motion) - topSpeed(full)) < 0.01, `${speed(full.motion).toFixed(2)} m/s`);

// Speed depends only on sail set: the same on every heading, and in proportion to the sail raised.
{
  const speeds = [0, 1, 2, 3, 4, 5].map((i) => speed(run(40, (s) => { s.sails.notch = 3; s.heading = i; }).motion));
  const notches = [1, 2, 3].map((n) => speed(run(40, (s) => { s.sails.notch = n; }).motion));
  check('speed is the same on every heading', Math.max(...speeds) - Math.min(...speeds) < 0.01, speeds.map((v) => v.toFixed(2)).join(', '));
  check('speed is in proportion to sail raised', notches.every((v, i) => Math.abs(v - (topSpeed(full) * (i + 1)) / 3) < 0.01), notches.map((v) => v.toFixed(2)).join(', ') + ' m/s at 1/3, 2/3, full');
}

// Acceleration and deceleration are constant: equal speed gained or lost in equal times.
{
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.sails.notch = 3; s.sails.set = 1;
  const v: number[] = [];
  for (let i = 0; i < 3 / STEP; i++) { sail(s, 0, STEP); if ((i + 1) % 60 === 0) v.push(speed(s.motion)); }
  for (let i = 0; i < 10 / STEP; i++) sail(s, 0, STEP);
  s.sails.notch = 0; s.sails.set = 0;
  const d: number[] = [speed(s.motion)];
  for (let i = 0; i < 3 / STEP; i++) { sail(s, 0, STEP); if ((i + 1) % 60 === 0) d.push(speed(s.motion)); }
  const up = [v[0], v[1] - v[0], v[2] - v[1]];
  const down = [d[0] - d[1], d[1] - d[2], d[2] - d[3]];
  const flat = (a: number[]) => Math.max(...a) - Math.min(...a) < 0.01;
  check('acceleration and deceleration are constant', flat(up) && flat(down) && up[0] > 0.5 && down[0] > 0.5, `gains ${up[0].toFixed(2)} m/s each second, loses ${down[0].toFixed(2)}`);
}

// From a standstill with sails furled, hard-over rudder should still swing the bow.
const pivot = run(6, (s) => { s.sails.notch = 0; }, 1);
check('can turn while stopped', Math.abs(pivot.heading + Math.PI / 2) > 1, `turned ${(Math.abs(pivot.heading + Math.PI / 2) * 180 / Math.PI).toFixed(0)}° in 6 s`);

// Time to reach 80% of top speed from rest.
{
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.sails.notch = 3;
  let t = 0;
  while (speed(s.motion) < speed(full.motion) * 0.8 && t < 60) { sail(s, 0, STEP); t += STEP; }
  check('gets under way quickly', t < 7, `${t.toFixed(1)} s to 80% of top speed`);
}

const furled = run(40, (s) => { s.sails.notch = 0; });
check('furled sails stay put', speed(furled.motion) < 0.1, `${speed(furled.motion).toFixed(2)} m/s`);

const circle = run(120, (s) => { s.sails.notch = 3; }, 1);
check('hard-over rudder stays finite', Number.isFinite(circle.pos.x + circle.pos.y + circle.heading), `pos ${circle.pos.x.toFixed(0)},${circle.pos.y.toFixed(0)}`);

// Aim straight at the nearest island and make sure we stop at the shore.
let target = null;
for (let r = 1; r < 6 && !target; r++)
  for (let cy = -r; cy <= r && !target; cy++)
    for (let cx = -r; cx <= r && !target; cx++) target = islandInCell(cx, cy);
if (target) {
  const isl = target;
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.heading = Math.atan2(isl.y - s.pos.y, isl.x - s.pos.x);
  let hit = false;
  for (let i = 0; i < 600 / STEP && !hit; i++) {
    sail(s, 0, STEP);
    collideShip(s, HOME_ONLY, STEP);
    hit = s.hull.aground;
  }
  const d = Math.hypot(s.pos.x - isl.x, s.pos.y - isl.y);
  check('runs aground on an island', hit && d > isl.r * 0.5, `dist ${d.toFixed(0)} m, island r ${isl.r.toFixed(0)} m`);
} else {
  check('found an island near spawn', false, 'none within 5 cells');
}

// --- Gunnery -------------------------------------------------------------------
// A motionless hulk `dist` metres off the player's starboard beam.
function gunnery(dist: number, side: 0 | 1) {
  const g = soloGame(1, SPAWN);
  g.ships = [g.player];
 
  g.maxEnemies = 1;
  g.player.sails.notch = 0;
  const hulk = shipAt(g, g.player.pos.x + dist, g.player.pos.y, 'brig', 99); // player heads north, so east = starboard
  hulk.sails.notch = 0;
  // Aim at a point on the side asked for: the hulk is to starboard, so a shot to port is one that misses.
  const aimX = g.player.pos.x + (side === 1 ? dist : -dist);
  const fired = orderFire(g.player, aimX, g.player.pos.y);
  const again = orderFire(g.player, aimX, g.player.pos.y);
  for (let i = 0; i < 4 / STEP; i++) tick(g, { turn: 0 }, STEP);
  return { g, hulk, fired, again };
}

// A hull is circles in her own frame; with none given she is an oval of her length and beam.
{
  const brig = loneShip('brig', 0, 0); // heading north: her bow is toward -y
  const { length, beam } = KINDS.brig.hull;
  check('a hull with no circles given is an oval of seven', hullShape(KINDS.brig.hull).circles.length === 7 && hullShape(KINDS.brig.hull).circles.length <= MAX_HULL_CIRCLES, `${hullShape(KINDS.brig.hull).circles.length} circles`);
  check('her reach is about half her length', Math.abs(hullShape(KINDS.brig.hull).reach - length / 2) < 1.5, `${hullShape(KINDS.brig.hull).reach.toFixed(1)} m of ${length / 2} m`);
  check('a point at her middle is in her hull', pointInHull(brig, 0, 0), '');
  check('a point just inside her bow is in her hull', pointInHull(brig, 0, -(length / 2 - 2)), '');
  check('a point just inside her beam is in her hull', pointInHull(brig, beam / 2 - 0.5, 0), '');
  check('a point well off her beam is not', !pointInHull(brig, beam / 2 + 2, 0), '');
  check('a point well off her bow is not', !pointInHull(brig, 0, -(length / 2 + 2)), '');
  // A run across a hull is caught where it enters, even if no step of it ends inside her.
  const across = hullMetBetween(brig, -40, 0, 40, 0);
  check('a run right across a hull meets it where it comes in', !!across && across.x < 0 && Math.abs(across.x) < beam / 2 + 1 && !pointInHull(brig, -40, 0) && !pointInHull(brig, 40, 0), across ? `met at ${across.x.toFixed(1)}, ${across.y.toFixed(1)}` : 'missed');
  check('a run that passes beside her misses', hullMetBetween(brig, beam / 2 + 3, -40, beam / 2 + 3, 40) === null, '');
  check('a run that stops short of her misses', hullMetBetween(brig, -40, 0, -beam / 2 - 3, 0) === null, '');
  const inside = hullMetBetween(brig, 0, 0, 30, 0);
  check('a run that starts inside her meets her where it starts', !!inside && inside.x === 0 && inside.y === 0, '');
  check('a run along her length meets her at her bow', (() => { const m = hullMetBetween(brig, 0, -60, 0, 60); return !!m && Math.abs(m.y + length / 2) < 2.5; })(), '');
  const bastioned = { length: 30, beam: 7, circles: [[0, 0, 3.5], [4.5, 4.4, 1.3]] as [number, number, number][] };
  check('a circle that sticks out sets her reach', Math.abs(hullShape(bastioned).reach - (Math.hypot(4.5, 4.4) + 1.3)) < 1e-9, `${hullShape(bastioned).reach.toFixed(2)} m`);
}

// Ships are kept apart by their hulls, not by a ring round each.
{
  const pair = (dx: number, dy: number) => {
    const g = soloGame(1, SPAWN);
    const a = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0);
    const b = shipAt(g, SPAWN.x + dx, SPAWN.y + dy, 'brig', 98);
    g.ships = [a, b];
    for (const e of g.entities) if (e !== a && e !== b && e.hull) e.removed = true;
    for (let i = 0; i < 20; i++) separateShips(g);
    return Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y);
  };
  const { length, beam } = KINDS.brig.hull;
  const beside = pair(3, 0);
  const astern = pair(0, 25);
  check('two brigs side by side are parted to about a beam apart', Math.abs(beside - beam) < 1, `${beside.toFixed(1)} m apart, beam ${beam} m`);
  check('two brigs with bow run into stern are parted to about a length apart', Math.abs(astern - length) < 1.5, `${astern.toFixed(1)} m apart, length ${length} m`);
  check('two brigs lying a beam and a half apart are left where they are', Math.abs(pair(beam * 1.5, 0) - beam * 1.5) < 1e-9, '');
}

// The Reaver: her bastions and her ram are part of her hull, and her guns stand in the bastions.
{
  const reaver = loneShip('reaver', 0, 0); // heading north: her bow is toward -y, starboard toward +x
  const { beam, circles } = KINDS.reaver.hull;
  const mounts = KINDS.reaver.guns.mounts;
  check('the Reaver has five guns a side, one in each bastion', mounts.length === 10 && mounts.filter((m) => m.y > 0).length === 5 && circles.length <= MAX_HULL_CIRCLES, `${mounts.length} mounts, ${circles.length} circles`);
  check('a point in a bastion, outside her beam, is in her hull', pointInHull(reaver, beam / 2 + 0.8, 0, 0) && !pointInHull(reaver, beam / 2 + 0.8, 2.25, 0), `${beam / 2 + 0.8} m off her middle line: at a bastion, and between two`);
  check('a run across her ram, ahead of her bow, meets it', !!hullMetBetween(reaver, -20, -17, 20, -17, 0) && !hullMetBetween(reaver, -20, -21, 20, -21, 0), '');
  check('her guns swing wider than a broadside gun', mounts.every((m) => m.arc > KINDS.brig.guns.mounts[0].arc), `${mounts[0].arc} against ${KINDS.brig.guns.mounts[0].arc}`);
  // A mount is where its gun turns; the muzzle is out from it by the length of the gun.
  const muzzles = mounts.map((m, i) => muzzleOn(m, reaver.guns.mounts[i]));
  check('every muzzle is at the outside of its bastion', muzzles.every((at) => pointInHull(reaver, at.y, -at.x, 0.2) && !pointInHull(reaver, at.y * 1.15, -at.x, 0)), '');
  check('every mount is as far in from its muzzle as its gun is long, and inside her hull', mounts.every((m, i) => Math.abs(Math.hypot(muzzles[i].x - m.x, muzzles[i].y - m.y) - GUNS[m.standard].length) < 1e-9 && pointInHull(reaver, m.y, -m.x, 0)), mounts.map((m) => m.y.toFixed(2)).join(' '));
}

const stbd = gunnery(100, 1);
check('starboard broadside hits a ship abeam', stbd.fired && stbd.hulk.health.hp < def(stbd.hulk, 'health').max, `target hp ${stbd.hulk.health.hp}/${def(stbd.hulk, 'health').max}`);
check('cannot fire again while firing/reloading', !stbd.again && stbd.g.player.guns.mounts.some((gun) => gun.reload > 0), `reload ${Math.max(...stbd.g.player.guns.mounts.map((gun) => gun.reload)).toFixed(1)} s`);
const impacts = (g: Game, surface: string) => g.events.filter((e) => e.type === 'impact' && e.surface === surface) as Extract<Game['events'][number], { type: 'impact' }>[];
check('a ball that strikes a hull says so, with her id and the way it was going', impacts(stbd.g, 'hull').some((e) => e.ship === stbd.hulk.id && e.shot === 'cannonball' && Math.abs(Math.cos(e.dir)) > 0.9), `${impacts(stbd.g, 'hull').length} hull impacts, on ship ${impacts(stbd.g, 'hull')[0]?.ship}`);
const port = gunnery(100, 0);
check('port broadside misses a ship to starboard', port.hulk.health.hp === def(port.hulk, 'health').max && [...each(port.g, 'cannonball')].length === 0, `target hp ${port.hulk.health.hp}`);
check('balls that miss come down in the water as impacts, none on a hull', impacts(port.g, 'water').length > 0 && impacts(port.g, 'hull').length === 0, `${impacts(port.g, 'water').length} on the water`);
{
  // A ball does what its kind does, times the power of the gun it came from: here a cannonball's 8, from guns of power 1 and 1.25.
  const struck = (power: number) => {
    const { g, hulk } = gunnery(60, 0);
    fireCannonball(g, g.player, g.player.pos.x, g.player.pos.y, 120, 0, 1, 'cannonball', power);
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return def(hulk, 'health').max - hulk.health.hp;
  };
  check('a hit takes off what the shot does, times the power of the gun', struck(1) === 8 && struck(1.25) === 10, `a cannonball from a gun of power 1: ${struck(1)}; of power 1.25: ${struck(1.25)}`);
}
{
  // Shot rises and falls. Aimed 240 m off it is well up half-way there, and goes over a sloop but not into the sea before its time.
  const over = (at: number, aim: number, kind: KindId = 'sloop') => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player];
    const hulk = shipAt(g, g.player.pos.x + at, g.player.pos.y, kind, 1000);
    let top = 0;
    fireCannonball(g, g.player, g.player.pos.x, g.player.pos.y, 120, 0, aim / 120);
    for (let i = 0; i < 3 / STEP; i++) { tick(g, { turn: 0 }, STEP); for (const b of each(g, 'cannonball', 'flight')) top = Math.max(top, heightOf(b.flight)); }
    return { hit: hulk.health.hp < def(hulk, 'health').max, top, down: impacts(g, 'water').length };
  };
  const long = over(120, 240);
  const at = over(240, 240);
  const short = over(40, 80);
  check('a long shot goes over a sloop half-way to its aim, and into one lying at it', !long.hit && long.down === 1 && at.hit && at.down === 0 && long.top > 4 && long.top < 9, `at its highest ${long.top.toFixed(1)} m; half-way ${long.hit ? 'hit' : 'missed'}, at the aim ${at.hit ? 'hit' : 'missed'}`);
  check('a short shot is too low to go over anything', short.hit, `aimed 80 m off past a sloop at 40 m, ${short.top.toFixed(1)} m at its highest: ${short.hit ? 'hit' : 'went over'}`);
}
const far = gunnery(gunReach(port.g.player) + 60, 1);
check('out of range falls short', far.hulk.health.hp === def(far.hulk, 'health').max, `target hp ${far.hulk.health.hp}`);

// Keep firing until it goes down, then check a replacement arrives.
{
  const { g, hulk } = gunnery(60, 1);
  const goldAtFirst = g.local.gold;
  let t = 0;
  while (hulk.health.hp > 0 && t < 120) { orderFire(g.player, hulk.pos.x, hulk.pos.y); tick(g, { turn: 0 }, STEP); t += STEP; }
  const sunkAt = t;
  for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const fresh = g.ships.find((s) => s !== g.player);
  check('sustained fire sinks the target', hulk.health.hp === 0 && g.local.kills === 1, `after ${sunkAt.toFixed(0)} s`);
  check('a new player has no gold, and sinking a ship pays the bounty', goldAtFirst === 0 && g.local.gold === BOUNTY, `${goldAtFirst} gold at first, ${g.local.gold} after sinking one ship`);
  check('a new enemy spawns afterwards', !!fresh && fresh.id !== 99 && fresh.health.hp === def(fresh, 'health').max, `ships ${g.ships.length}`);
}

// --- Ship classes ----------------------------------------------------------------
// Top speed and turning circle per class at full sail.
{
  const stats = (['sloop', 'brig', 'galleon'] as const).map((kind) => {
    const s = loneShip(kind, SPAWN.x, SPAWN.y);
    s.sails.notch = 3;
    for (let i = 0; i < 30 / STEP; i++) sail(s, 0, STEP);
    const top = speed(s.motion);
    for (let i = 0; i < 10 / STEP; i++) sail(s, 1, STEP);
    return { kind, top, turnRate: Math.abs(s.sails.turning) };
  });
  const line = stats.map((r) => `${kindDef(r.kind).name} ${r.top.toFixed(1)} m/s, ${((r.turnRate * 180) / Math.PI).toFixed(0)}°/s`).join(' | ');
  check('sloop > brig > galleon for speed and agility', stats[0].top > stats[1].top && stats[1].top > stats[2].top && stats[0].turnRate > stats[1].turnRate && stats[1].turnRate > stats[2].turnRate, line);
}

// A sloop turns away when the player closes in; a brig does not care.
{
  const closing = (kind: KindId) => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    const e = shipAt(g, g.player.pos.x + 100, g.player.pos.y, kind, 50);
    e.heading = Math.PI; // pointing straight at the player
    e.patrol = { course: e.heading, timer: 30 };
    for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return Math.hypot(e.pos.x - g.player.pos.x, e.pos.y - g.player.pos.y);
  };
  const sloop = closing('sloop');
  const brig = closing('brig');
  check('sloop flees a nearby player', sloop > 150 && sloop > brig, `sloop ends ${sloop.toFixed(0)} m away, brig ${brig.toFixed(0)} m`);
}

// The lists kept of the entities say what looking through them all would, whatever has come and gone.
{
  const g = soloGame(1, SPAWN);
  const scan = (...has: Component[]) => g.entities.filter((e) => !e.removed && has.every((k) => e[k] !== undefined)).map((e) => e.id).join();
  const asks: Component[][] = [['hull'], ['pos', 'hull', 'guns'], ['cannonball', 'pos'], ['place'], ['creature', 'health'], ['building'], ['pos', 'patrol'], ['stack']];
  const wrong: string[] = [];
  const compare = (when: string) => {
    for (const ask of asks) if ([...each(g, ...ask)].map((e) => e.id).join() !== scan(...ask)) wrong.push(`${ask.join('+')} ${when}`);
    for (const e of g.entities) if (byId(g, e.id) !== (e.removed ? undefined : e)) wrong.push(`id ${e.id} ${when}`);
  };
  compare('at the start');
  const e = spawnEnemy(g, 'brig');
  compare('after one is made');
  fireCannonball(g, e, e.pos.x, e.pos.y, 50, 0, 0.5);
  compare('with a ball in the air');
  removeEntity(e);
  compare('after one is marked to leave');
  tick(g, { turn: 0 }, STEP);
  compare('after the sweep');
  for (let i = 0; i < 120; i++) { tick(g, { turn: 0 }, STEP); if (i % 20 === 0) compare(`at tick ${i}`); }
  check('the lists kept of the entities never fall out of step with them', wrong.length === 0, wrong.length ? wrong.slice(0, 5).join('; ') : `${asks.length} questions asked at 11 moments`);
}

// A crowded sea: what a step of the rules costs must not run away as ships are added. A step has
// 16.7 ms, and is to take less than half of that here, so that a slower computer has room.
{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  for (let i = 0; i < 300; i++) {
    const s = spawnEnemy(g, 'brig');
    s.pos.x = 3000 + (i % 20) * 90;
    s.pos.y = 3000 + Math.floor(i / 20) * 90;
  }
  for (let i = 0; i < 60; i++) tick(g, { turn: 0 }, STEP);
  const times: number[] = [];
  for (let i = 0; i < 120; i++) {
    const began = performance.now();
    tick(g, { turn: 0 }, STEP);
    times.push(performance.now() - began);
  }
  const middle = times.sort((a, b) => a - b)[60];
  check('a step with 300 more ships takes less than half the time it has', middle < 8.3, `${middle.toFixed(2)} ms of 16.7`);
}

// Starts with one of each class, and replaces losses to keep the count up.
{
  const g = soloGame(1, SPAWN);
  const names = g.ships.filter((s) => s.owner === undefined).map((s) => kindDef(s.kind).name).sort().join(', ');
  check('starts with one of each enemy class', g.ships.length === 1 + ENEMY_KINDS.length, names);
  g.ships.find((s) => s.owner === undefined)!.health.hp = 0;
  g.ships.find((s) => s.owner === undefined)!.hull.sinking = 1e-6;
  for (let i = 0; i < 60 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('replaces a sunk enemy, up to as many as the world keeps', g.ships.length === 1 + g.maxEnemies && g.ships.every((s) => s.hull.sinking === 0), `ships ${g.ships.length}`);
}

// More guns per side means more hits per broadside.
{
  const hits = (kind: KindId) => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 1;
    const shooter = shipAt(g, SPAWN.x, SPAWN.y, kind, 0);
    shooter.sails.notch = 0;
    g.player = shooter;
    g.ships = [shooter];
    const hulk = shipAt(g, shooter.pos.x + 60, shooter.pos.y, 'galleon', 99);
    hulk.sails.notch = 0;
    orderFire(shooter, hulk.pos.x, hulk.pos.y);
    for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return def(hulk, 'health').max - hulk.health.hp;
  };
  const h = (['sloop', 'brig', 'galleon'] as const).map(hits);
  // Two light cannon at 5 a hit, four cannon at 8, seven heavy cannon at 12.
  check('broadside weight scales with class, by how many guns bear and how hard each hits', h[0] === 10 && h[1] === 32 && h[2] === 84, `taken off a hull at 60 m: sloop ${h[0]}, brig ${h[1]}, galleon ${h[2]}`);
}

// Each gun loads on its own, at its own gun's rate.
{
  const fire = (kind: KindId, side: 0 | 1) => {
    const g = soloGame(1, SPAWN);
    const ship = shipAt(g, SPAWN.x, SPAWN.y, kind, 0);
    g.ships = [ship];
    g.player = ship;
    ship.sails.notch = 0;
    orderFire(ship, ship.pos.x + (side === 1 ? 60 : -60), ship.pos.y);
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return ship;
  };
  const brig = fire('brig', 1);
  const mounts = def(brig, 'guns').mounts;
  check('a brig has four guns a side', mounts.length === 8 && mounts.filter((m) => m.face > 0).length === 4, `${mounts.length} mounts`);
  check('firing one side loads that side only', mounts.every((m, i) => (m.face > 0 ? brig.guns.mounts[i].reload > 0 : brig.guns.mounts[i].reload === 0)), brig.guns.mounts.map((gun) => gun.reload.toFixed(1)).join(' '));
  {
    // Straight out from each side of her, near and then too far.
    const out = (side: 1 | -1, far: number) => gunsToward(brig, brig.pos.x - Math.sin(brig.heading) * side * far, brig.pos.y + Math.cos(brig.heading) * side * far);
    const [fired, fresh, beyond] = [out(1, 100), out(-1, 100), out(-1, 400)];
    const ahead = gunsToward(brig, brig.pos.x + Math.cos(brig.heading) * 100, brig.pos.y + Math.sin(brig.heading) * 100);
    const none = (guns: typeof fired) => guns.length === 4 && guns.every((o) => !o.reaches);
    check('she can tell which guns on a side reach a point, and how far each is loaded', fired.length === 4 && fired.every((o) => o.reaches && o.loaded < 0.9) && fresh.length === 4 && fresh.every((o) => o.reaches && o.loaded === 1) && none(beyond) && none(ahead), `fired side ${fired.map((o) => o.loaded.toFixed(2)).join(' ')}; other side ${fresh.map((o) => o.loaded).join(' ')}; at 400 m ${beyond.filter((o) => o.reaches).length} of ${beyond.length}, dead ahead ${ahead.filter((o) => o.reaches).length} of ${ahead.length}`);
  }
  check('a side that has fired is less loaded than one that has not', batteryLoaded(brig, 'starboard') < 0.9 && batteryLoaded(brig, 'port') === 1, `starboard ${batteryLoaded(brig, 'starboard').toFixed(2)}, port ${batteryLoaded(brig, 'port').toFixed(2)}`);
  const sloop = fire('sloop', 1);
  const galleon = fire('galleon', 1);
  const longest = (ship: Ship) => Math.max(...ship.guns.mounts.map((gun) => gun.reload));
  check('a gun loads at the rate of its own kind', Math.abs(longest(sloop) - 3.6) < 0.5 && Math.abs(longest(brig) - 5.5) < 0.5 && Math.abs(longest(galleon) - 8.4) < 0.7, `longest left after a second: sloop ${longest(sloop).toFixed(1)}, brig ${longest(brig).toFixed(1)}, galleon ${longest(galleon).toFixed(1)}`);

  // Which gun stands on a mount is the ship's own: it starts as her kind's, and one can be changed without the rest.
  const fresh = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  check('a new ship has on each mount the gun her kind names for it', fresh.guns.mounts.length === mounts.length && fresh.guns.mounts.every((gun, i) => gun.gun === mounts[i].standard), fresh.guns.mounts.map((gun) => gun.gun).join(' '));
  const g = soloGame(1, SPAWN);
  const refit = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0);
  g.ships = [refit];
  g.player = refit;
  refit.sails.notch = 0;
  fit(refit, 0, 'light-cannon');
  const unloaded = refit.guns.mounts[0].reload;
  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  // Mount 0 faces to port, so it is the port side that is fired; mount 2 is the next gun on that side.
  orderFire(refit, refit.pos.x - 60, refit.pos.y);
  for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const [light, , plain] = refit.guns.mounts;
  check('a gun fitted in place of another starts unloaded', unloaded === 4, `${unloaded.toFixed(1)} s to load when fitted`);
  // A gun goes only where there is room for it: a brig's mounts take a cannon or smaller. Each of these ships is her player's, and each player has gold enough for any gun, so that it is the mount that decides.
  const home = soloGame(1, 'home', 'brig');
  const me = home.local;
  const moored = home.player;
  const dock = soloGame(1, 'home', 'sloop');
  const small = dock.player;
  const yard = soloGame(1, 'home', 'galleon');
  const big = yard.player;
  for (const rich of [me, dock.local, yard.local]) earn(rich, 1000);
  const blocks = [fitBlock(moored, 0, 'light-cannon', me), fitBlock(moored, 0, 'heavy-cannon', me), fitBlock(moored, 0, 'cannon', me), fitBlock(moored, 8, 'light-cannon', me), fitBlock(small, 0, 'cannon', dock.local), fitBlock(big, 0, 'light-cannon', yard.local), fitBlock(big, 0, 'cannon', yard.local)];
  check('a gun fits a mount with room for it, and not a smaller mount, a mount she has not got, or one it stands on already', blocks[0] === '' && blocks[1] === 'Too big for this mount' && blocks[2] === 'That gun is there already' && blocks[3] === 'She has no such mount' && blocks[4] === 'Too big for this mount' && blocks[5] === '' && blocks[6] === '', blocks.map((why) => why || 'fits').join(' · '));
  // The fit command: only for a ship of yours, and only what fitBlock allows. Anything else is ignored, and nothing is paid for it.
  const gunsOf = (ship: Ship) => ship.guns.mounts.map((gun) => gun.gun).join(' ');
  const asBuilt = gunsOf(moored);
  const stranger = shipAt(home, SPAWN.x, SPAWN.y, 'brig');
  for (const bad of [
    { c: 'fit', ship: moored.id, mount: 0, gun: 'heavy-cannon' },
    { c: 'fit', ship: moored.id, mount: 8, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: -1, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: 0.5, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: 0, gun: 'toString' },
    { c: 'fit', ship: moored.id, mount: 0, gun: 7 },
    { c: 'fit', ship: 'her', mount: 0, gun: 'light-cannon' },
    { c: 'fit', ship: stranger.id, mount: 0, gun: 'light-cannon' },
    { c: 'fit', ship: home.local.person.id, mount: 0, gun: 'light-cannon' },
  ]) applyCommand(home, me, bad);
  const notHers = fitBlock(stranger, 0, 'light-cannon', me);
  const refused = gunsOf(moored) === asBuilt && gunsOf(stranger) === asBuilt && me.gold === 1000 && notHers === 'Not your ship';
  const hold = JSON.stringify(moored.storage.items);
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 3, gun: 'light-cannon' });
  const fitted = gunsOf(moored);
  check('the fit command changes one gun of a ship of yours, and nothing else it is asked', refused && fitted === 'cannon cannon cannon light-cannon cannon cannon cannon cannon' && moored.guns.mounts[3].reload === 4, `${fitted}; another's: ${notHers}; ${me.gold} gold left of 1000`);
  // A light cannon is 50 gold, and nothing comes out of her hold for it. With 49 gold there is no having another.
  const goldLeft = me.gold;
  spend(me, me.gold - 49);
  const broke = fitBlock(moored, 4, 'light-cannon', me);
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 4, gun: 'light-cannon' });
  check('a gun is paid for in the gold of the player, not out of her hold, and is not fitted if they have not enough', goldLeft === 950 && JSON.stringify(moored.storage.items) === hold && broke === 'Not enough gold' && gunsOf(moored) === fitted && me.gold === 49, `gold 1000 → ${goldLeft} for a light cannon, the hold as it was; with 49 gold: ${broke}`);
  // A ship of the player's that is under way, not in a berth: her guns are changed there as well as anywhere. The light cannon takes the place of
  // a cannon, which cost twice as much, and nothing is paid back for the gun taken off.
  const sea = soloGame(1, SPAWN);
  earn(sea.local, 50);
  const atSea = fitBlock(sea.player, 1, 'light-cannon', sea.local);
  applyCommand(sea, sea.local, { c: 'fit', ship: sea.player.id, mount: 1, gun: 'light-cannon' });
  check('a gun is fitted at sea as it is in a berth, and nothing is paid back for the gun it takes the place of', sea.player.mooring === undefined && atSea === '' && sea.player.guns.mounts[1].gun === 'light-cannon' && sea.local.gold === 0, `unmoored: ${atSea || 'fits'}; ${sea.local.gold} gold left of 50`);
  // A ship that is going down is past refitting, whatever her player has.
  const lost = soloGame(1, SPAWN);
  earn(lost.local, 1000);
  lost.player.hull.sinking = 1e-6;
  const sinking = fitBlock(lost.player, 1, 'light-cannon', lost.local);
  applyCommand(lost, lost.local, { c: 'fit', ship: lost.player.id, mount: 1, gun: 'light-cannon' });
  check('no gun is fitted to a ship that is sinking', sinking === 'She is sinking' && lost.player.guns.mounts[1].gun === 'cannon' && lost.local.gold === 1000, `${sinking}; ${lost.local.gold} gold left of 1000`);
  // A bronze gun is the better gun of its size. It costs twice the gold of the iron one, and makes more of the same shot.
  const noGold = fitBlock(moored, 5, 'bronze-cannon', me);
  earn(me, 151);
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 5, gun: 'bronze-cannon' });
  const bronzed = moored.guns.mounts[5].gun === 'bronze-cannon' && me.gold === 0;
  earn(me, 1000);
  const tooBig = fitBlock(moored, 6, 'bronze-heavy-cannon', me);
  const paths = (['light-cannon', 'cannon', 'heavy-cannon'] as const).map((id) => `${GUNS[id].name} ${GUNS[id].price} → ${GUNS[GUNS[id].upgradeTo].name} ${GUNS[GUNS[id].upgradeTo].price}`);
  const dearer = (['light-cannon', 'cannon', 'heavy-cannon'] as const).every((id) => GUNS[GUNS[id].upgradeTo].price === 2 * GUNS[id].price);
  check('a bronze gun costs twice the gold, goes where an iron one of its size goes, and each iron gun names the bronze one it is changed for', noGold === 'Not enough gold' && bronzed && tooBig === 'Too big for this mount' && dearer, `with 49 gold: ${noGold}; ${paths.join(', ')}`);
  const shown = inspect(home, { kind: 'ship', id: moored.id }, home.local)!.info.lines.flatMap((l) => (l.t === 'text' && l.right?.startsWith('×') ? [`${l.left} ${l.right}`] : []));
  check('the detail view of a ship says how many she has of each sort of gun', shown.join(', ') === 'Iron cannon × 6, Iron light cannon × 1, Bronze cannon × 1', shown.join(', '));
  {
    // Four bronze cannon to starboard against a hulk 60 m off: four cannonballs at 8, each made 10 by the gun.
    const { g, hulk } = gunnery(60, 0);
    def(g.player, 'guns').mounts.forEach((m, i) => fit(g.player, i, 'bronze-cannon'));
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0 }, STEP);
    orderFire(g.player, hulk.pos.x, hulk.pos.y);
    for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
    const off = def(hulk, 'health').max - hulk.health.hp;
    check('a broadside of bronze cannon hits a quarter harder than one of iron', off === 40 && gunReach(g.player) === 250, `${off} off a hull, where iron takes 32; reach ${gunReach(g.player)} m`);
  }
  {
    // Changing a ship for one of another kind. A brig under way, hurt, with her guns just fired and more in her hold than a Reaver holds, becomes a Reaver for 1000 gold.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    orderSail(ship.sails, 3);
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0.5 }, STEP);
    orderFire(ship, ship.pos.x + 80 * Math.cos(ship.heading + Math.PI / 2), ship.pos.y + 80 * Math.sin(ship.heading + Math.PI / 2));
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    ship.health.hp = 40;
    addItem(ship.storage, 'timber', 48);
    ship.orders = [{ do: 'move', x: SPAWN.x + 200, y: SPAWN.y }];
    earn(me, 1200);
    const before = { id: ship.id, owner: ship.owner, x: ship.pos.x, y: ship.pos.y, heading: ship.heading, vx: ship.motion.vx, vy: ship.motion.vy, notch: ship.sails.notch, set: ship.sails.set, items: JSON.stringify(ship.storage.items), reloading: ship.guns.mounts.filter((gun) => gun.reload > 0).length };
    const allowed = becomeBlock(ship, 'reaver', me);
    applyCommand(g, me, { c: 'upgrade-ship', ship: ship.id, to: 'reaver' });
    const same = g.player === ship && ship.id === before.id && ship.owner === before.owner && ship.owner === me.id && ship.pos.x === before.x && ship.pos.y === before.y && ship.heading === before.heading && ship.motion.vx === before.vx && ship.motion.vy === before.vy && ship.sails.notch === before.notch && ship.sails.set === before.set;
    check('a ship changed for another kind is the same ship: her id, owner, place, heading, way and sail are kept', allowed === '' && ship.kind === 'reaver' && same && speed(ship.motion) > 5, `a ${kindDef(ship.kind).name}, id ${ship.id}, still making ${speed(ship.motion).toFixed(1)} m/s with ${ship.sails.notch} of sail ordered`);
    const standard = def(ship, 'guns').mounts;
    const armed = ship.guns.mounts.length === standard.length && ship.guns.mounts.every((gun, i) => gun.gun === (standard[i].standard ?? null) && gun.reload === 0 && gun.fireIn === -1);
    check('she is unhurt, carries the new kind\'s standard guns, loaded, and her orders are forgotten', ship.health.hp === KINDS.reaver.health.max && before.reloading > 0 && armed && standard.length === 10 && ship.orders?.length === 0, `hull 40 → ${ship.health.hp}; ${ship.guns.mounts.length} guns, ${ship.guns.mounts.filter((gun) => gun.reload > 0).length} loading where ${before.reloading} were; ${ship.orders?.length} orders`);
    // 48 crates of timber are 2400, and a Reaver holds 2000: she keeps them all, takes no more, and takes more again once she is under.
    const over = storageUsed(ship.storage);
    const refusedMore = addItem(ship.storage, 'timber', 1);
    transfer(ship.storage, createStorage(10000), 'timber', 9);
    const tookAgain = addItem(ship.storage, 'timber', 5);
    check('her cargo is kept, her hold is the new kind\'s, and one that is over full takes no more until it is under', JSON.stringify({ timber: 48 }) === before.items && over === 2400 && ship.storage.capacity === KINDS.reaver.storage.capacity && refusedMore === 0 && tookAgain === 1 && storageUsed(ship.storage) === 2000, `${over} in a hold of ${ship.storage.capacity}: took ${refusedMore} more; with 9 crates out, took ${tookAgain} of 5`);
    check('the price of the new kind is paid in gold', me.gold === 200 && KINDS.reaver.hull.price === 1000, `1200 gold → ${me.gold}`);
    // She still sails and fights as any ship of her new kind: under full sail, and firing to starboard.
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0.3 }, STEP);
    const fired = orderFire(ship, ship.pos.x + 80 * Math.cos(ship.heading + Math.PI / 2), ship.pos.y + 80 * Math.sin(ship.heading + Math.PI / 2));
    for (let i = 0; i < 2 / STEP; i++) tick(g, { turn: 0 }, STEP);
    const loading = ship.guns.mounts.filter((gun) => gun.reload > 0).length;
    check('a ship that has been changed still sails and fires', fired && loading === 5 && speed(ship.motion) > topSpeed(ship) * 0.9 && isAtHelm(g.person), `${speed(ship.motion).toFixed(1)} m/s of ${topSpeed(ship).toFixed(1)}; ${loading} guns of a side fired`);
  }
  {
    // What is refused costs nothing and changes nothing: too little gold, a kind hers is not changed for, what is not a kind of ship or not a kind at all, a ship going down, and somebody else's.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    earn(me, 1000);
    const stranger = shipAt(g, SPAWN.x + 200, SPAWN.y, 'brig');
    const whys = [becomeBlock(ship, 'reaver', me), becomeBlock(ship, 'galleon', me), becomeBlock(ship, 'sloop', me), becomeBlock(ship, 'brig', me), becomeBlock(stranger, 'reaver', me)];
    for (const bad of [
      { c: 'upgrade-ship', ship: ship.id, to: 'galleon' },
      { c: 'upgrade-ship', ship: ship.id, to: 'sloop' },
      { c: 'upgrade-ship', ship: ship.id, to: 'brig' },
      { c: 'upgrade-ship', ship: ship.id, to: 'cutter' },
      { c: 'upgrade-ship', ship: ship.id, to: 'person' },
      { c: 'upgrade-ship', ship: ship.id, to: 'toString' },
      { c: 'upgrade-ship', ship: ship.id, to: 7 },
      { c: 'upgrade-ship', ship: 'her', to: 'reaver' },
      { c: 'upgrade-ship', ship: stranger.id, to: 'reaver' },
      { c: 'upgrade-ship', ship: g.person.id, to: 'reaver' },
    ]) applyCommand(g, me, bad);
    spend(me, 1);
    applyCommand(g, me, { c: 'upgrade-ship', ship: ship.id, to: 'reaver' });
    const short = becomeBlock(ship, 'reaver', me);
    earn(me, 1);
    ship.hull.sinking = 1e-6;
    const sinking = becomeBlock(ship, 'reaver', me);
    applyCommand(g, me, { c: 'upgrade-ship', ship: ship.id, to: 'reaver' });
    check('a ship is not changed for a kind hers is not changed for, with too little gold, while she is sinking, or if she is another\'s, and none of it costs anything', whys.join('|') === '|Not enough gold|She cannot be changed for that|She cannot be changed for that|Not your ship' && short === 'Not enough gold' && sinking === 'She is sinking' && ship.kind === 'brig' && stranger.kind === 'brig' && me.gold === 1000, `with 1000 gold: reaver ${whys[0] || 'allowed'}, galleon ${whys[1]}, sloop ${whys[2]}, another's ${whys[4]}; with 999: ${short}; going down: ${sinking}; ${me.gold} gold, still a ${ship.kind}`);
    // What each kind may be changed for, and that each of those has a price.
    const lines = (Object.keys(KINDS) as KindId[]).filter((id) => kindDef(id).hull).map((id) => `${id} → ${(kindDef(id).hull!.upgradeTo ?? []).map((to) => `${to} ${kindDef(to as KindId).hull!.price}`).join(', ') || 'nothing'}`);
    check('every kind of ship names the kinds it may be changed for, each with a price', lines.join('; ') === 'sloop → brig 600; cutter → sloop 300, brig 600; brig → reaver 1000, galleon 1500; galleon → destroyer 3000; reaver → destroyer 3000; destroyer → nothing' && checkKinds().length === 0, lines.join('; '));
  }
  {
    // Sails and rudder are parts. A new ship has her kind's standard ones, which change nothing.
    const plain = soloGame(1, SPAWN);
    const better = soloGame(1, SPAWN);
    check('a new ship carries canvas sails and a plain rudder', JSON.stringify(plain.player.sails.fitted) === '{"cloth":"canvas","rudder":"plain"}' && JSON.stringify(shipAt(plain, SPAWN.x + 200, SPAWN.y, 'galleon').sails.fitted) === '{"cloth":"canvas","rudder":"plain"}', JSON.stringify(plain.player.sails.fitted));
    // One brig is left as she is, and the other has both parts bought for her. Each then sails the same course: three seconds from rest, on to her top speed, and round with the wheel hard over.
    earn(better.local, 300);
    applyCommand(better, better.local, { c: 'fit-part', ship: better.player.id, slot: 'cloth', part: 'fine' });
    applyCommand(better, better.local, { c: 'fit-part', ship: better.player.id, slot: 'rudder', part: 'balanced' });
    check('a part is fitted by a command and paid for in gold', JSON.stringify(better.player.sails.fitted) === '{"cloth":"fine","rudder":"balanced"}' && better.local.gold === 0, `${JSON.stringify(better.player.sails.fitted)}, ${better.local.gold} gold left of 300`);
    const course = (g: typeof plain) => {
      orderSail(g.player.sails, 3);
      for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
      const early = speed(g.player.motion);
      for (let i = 0; i < 17 / STEP; i++) tick(g, { turn: 0 }, STEP);
      const top = speed(g.player.motion);
      for (let i = 0; i < 8 / STEP; i++) tick(g, { turn: 1 }, STEP);
      return { early, top, turning: g.player.sails.turning };
    };
    const was = course(plain);
    const is = course(better);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
    check('fine sails raise her top speed by a tenth, and she gains speed 15% quicker', near(is.top / was.top, 1.1) && near(is.early / was.early, 1.15) && near(is.top, topSpeed(better.player)) && near(was.top, topSpeed(plain.player)), `top speed ${was.top.toFixed(2)} → ${is.top.toFixed(2)} m/s; after 3 s from rest ${was.early.toFixed(2)} → ${is.early.toFixed(2)} m/s`);
    check('a balanced rudder turns her 15% faster', was.turning > 0.3 && near(is.turning / was.turning, 1.15), `${was.turning.toFixed(3)} → ${is.turning.toFixed(3)} rad/s with the wheel hard over`);

    // Changing her for another kind gives her that kind's standard parts: nothing fitted is carried over.
    earn(better.local, 1000);
    applyCommand(better, better.local, { c: 'upgrade-ship', ship: better.player.id, to: 'reaver' });
    check('a ship changed for another kind has that kind\'s standard sails and rudder', better.player.kind === 'reaver' && JSON.stringify(better.player.sails.fitted) === '{"cloth":"canvas","rudder":"plain"}', `a ${kindDef(better.player.kind).name} with ${JSON.stringify(better.player.sails.fitted)}`);
  }
  {
    // What is refused costs nothing and changes nothing: too little gold, a part or a slot there is not, the part she has, a ship going down, and somebody else's.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    earn(me, 149);
    const stranger = shipAt(g, SPAWN.x + 200, SPAWN.y, 'brig');
    const whys = [partBlock(ship, 'cloth', 'fine', me), partBlock(ship, 'cloth', 'balanced', me), partBlock(ship, 'rudder', 'plain', me), partBlock(ship, 'cloth', 'toString', me), partBlock(stranger, 'cloth', 'canvas', me)];
    for (const bad of [
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'rudder', part: 'balanced' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'balanced' },
      { c: 'fit-part', ship: ship.id, slot: 'rudder', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'canvas' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'toString' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 7 },
      { c: 'fit-part', ship: ship.id, slot: 'mast', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'constructor', part: 'fine' },
      { c: 'fit-part', ship: ship.id, part: 'fine' },
      { c: 'fit-part', ship: 'her', slot: 'cloth', part: 'fine' },
      { c: 'fit-part', ship: stranger.id, slot: 'cloth', part: 'fine' },
      { c: 'fit-part', ship: g.person.id, slot: 'cloth', part: 'fine' },
    ]) applyCommand(g, me, bad);
    const untouched = JSON.stringify([ship.sails.fitted, stranger.sails.fitted]) === '[{"cloth":"canvas","rudder":"plain"},{"cloth":"canvas","rudder":"plain"}]' && me.gold === 149;
    earn(me, 1);
    ship.hull.sinking = 1e-6;
    const sinking = partBlock(ship, 'cloth', 'fine', me);
    applyCommand(g, me, { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'fine' });
    check('a part is not fitted with too little gold, if there is no such part or slot, if she has it already, while she is sinking, or to another\'s ship, and none of it costs anything', whys.join('|') === 'Not enough gold|There is no such part|That is fitted already|There is no such part|Not your ship' && sinking === 'She is sinking' && untouched && ship.sails.fitted.cloth === 'canvas' && me.gold === 150, `${whys.join(' | ')} | ${sinking}; ${JSON.stringify(ship.sails.fitted)}, ${me.gold} gold of 150`);

    // A save puts her parts back, and anything in it that is not a part is passed over.
    const saved = shipAt(g, SPAWN.x + 400, SPAWN.y, 'sloop');
    restoreParts(saved.sails, { cloth: 'fine', rudder: 'balanced' });
    const back = JSON.stringify(saved.sails.fitted);
    for (const rubbish of [undefined, null, 'fine', 7, [], { cloth: 'balanced', rudder: 'fine' }, { cloth: 'toString', rudder: 3 }, { cloth: null }]) restoreParts(saved.sails, rubbish);
    const half = shipAt(g, SPAWN.x + 600, SPAWN.y, 'sloop');
    restoreParts(half.sails, { cloth: 'silk', rudder: 'balanced' });
    check('a save puts her parts back, and what is not a part in it is ignored', back === '{"cloth":"fine","rudder":"balanced"}' && JSON.stringify(saved.sails.fitted) === back && JSON.stringify(half.sails.fitted) === '{"cloth":"canvas","rudder":"balanced"}' && checkKinds().length === 0, `restored: ${back}; after rubbish: ${JSON.stringify(saved.sails.fitted)}; a cloth there is not, and a rudder there is: ${JSON.stringify(half.sails.fitted)}`);
  }
  {
    // A cutter with a gun bought for an empty mount becomes a sloop: four light cannon, as any sloop, and the gun bought is gone with the mount it stood on.
    const g = soloGame(1, SPAWN, 'cutter');
    const ship = g.player;
    earn(g.local, 400);
    applyCommand(g, g.local, { c: 'fit', ship: ship.id, mount: 5, gun: 'bronze-light-cannon' });
    const asCutter = ship.guns.mounts.map((gun) => gun.gun ?? 'none').join(' ');
    applyCommand(g, g.local, { c: 'upgrade-ship', ship: ship.id, to: 'sloop' });
    const asSloop = ship.guns.mounts.map((gun) => gun.gun ?? 'none').join(' ');
    check('nothing fitted is carried over: a cutter with a gun bought for her becomes a sloop with a sloop\'s guns', asCutter === 'light-cannon light-cannon none none none bronze-light-cannon' && ship.kind === 'sloop' && asSloop === 'light-cannon light-cannon light-cannon light-cannon' && g.local.gold === 0, `${asCutter} → ${asSloop}; ${g.local.gold} gold left of 400`);
  }
  {
    // Whoever is aboard stays aboard. At the helm they are still at the helm, which is where the new hull has it. On deck, at a brig's rail, which is
    // wider than a Reaver's, they are inside the Reaver's rail by the end of the tick in which she was changed.
    const g = soloGame(1, SPAWN, 'sloop');
    earn(g.local, 600);
    queueCommand(g, g.local, { c: 'upgrade-ship', ship: g.player.id, to: 'brig' });
    tick(g, { turn: 0 }, STEP);
    const helm = helmPosition(g.player);
    const atWheel = isAtHelm(g.person) && Math.hypot(g.person.pos.x - (g.player.pos.x + Math.cos(g.player.heading) * helm.x), g.person.pos.y - (g.player.pos.y + Math.sin(g.player.heading) * helm.x)) < 1e-6 && helm.x === -KINDS.brig.hull.length * 0.3;
    const d = soloGame(1, SPAWN);
    earn(d.local, 1000);
    const rail = (KINDS.brig.hull.beam / 2) * 0.74 - PERSON_RADIUS;
    standOnDeck(d.person, d.player, 0, rail);
    queueCommand(d, d.local, { c: 'upgrade-ship', ship: d.player.id, to: 'reaver' });
    tick(d, { turn: 0 }, STEP);
    const at = d.person.place;
    const newRail = (KINDS.reaver.hull.beam / 2) * 0.74 - PERSON_RADIUS;
    const onDeck = at.at === 'deck' && at.ship === d.player.id && Math.abs(at.y) <= newRail + 1e-9 && newRail < rail && pointInHull(d.player, d.person.pos.x, d.person.pos.y, 0);
    check('someone at the helm of a ship that is changed is still at her helm, and someone on her deck is still aboard and inside her rail', g.player.kind === 'brig' && atWheel && d.player.kind === 'reaver' && onDeck, `helm ${helm.x.toFixed(1)} m from midships of the brig; on deck ${rail.toFixed(2)} m out on a brig → ${at.at === 'deck' ? at.y.toFixed(2) : at.at} m on a Reaver, whose rail is at ${newRail.toFixed(2)}`);
  }
  {
    // A brig in her berth becomes a galleon, half as long again and half as wide again. She is cast off, and her hull now lies over the pier: the grounding
    // system pushes her clear of it. A hulk lying close alongside a brig at sea is parted from the galleon she becomes.
    const home = soloGame(1, 'home');
    const ship = home.player;
    earn(home.local, 1500);
    const wasMoored = ship.mooring !== undefined;
    const lay = { x: ship.pos.x, y: ship.pos.y };
    applyCommand(home, home.local, { c: 'upgrade-ship', ship: ship.id, to: 'galleon' });
    const castOffNow = ship.mooring === undefined;
    for (let i = 0; i < 10 / STEP; i++) tick(home, { turn: 0 }, STEP);
    const moved = Math.hypot(ship.pos.x - lay.x, ship.pos.y - lay.y);
    const clearOfPier = hullShape(def(ship, 'hull')).circles.every(([cx, cy, r]) => {
      const x = ship.pos.x + Math.cos(ship.heading) * cx - Math.sin(ship.heading) * cy;
      const y = ship.pos.y + Math.sin(ship.heading) * cx + Math.cos(ship.heading) * cy;
      return distanceToNearestObstacle(home, x, y, 'water') >= r * 0.8 - 0.05 && distanceToNearestShoreline(x, y) >= r * 0.8 - 0.05;
    });
    const sea = soloGame(1, SPAWN);
    earn(sea.local, 1500);
    const hulk = shipAt(sea, SPAWN.x + 9, SPAWN.y, 'brig', 99);
    stow(sea.player.sails);
    applyCommand(sea, sea.local, { c: 'upgrade-ship', ship: sea.player.id, to: 'galleon' });
    for (let i = 0; i < 5 / STEP; i++) tick(sea, { turn: 0 }, STEP);
    const apart = Math.hypot(hulk.pos.x - sea.player.pos.x, hulk.pos.y - sea.player.pos.y);
    const finite = [ship, sea.player, hulk].every((o) => [o.pos.x, o.pos.y, o.heading, o.motion.vx, o.motion.vy].every(Number.isFinite));
    check('a ship changed in her berth is cast off and pushed clear of the pier, and one changed alongside another is parted from her', wasMoored && castOffNow && clearOfPier && finite && apart >= 10 - 0.1 && ship.hull.sinking === 0 && ship.health.hp === KINDS.galleon.health.max, `in her berth: cast off, moved ${moved.toFixed(1)} m in 10 s, ${ship.hull.aground ? 'still touching' : 'afloat'}; alongside a hulk 9 m off: ${apart.toFixed(1)} m apart after 5 s`);
  }
  // What a save says of her guns is put back a mount at a time, and what cannot be is left as she is built.
  const back = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  restoreGuns(back.guns, def(back, 'guns'), ['light-cannon', 'heavy-cannon', 'carronade', 7, 'toString', 'light-cannon']);
  const kept = gunsOf(back);
  restoreGuns(back.guns, def(back, 'guns'), undefined);
  check('saved guns are put back, but not one that is gone or too big, and a save with none changes nothing', kept === 'light-cannon cannon cannon cannon cannon light-cannon cannon cannon' && gunsOf(back) === kept && back.guns.mounts.every((gun) => gun.reload === 0), kept);
  // A ship with two sorts of gun reaches only as far as the one that throws least far: `fresh` is as built, `refit` has one light cannon.
  check('a ship reaches as far as the shortest of her guns', gunReach(fresh) === 228 && gunReach(refit) === 170 && gunReach(small) === 170 && gunReach(big) === 260, `brig ${gunReach(fresh)} m; with one light cannon ${gunReach(refit)} m; sloop ${gunReach(small)} m; galleon ${gunReach(big)} m`);
  check('a fitted gun loads at its own rate, and its neighbours at theirs', mounts[0].face < 0 && mounts[2].face < 0 && Math.abs(light.reload - 3.2) < 0.4 && Math.abs(plain.reload - 5.2) < 0.4, `a second after firing: the light cannon ${light.reload.toFixed(1)} s, the cannon beside it ${plain.reload.toFixed(1)} s`);
}

// A mount may be empty. A cutter is new with a gun on the foremost mount of each side and none on the other four.
{
  const gunsOf = (ship: Ship) => ship.guns.mounts.map((gun) => gun.gun ?? 'empty').join(' ');
  const { g, hulk } = (() => {
    // The cutter heads north with a hulk 60 m off her starboard beam, and nothing has fired yet.
    const g = soloGame(1, SPAWN, 'cutter');
    g.ships = [g.player];
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    const hulk = shipAt(g, g.player.pos.x + 60, g.player.pos.y, 'brig', 99);
    hulk.sails.notch = 0;
    return { g, hulk };
  })();
  const cutter = g.player;
  const mounts = def(cutter, 'guns').mounts;
  const asBuilt = gunsOf(cutter);
  check('a cutter is new with two guns, the foremost of each side, and four empty mounts', asBuilt === 'light-cannon light-cannon empty empty empty empty' && mounts[0].face < 0 && mounts[1].face > 0 && mounts.every((m) => m.x <= mounts[0].x && m.takes === 1), asBuilt);
  check('she reaches as far as the guns she has, and her sides are as loaded as those guns are', gunReach(cutter) === 170 && batteryLoaded(cutter, 'port') === 1 && batteryLoaded(cutter, 'starboard') === 1 && canFire(cutter, hulk.pos.x, hulk.pos.y), `reach ${gunReach(cutter)} m; port ${batteryLoaded(cutter, 'port')}, starboard ${batteryLoaded(cutter, 'starboard')}`);
  const fired = orderFire(cutter, hulk.pos.x, hulk.pos.y);
  const ordered = cutter.guns.mounts.filter((gun) => gun.fireIn >= 0).length;
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const off = def(hulk, 'health').max - hulk.health.hp;
  // One light cannon to starboard, at 5 a hit. The empty mounts beside it have not been loading or firing.
  check('she fires only the guns she has: one of the three mounts on the side that bears', fired && ordered === 1 && off === 5 && cutter.guns.mounts[1].reload > 0 && cutter.guns.mounts.every((gun, i) => i === 1 || (gun.reload === 0 && gun.fireIn < 0)), `${ordered} gun ordered to fire; ${off} off the hulk; reloads ${cutter.guns.mounts.map((gun) => gun.reload.toFixed(1)).join(' ')}`);
  const shown = inspect(g, { kind: 'ship', id: cutter.id }, g.local)!.info.lines.flatMap((l) => (l.t === 'text' && l.right?.startsWith('×') ? [`${l.left} ${l.right}`] : []));
  check('her detail view counts her empty mounts after her guns', shown.join(', ') === 'Iron light cannon × 2, Empty mount × 4', shown.join(', '));

  // A gun is stood on an empty mount as it is on any other: it starts unloaded, loads, and then fires with the rest of its side.
  fit(cutter, 3, 'light-cannon');
  const unloaded = cutter.guns.mounts[3].reload;
  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  orderFire(cutter, hulk.pos.x, hulk.pos.y);
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const offNow = def(hulk, 'health').max - hulk.health.hp;
  check('a gun fits an empty mount, starts unloaded, and fires with the others once it has loaded', gunsOf(cutter) === 'light-cannon light-cannon empty light-cannon empty empty' && unloaded === 4 && offNow === 15, `${gunsOf(cutter)}; ${unloaded} s to load when fitted; ${offNow} off the hulk after a second broadside`);

  // The same through the command a player sends, at sea: an empty mount of a cutter is filled, and the gold is taken when the command is carried out.
  {
    const g = soloGame(1, SPAWN, 'cutter');
    earn(g.local, 60);
    queueCommand(g, g.local, { c: 'fit', ship: g.player.id, mount: 2, gun: 'light-cannon' });
    const waiting = gunsOf(g.player) === 'light-cannon light-cannon empty empty empty empty' && g.local.gold === 60;
    tick(g, { turn: 0 }, STEP);
    check('the fit command fills an empty mount of a cutter under way, for gold', waiting && g.player.mooring === undefined && gunsOf(g.player) === 'light-cannon light-cannon light-cannon empty empty empty' && g.local.gold === 10, `${gunsOf(g.player)}; ${g.local.gold} gold left of 60`);
  }

  // What a save says of an empty mount is put back as one, on a ship whose kind has a gun there too.
  const saved: unknown = JSON.parse(JSON.stringify(cutter.guns.mounts.map((gun) => gun.gun)));
  const back = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'cutter', 0);
  restoreGuns(back.guns, def(back, 'guns'), saved);
  const brig = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  restoreGuns(brig.guns, def(brig, 'guns'), [null, 'light-cannon', null, 'carronade', 7]);
  check('a saved ship gets back her empty mounts and her guns, and a mount the save says nothing sensible of is as her kind has it', gunsOf(back) === gunsOf(cutter) && gunsOf(brig) === 'empty light-cannon empty cannon cannon cannon cannon cannon', `cutter: ${gunsOf(back)}; brig: ${gunsOf(brig)}`);

  // A ship with no gun on any mount: nothing to fire, no reach, and nothing goes wrong for asking.
  const bare = soloGame();
  bare.maxEnemies = 0;
  bare.ships = [bare.player];
  const escort = addShip(bare, bare.local, 'brig');
  const prey = shipAt(bare, escort.pos.x + 150, escort.pos.y, 'sloop');
  prey.sails.notch = 0;
  const order = () => applyCommand(bare, bare.local, { c: 'order', unit: escort.id, order: { do: 'attack', target: prey.id } });
  // She takes the order while she has her guns, and then they are taken off her with it still standing.
  order();
  const taken = escort.orders!.length;
  const none = def(escort, 'guns').mounts.map(() => null);
  restoreGuns(escort.guns, def(escort, 'guns'), none);
  const shots = () => [...each(bare, 'cannonball')].length;
  const couldFire = canFire(escort, prey.pos.x, prey.pos.y) || orderFire(escort, prey.pos.x, prey.pos.y);
  for (let i = 0; i < 2 / STEP; i++) tick(bare, { turn: 0 }, STEP);
  const dropped = escort.orders!.length;
  order();
  for (let i = 0; i < 2 / STEP; i++) tick(bare, { turn: 0 }, STEP);
  const sound = [escort.pos.x, escort.pos.y, escort.heading, escort.motion.vx, escort.motion.vy, escort.sails.set].every(Number.isFinite);
  check('a ship with every mount empty fires nothing, reaches nowhere and shows no side loaded', !couldFire && shots() === 0 && gunReach(escort) === 0 && batteryLoaded(escort, 'port') === 0 && batteryLoaded(escort, 'starboard') === 0 && prey.health.hp === def(prey, 'health').max, `reach ${gunReach(escort)} m; ${shots()} shot in the air; sides ${batteryLoaded(escort, 'port')} and ${batteryLoaded(escort, 'starboard')}`);
  check('an attack order is not for a ship with no guns: one she had is dropped, another is not taken, and she is none the worse', taken === 1 && dropped === 0 && escort.orders!.length === 0 && sound, `orders: ${taken} with guns, ${dropped} once they were gone, ${escort.orders!.length} when asked again; her place and heading are numbers: ${sound}`);
}

// Guns are aimed: what can bear on a point fires at it, and shot comes down there.
{
  const afloat = () => {
    const g = soloGame(1, SPAWN);
    const ship = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0); // heading north: ahead is toward -y, starboard toward +x
    g.ships = [ship];
    g.player = ship;
    ship.sails.notch = 0;
    return { g, ship };
  };
  const downs = (g: Game) => g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[];
  const { g, ship } = afloat();
  const { x, y } = ship.pos;
  check('no broadside gun bears on a point dead ahead or dead astern', !canFire(ship, x, y - 100) && !canFire(ship, x, y + 100) && !orderFire(ship, x, y - 100), '');
  check('guns bear on a point off the beam, a little before it or abaft it, and not far before it', canFire(ship, x + 100, y) && canFire(ship, x + 100, y - 40) && canFire(ship, x - 100, y + 40) && !canFire(ship, x + 100, y - 150), '');
  const aim = { x: x + 120, y: y + 30 };
  orderFire(ship, aim.x, aim.y);
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const off = downs(g).map((e) => Math.hypot(e.x - aim.x, e.y - aim.y));
  check('shot comes down about where it was aimed', off.length === 4 && off.every((d) => d < 12), `${off.length} balls, ${off.map((d) => d.toFixed(1)).join(', ')} m from the aim`);
  check('only the side that bears has fired', def(ship, 'guns').mounts.every((m, i) => (m.face > 0) === ship.guns.mounts[i].reload > 0), '');

  const long = afloat();
  orderFire(long.ship, long.ship.pos.x - 1000, long.ship.pos.y);
  for (let i = 0; i < 4 / STEP; i++) tick(long.g, { turn: 0 }, STEP);
  const reach = downs(long.g).map((e) => Math.hypot(e.x - long.ship.pos.x, e.y - long.ship.pos.y));
  check('shot aimed beyond the reach of a gun comes down at its reach', reach.length === 4 && reach.every((d) => Math.abs(d - gunReach(long.ship)) < 20), `${reach.map((d) => d.toFixed(0)).join(', ')} m off, of ${gunReach(long.ship)} m`);

  // Lying off the home shore with her side to it, she aims 20 m inland: shot flies over the beach to it.
  const inland = afloat();
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const out = directionAwayFromNearestLand(head.x, head.y);
  const sea = { x: head.x + out.x * 50 - out.y * 70, y: head.y + out.y * 50 + out.x * 70 };
  const toShore = distanceToNearestShoreline(sea.x, sea.y);
  const away = directionAwayFromNearestLand(sea.x, sea.y);
  inland.ship.pos.x = sea.x;
  inland.ship.pos.y = sea.y;
  inland.ship.heading = Math.atan2(-away.y, -away.x) - Math.PI / 2;
  const target = { x: sea.x - away.x * (toShore + 20), y: sea.y - away.y * (toShore + 20) };
  const spot = distanceToNearestShoreline(target.x, target.y) < -10 && canFire(inland.ship, target.x, target.y) ? target : null;
  if (spot) orderFire(inland.ship, spot.x, spot.y);
  for (let i = 0; i < 3 / STEP; i++) tick(inland.g, { turn: 0 }, STEP);
  const ashore = downs(inland.g).filter((e) => e.surface === 'land' && spot && Math.hypot(e.x - spot.x, e.y - spot.y) < 12);
  check('shot aimed inland flies over the beach and comes down on the land', !!spot && ashore.length > 0, spot ? `aimed ${Math.hypot(spot.x - inland.ship.pos.x, spot.y - inland.ship.pos.y).toFixed(0)} m off, ${(-distanceToNearestShoreline(spot.x, spot.y)).toFixed(0)} m inland; ${ashore.length} came down there, ${downs(inland.g).filter((e) => e.surface === 'structure').length} met something first` : `no land her guns bear on: ${toShore.toFixed(0)} m off the shore`);
}

// A mount takes one sort of gun. No ship has a mount for a torpedo tube yet, so a galleon's first mount is made one while this is checked, and put back after.
{
  const g = soloGame(1, 'home', 'galleon');
  const ship = g.player;
  const me = g.local;
  earn(me, 1000);
  const mount = def(ship, 'guns').mounts[0] as Mount;
  const gunsOf = () => ship.guns.mounts.map((gun) => gun.gun).join(' ');
  mount.type = 'tube';
  try {
    const gold = me.gold;
    const asBuilt = gunsOf();
    const why = fitBlock(ship, 0, 'light-cannon', me);
    const next = fitBlock(ship, 1, 'light-cannon', me);
    applyCommand(g, me, { c: 'fit', ship: ship.id, mount: 0, gun: 'light-cannon' });
    check('a gun does not go on a mount of another sort, and nothing is paid for asking', why === 'Wrong sort of mount' && next === '' && gunsOf() === asBuilt && me.gold === gold, `a light cannon on a tube mount with room for it: ${why}; on the mount beside it: ${next || 'fits'}; gold ${gold} → ${me.gold}`);
    restoreGuns(ship.guns, def(ship, 'guns'), ['light-cannon', 'light-cannon']);
    const [first, second] = ship.guns.mounts;
    check('a save that names a gun of the wrong sort for a mount leaves the mount as it was', first.gun === 'heavy-cannon' && second.gun === 'light-cannon', `the tube mount: ${first.gun}; the mount beside it: ${second.gun}`);
    const wrong = checkKinds();
    check('a mount that carries as standard a gun of another sort is found when the kinds are checked', wrong.length === 1 && wrong[0] === 'galleon: a mount carries as standard a gun that is not the sort it takes: heavy-cannon', wrong.join('; ') || 'nothing wrong');
  } finally {
    mount.type = 'gun';
  }
  check('with the mount put back, every kind is well formed again', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');
}

// A gun with more than one barrel fires them together. No gun has more than one yet, so the heavy cannon is given three while this is checked, and put back after.
{
  const g = soloGame(1, SPAWN);
  const ship = shipAt(g, SPAWN.x, SPAWN.y, 'galleon', 0);
  g.ships = [ship];
  g.player = ship;
  ship.sails.notch = 0;
  // One gun only, on her first mount to starboard, aimed straight out from it so that it does not swing.
  const mounts = def(ship, 'guns').mounts;
  const i = mounts.findIndex((m) => m.face > 0);
  restoreGuns(ship.guns, def(ship, 'guns'), mounts.map((_, n) => (n === i ? 'heavy-cannon' : null)));
  const gun = ship.guns.mounts[i];
  const from = muzzle(ship, mounts[i], gun);
  const out = ship.heading + mounts[i].face;
  const balls = () => [...each(g, 'pos', 'cannonball')];
  const fires = () => g.events.filter((e) => e.type === 'fire').length;
  const row = GUNS['heavy-cannon'] as GunDef;
  row.barrels = 3;
  try {
    const sound = checkKinds().length === 0;
    row.barrels = 2.5;
    const half = checkKinds();
    row.barrels = 3;
    check('a gun may have any whole number of barrels, 1 or more', sound && half.length === 1 && half[0].startsWith('gun heavy-cannon: its barrels'), half.join('; ') || 'nothing wrong with two and a half');
    orderFire(ship, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150);
    tick(g, { turn: 0 }, STEP);
    // How far each ball is to the side of the muzzle, across the way the gun points, and how far out from it.
    const aside = balls().map((b) => -(b.pos.x - from.x) * Math.sin(out) + (b.pos.y - from.y) * Math.cos(out)).sort((a, b) => a - b);
    const along = balls().map((b) => (b.pos.x - from.x) * Math.cos(out) + (b.pos.y - from.y) * Math.sin(out));
    const abreast = aside.length === 3 && [-0.6, 0, 0.6].every((want, n) => Math.abs(aside[n] - want) < 0.15) && along.every((d) => d >= 0 && d < 3);
    const heard = fires();
    const loading = gun.reload;
    for (let n = 0; n < 2 / STEP; n++) tick(g, { turn: 0 }, STEP);
    check('a gun with three barrels fires three shots in one go, side by side, and is one gun to see and hear', abreast && heard === 1, `${aside.length} balls, ${aside.map((d) => d.toFixed(2)).join(', ')} m to the side of the muzzle; ${heard} gun reported`);
    check('and then it loads once, for all three', Math.abs(loading - 9) < 0.05 && fires() === 1 && Math.abs(gun.reload - 7) < 0.1 && !canFire(ship, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150), `${loading.toFixed(2)} s to load when it had fired, ${gun.reload.toFixed(2)} s two seconds on; ${fires()} gun reported in all`);
  } finally {
    delete row.barrels;
  }
  // The same gun with its one barrel again: one ball, from the muzzle itself.
  const single = soloGame(1, SPAWN);
  const plain = shipAt(single, SPAWN.x, SPAWN.y, 'galleon', 0);
  single.ships = [plain];
  single.player = plain;
  plain.sails.notch = 0;
  restoreGuns(plain.guns, def(plain, 'guns'), mounts.map((_, n) => (n === i ? 'heavy-cannon' : null)));
  orderFire(plain, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150);
  tick(single, { turn: 0 }, STEP);
  const one = [...each(single, 'pos', 'cannonball')].map((b) => -(b.pos.x - from.x) * Math.sin(out) + (b.pos.y - from.y) * Math.cos(out));
  check('a gun with one barrel fires one shot from its muzzle, as before', one.length === 1 && Math.abs(one[0]) < 0.15, `${one.length} ball, ${one.map((d) => d.toFixed(2)).join(', ')} m to the side of the muzzle`);
}

// A gun stays pointing where it last fired. It is swung about its mount to the aim, as far as its arc lets it, and its muzzle goes with it.
{
  /** A ship of a kind with the player at her helm in open water, lying still, and no other ship about. With `only`, she has the gun named on that one mount and no other gun. */
  const lone = (kind: KindId, only?: { mount: number; gun: string }) => {
    const g = soloGame(1, SPAWN, kind);
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    const mounts = def(g.player, 'guns').mounts;
    if (only) restoreGuns(g.player.guns, def(g.player, 'guns'), mounts.map((_, n) => (n === only.mount ? only.gun : null)));
    return { g, ship: g.player, mounts };
  };
  /** The point this far from a mount of hers, this many radians round from the way the mount faces. */
  const from = (ship: Ship, m: Mount, round: number, far: number) => {
    const at = pivotOf(ship, m);
    const a = ship.heading + m.face + round;
    return { x: at.x + Math.cos(a) * far, y: at.y + Math.sin(a) * far };
  };
  /** How far a point is to the side of the path of a shot, in metres. */
  const wide = (shot: { pos: { x: number; y: number }; motion: { vx: number; vy: number } }, p: { x: number; y: number }) => Math.abs((p.x - shot.pos.x) * shot.motion.vy - (p.y - shot.pos.y) * shot.motion.vx) / Math.hypot(shot.motion.vx, shot.motion.vy);
  const shots = (g: Game) => [...each(g, 'pos', 'motion', 'cannonball')];
  const brigMounts = def(lone('brig').ship, 'guns').mounts;
  const i = brigMounts.findIndex((m) => m.face > 0);

  const fresh = lone('brig').ship;
  check('every gun of a new ship points the way its mount faces', fresh.guns.mounts.every((g) => g.train === 0) && fresh.guns.mounts.every((g, n) => Math.abs(muzzleOn(brigMounts[n], g).y - (brigMounts[n].y + Math.sin(brigMounts[n].face) * GUNS.cannon.length)) < 1e-9), fresh.guns.mounts.map((g) => g.train).join(' '));

  // One gun, fired at a point 0.4 of a radian forward of straight out from its mount, 120 m off: within its arc.
  const a = lone('brig', { mount: i, gun: 'cannon' });
  const m = a.mounts[i];
  const aim = from(a.ship, m, -0.4, 120);
  orderFire(a.ship, aim.x, aim.y);
  tick(a.g, { turn: 0 }, STEP);
  const gun = a.ship.guns.mounts[i];
  const [ball] = shots(a.g);
  const about = pivotOf(a.ship, m);
  const end = muzzle(a.ship, m, gun);
  const lies = wrapAngle(Math.atan2(end.y - about.y, end.x - about.x) - (a.ship.heading + m.face));
  const off = ball ? wide(ball, aim) : Infinity;
  const left = ball ? Math.hypot(ball.pos.x - end.x, ball.pos.y - end.y) : Infinity;
  check('a gun fired within its arc is left swung to the aim, by the angle from its mount', Math.abs(gun.train - -0.4) < 1e-9 && Math.abs(lies - -0.4) < 1e-9 && Math.abs(Math.hypot(end.x - about.x, end.y - about.y) - GUNS.cannon.length) < 1e-9, `aimed -0.400 round from its face: trained ${gun.train.toFixed(3)}, and its muzzle lies ${lies.toFixed(3)} round from its mount`);
  check('its shot leaves the swung muzzle and passes through the aim, within its scatter', shots(a.g).length === 1 && left < 3 && off < 120 * GUNS.cannon.spread + 0.1, `the ball is ${left.toFixed(2)} m from the muzzle after one tick, and its path passes ${off.toFixed(2)} m from the aim 120 m off (scatter allows ${(120 * GUNS.cannon.spread).toFixed(2)} m)`);
  check('the other mounts, which did not fire, are as they were', a.ship.guns.mounts.every((g, n) => n === i || g.train === 0), a.ship.guns.mounts.map((g) => g.train.toFixed(2)).join(' '));

  // Ordered at a point within the arc, and then she turns before the gun goes off: it swings as far as it can and no further.
  const b = lone('brig', { mount: i, gun: 'cannon' });
  const within = from(b.ship, m, 0.5, 120);
  const ordered = orderFire(b.ship, within.x, within.y);
  b.ship.heading -= 0.4;
  tick(b.g, { turn: 0 }, STEP);
  const [stray] = shots(b.g);
  const went = stray ? wrapAngle(Math.atan2(stray.motion.vy, stray.motion.vx) - (b.ship.heading + m.face)) : NaN;
  check('a gun whose aim is beyond its arc when it fires is left at the end of its arc', ordered && m.arc < 0.9 && b.ship.guns.mounts[i].train === m.arc && Math.abs(went - m.arc) <= GUNS.cannon.spread + 1e-9, `the aim is now about 0.9 round from its face and its arc is ${m.arc.toFixed(3)}: trained ${b.ship.guns.mounts[i].train.toFixed(3)}, and the ball went ${went.toFixed(3)} round`);

  // A destroyer's turrets, fired at a point 150 m off her starboard beam, and another's at one off her port beam.
  const beam = (side: 1 | -1) => {
    const d = lone('destroyer');
    const out = d.ship.heading + (side * Math.PI) / 2;
    const p = { x: d.ship.pos.x + Math.cos(out) * 150, y: d.ship.pos.y + Math.sin(out) * 150 };
    orderFire(d.ship, p.x, p.y);
    // Long enough for each turret to swing round and fire.
    for (let n = 0; n < 2 / STEP; n++) tick(d.g, { turn: 0 }, STEP);
    const turrets = d.mounts.flatMap((mount, n) => (mount.type === 'turret' ? [n] : []));
    return { ...d, turrets, trains: turrets.map((n) => d.ship.guns.mounts[n].train), ends: turrets.map((n) => muzzleOn(d.mounts[n], d.ship.guns.mounts[n])) };
  };
  const stbd = beam(1);
  const port = beam(-1);
  // The forward turret faces ahead and the after one astern, so to reach the same beam they swing opposite ways. Each is a little past a quarter turn, the point being abeam of midships and not of the turret.
  const quarter = (t: number, want: number) => Math.abs(t - want) < 0.15;
  const length = GUNS['deck-gun'].length;
  check('a destroyer\'s turrets fired on her beam are left swung a quarter turn, the forward one and the after one opposite ways', stbd.turrets.length === 2 && quarter(stbd.trains[0], Math.PI / 2) && quarter(stbd.trains[1], -Math.PI / 2) && quarter(port.trains[0], -Math.PI / 2) && quarter(port.trains[1], Math.PI / 2), `to starboard: forward ${stbd.trains[0].toFixed(2)}, after ${stbd.trains[1].toFixed(2)}; to port: forward ${port.trains[0].toFixed(2)}, after ${port.trains[1].toFixed(2)}`);
  check('and their muzzles are then out toward that beam, a gun\'s length from her middle line', stbd.ends.every((e) => Math.abs(e.y - length) < 0.05) && port.ends.every((e) => Math.abs(e.y + length) < 0.05) && Math.abs(stbd.ends[0].x - 17) < 0.5 && Math.abs(stbd.ends[1].x + 17) < 0.5, `muzzles, forward of midships and to starboard: fired to starboard ${stbd.ends.map((e) => `(${e.x.toFixed(2)}, ${e.y.toFixed(2)})`).join(' ')}; fired to port ${port.ends.map((e) => `(${e.x.toFixed(2)}, ${e.y.toFixed(2)})`).join(' ')}`);
  check('her tubes are fired apart and have not moved', stbd.ship.guns.mounts.every((g, n) => stbd.turrets.includes(n) || g.train === 0), stbd.ship.guns.mounts.map((g) => g.train.toFixed(2)).join(' '));

  // A twin gun on her forward turret, fired on her beam: the two shells leave either side of the muzzle as it is swung, across the way the gun now points.
  const twin = lone('destroyer', { mount: 0, gun: 'twin-deck-gun' });
  const abeam = from(twin.ship, twin.mounts[0], 1.2, 150);
  orderFire(twin.ship, abeam.x, abeam.y);
  for (let n = 0; n < 2 / STEP && !shots(twin.g).length; n++) tick(twin.g, { turn: 0 }, STEP);
  const swung = twin.ship.guns.mounts[0];
  const mouth = muzzle(twin.ship, twin.mounts[0], swung);
  const points = twin.ship.heading + twin.mounts[0].face + swung.train;
  const aside = shots(twin.g).map((s) => -(s.pos.x - mouth.x) * Math.sin(points) + (s.pos.y - mouth.y) * Math.cos(points)).sort((p, q) => p - q);
  const along = shots(twin.g).map((s) => (s.pos.x - mouth.x) * Math.cos(points) + (s.pos.y - mouth.y) * Math.sin(points));
  check('a twin gun\'s two shells leave either side of its muzzle as it is swung', Math.abs(swung.train - 1.2) < 1e-9 && aside.length === 2 && Math.abs(aside[0] + 0.3) < 0.1 && Math.abs(aside[1] - 0.3) < 0.1 && along.every((d) => d >= 0 && d < GUNS['twin-deck-gun'].speed * STEP * 1.05), `trained ${swung.train.toFixed(2)}; shells ${aside.map((d) => d.toFixed(2)).join(' and ')} m to the side of the swung muzzle, ${along.map((d) => d.toFixed(2)).join(' and ')} m out from it`);

  // What a client is sent says how each gun is trained.
  const sent = seenOf(stbd.g, stbd.g.local);
  const seen = decode(sent).entities.find((e) => e.id === stbd.ship.id);
  const told = stbd.turrets.map((n) => seen?.guns?.mounts[n].train ?? NaN);
  check('how a gun is trained arrives over the wire, to the thousandth of a radian', told.every((t, n) => Math.abs(t - stbd.trains[n]) <= 0.0005 + 1e-12), `sent ${told.map((t) => t.toFixed(3)).join(' and ')}, of ${stbd.trains.map((t) => t.toFixed(5)).join(' and ')}`);
  // A turret is shown on its way round between two snapshots.
  const earlier = seenOf(lone('destroyer').g, stbd.g.local);
  const halfway = between({ ...earlier, entities: earlier.entities.map((e: Entity) => (e.kind === 'destroyer' ? { ...e, id: stbd.ship.id, pos: sent.entities.find((s: Entity) => s.id === stbd.ship.id).pos } : e)) }, sent, 0.5, 0).entities.find((e) => e.id === stbd.ship.id);
  check('between two snapshots a turret is shown part of the way round', told.every((t, n) => Math.abs((halfway?.guns?.mounts[stbd.turrets[n]].train ?? NaN) - t / 2) < 1e-9), `half-way: ${stbd.turrets.map((n) => halfway?.guns?.mounts[n].train).join(' and ')}`);

  // A turret takes time to swing to its aim, and fires only once it points there.
  {
    const rate = GUNS['deck-gun'].swing;
    const one = () => lone('destroyer', { mount: 0, gun: 'deck-gun' });
    const run = (d: ReturnType<typeof lone>, seconds: number) => { for (let n = 0; n < Math.round(seconds / STEP); n++) tick(d.g, { turn: 0 }, STEP); };
    /** Seconds until she has a shot in the air, or Infinity if that takes more than 5. */
    const wait = (d: ReturnType<typeof lone>) => { let t = 0; while (!shots(d.g).length && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; } return t < 5 ? t : Infinity; };

    const slow = one();
    const side = from(slow.ship, slow.mounts[0], 1.5, 150);
    orderFire(slow.ship, side.x, side.y);
    run(slow, 0.5);
    const part = slow.ship.guns.mounts[0].train;
    const early = shots(slow.g).length;
    const took = 0.5 + wait(slow);
    check('a turret swings toward its aim at its own rate, and fires when it points there', Math.abs(part - rate * 0.5) < 0.03 && early === 0 && Math.abs(took - 1.5 / rate) < 0.05 && Math.abs(slow.ship.guns.mounts[0].train - 1.5) < 1e-6, `after half a second: trained ${part.toFixed(2)}, ${early} shots; fired after ${took.toFixed(2)} s, trained ${slow.ship.guns.mounts[0].train.toFixed(2)}`);

    // Told to fire at another point while it is still swinging, it turns to that one.
    const again = one();
    orderFire(again.ship, side.x, side.y);
    run(again, 0.5);
    const other = from(again.ship, again.mounts[0], -0.5, 150);
    const taken = orderFire(again.ship, other.x, other.y);
    wait(again);
    check('a turret still swinging takes a new order, and fires at the new aim', taken && shots(again.g).length === 1 && Math.abs(again.ship.guns.mounts[0].train - -0.5) < 1e-6, `order taken: ${taken}; ${shots(again.g).length} shot, trained ${again.ship.guns.mounts[0].train.toFixed(2)}`);

    // Her tubes have an aim of their own, so launching one does not turn a swinging turret.
    const both = lone('destroyer');
    const near = from(both.ship, both.mounts[2], 0.3, 100);
    const far = from(both.ship, both.mounts[0], 1.5, 150);
    orderFire(both.ship, far.x, far.y);
    run(both, 0.3);
    const launched = orderFire(both.ship, near.x, near.y, 'tube');
    run(both, 1.2);
    check('launching a torpedo does not turn a turret that is still swinging', launched && Math.abs(both.ship.guns.mounts[0].train - 1.5) < 1e-6 && Math.abs(both.ship.guns.mounts[2].train - 0.3) < 1e-6, `forward turret trained ${both.ship.guns.mounts[0].train.toFixed(2)}, starboard tube ${both.ship.guns.mounts[2].train.toFixed(2)}`);

    // At the helm, her turrets follow the point the player gives, without firing; one that cannot be reached is followed as far as the arc goes.
    const led = lone('destroyer');
    const spot = from(led.ship, led.mounts[0], 1, 150);
    const lead = (aimAt: { x: number; y: number }, seconds: number) => { for (let n = 0; n < seconds / STEP; n++) tick(led.g, { turn: 0, aimAt }, STEP); return led.ship.guns.mounts.map((g) => g.train); };
    const after = lead(spot, 0.2)[0];
    const on = lead(spot, 2);
    const silent = shots(led.g).length === 0;
    const left = (() => { run(led, 1); return led.ship.guns.mounts[0].train; })();
    const astern = lead(from(led.ship, led.mounts[0], 3, 150), 3)[0];
    const junk = lead({ x: NaN, y: 0 }, 0.5)[0];
    check('her turrets follow the point the player gives at their own rate, and her tubes do not', Math.abs(after - rate * 0.2) < 0.03 && Math.abs(on[0] - 1) < 1e-6 && on[3] !== 0 && on[1] === 0 && on[2] === 0 && silent && left === on[0], `forward turret after 0.2 s ${after.toFixed(2)}, then ${on[0].toFixed(2)}; after turret ${on[3].toFixed(2)}; tubes ${on[1]} and ${on[2]}; nothing fired: ${silent}; given no point it stays: ${left.toFixed(2)}`);
    check('a turret follows no further than its arc, and a point that is not a number is no point', astern === led.mounts[0].arc && junk === astern, `a point astern: ${astern}; then one that is not a number: ${junk}`);

    // She turns so that it no longer bears before it gets there: it does not waste the shell.
    const lost = one();
    const edge = from(lost.ship, lost.mounts[0], 2.2, 150);
    orderFire(lost.ship, edge.x, edge.y);
    run(lost, 0.3);
    lost.ship.heading -= 0.5;
    run(lost, 2);
    const g0 = lost.ship.guns.mounts[0];
    check('a turret that no longer bears on its aim drops the order and stays loaded', shots(lost.g).length === 0 && g0.fireIn === -1 && g0.reload === 0, `${shots(lost.g).length} shots; fires in ${g0.fireIn}, loads in ${g0.reload}`);
  }

  // A gun newly stood on a mount, a ship made new again, and a ship changed for another kind all start with their guns as their mounts face.
  const c = lone('brig');
  const out = from(c.ship, brigMounts[i], 0.45, 120);
  orderFire(c.ship, out.x, out.y);
  for (let n = 0; n < 1 / STEP; n++) tick(c.g, { turn: 0 }, STEP);
  const fired = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  fit(c.ship, i, 'bronze-cannon');
  const afterFit = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  makeReady(c.ship.guns);
  const afterReady = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  orderFire(c.ship, out.x, out.y);
  for (let n = 0; n < 1 / STEP; n++) tick(c.g, { turn: 0 }, STEP);
  const firedAgain = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  rebuild(c.ship, 'galleon');
  check('fitting a gun points that one as its mount faces, and making a ship ready or changing her for another kind points them all so', fired === 4 && afterFit === 3 && c.ship.guns.mounts.length === 14 && afterReady === 0 && firedAgain === 4 && c.ship.guns.mounts.every((g) => g.train === 0), `guns swung after a broadside: ${fired}; after one is changed: ${afterFit}; after she is made ready: ${afterReady}; after another broadside: ${firedAgain}; after she becomes a galleon: ${c.ship.guns.mounts.filter((g) => g.train !== 0).length}`);
}

// A torpedo tube launches a torpedo. No ship has a mount for one yet, so a galleon's first mount to starboard is made one while this is checked, and put back after.
{
  const tube = GUNS['torpedo-tube'];
  const hit = kindDef('torpedo').torpedo!.damage;
  const torpedoes = (g: Game) => [...each(g, 'pos', 'motion', 'flight', 'torpedo')];
  const met = (g: Game) => (g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[]).filter((e) => e.shot === 'torpedo');
  const mounts = KINDS.galleon.guns.mounts as Mount[];
  const i = mounts.findIndex((m) => m.face > 0);
  /** A galleon of the player's in open water, with a torpedo tube on that mount and nothing on the others, and no other ship about. */
  const armed = () => {
    const g = soloGame(1, SPAWN, 'galleon');
    g.ships = [g.player];
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    restoreGuns(g.player.guns, def(g.player, 'guns'), mounts.map((_, n) => (n === i ? 'torpedo-tube' : null)));
    const from = muzzle(g.player, mounts[i], g.player.guns.mounts[i]);
    const out = g.player.heading + mounts[i].face;
    return { g, ship: g.player, from, out, at: (d: number) => ({ x: from.x + Math.cos(out) * d, y: from.y + Math.sin(out) * d }) };
  };
  mounts[i].type = 'tube';
  try {
    check('a torpedo tube and its torpedo are well formed kinds, and the tube goes on a mount for one', checkKinds().every((w) => !w.includes('torpedo')) && armed().ship.guns.mounts[i].gun === 'torpedo-tube', checkKinds().filter((w) => w.includes('torpedo')).join('; ') || `the mount holds ${armed().ship.guns.mounts[i].gun}`);

    // Fired at a point 30 m off with nothing in the way: it sets off at the speed of the tube, runs on past the aim, and is gone at the end of the tube's range.
    const open = armed();
    const fired = orderFire(open.ship, open.at(30).x, open.at(30).y, 'tube');
    tick(open.g, { turn: 0 }, STEP);
    const [t] = torpedoes(open.g);
    const count = torpedoes(open.g).length;
    const balls = [...each(open.g, 'cannonball')].length;
    const fires = open.g.events.filter((e) => e.type === 'fire').length;
    const pace = t ? Math.hypot(t.motion.vx, t.motion.vy) : 0;
    const start = t ? { ...t.pos } : open.from;
    for (let n = 0; n < 4 / STEP; n++) tick(open.g, { turn: 0 }, STEP);
    const run = t ? Math.hypot(t.pos.x - start.x, t.pos.y - start.y) : 0;
    const stillRunning = torpedoes(open.g).length === 1 && met(open.g).length === 0;
    check('a tube fires one torpedo, which runs at about 25 m a second', fired && count === 1 && balls === 0 && fires === 1 && Math.abs(pace - 25) < 0.01 && Math.abs(run - 100) < 1, `${count} torpedo and ${balls} cannonballs from ${fires} gun reported; set off at ${pace.toFixed(2)} m/s, and ran ${run.toFixed(1)} m in 4 s`);
    for (let n = 0; n < 13 / STEP; n++) tick(open.g, { turn: 0 }, STEP);
    const ends = met(open.g);
    const reached = ends[0] ? Math.hypot(ends[0].x - open.from.x, ends[0].y - open.from.y) : 0;
    check('it runs the whole range of its tube, past a nearer aim, and is then gone into the water', stillRunning && torpedoes(open.g).length === 0 && ends.length === 1 && ends[0].surface === 'water' && Math.abs(reached - tube.range) < 2, `aimed 30 m off; still running at 100 m: ${stillRunning}; gone ${reached.toFixed(1)} m from the muzzle, of ${tube.range} m, on the ${ends[0]?.surface}`);
    check('the tube is then loading, for as long as its row says', Math.abs(open.ship.guns.mounts[i].reload - (tube.reload - 17)) < 0.1, `${open.ship.guns.mounts[i].reload.toFixed(2)} s left of ${tube.reload} s, 17 s after firing`);

    // A hulk 60 m off the tube: the torpedo holes her for what its kind does.
    const fight = armed();
    const hulk = shipAt(fight.g, fight.at(60).x, fight.at(60).y, 'galleon', 99);
    hulk.sails.notch = 0;
    const whole = hulk.health.hp;
    orderFire(fight.ship, hulk.pos.x, hulk.pos.y, 'tube');
    for (let n = 0; n < 4 / STEP; n++) tick(fight.g, { turn: 0 }, STEP);
    const onHulk = met(fight.g).filter((e) => e.surface === 'hull' && e.ship === hulk.id);
    check('a torpedo holes the first ship in its path for 120, and is gone', whole - hulk.health.hp === hit && hit === 120 && onHulk.length === 1 && torpedoes(fight.g).length === 0 && met(fight.g).length === 1, `the hulk lost ${whole - hulk.health.hp} of ${whole}; ${onHulk.length} torpedo struck her hull; ${torpedoes(fight.g).length} still running`);

    // One launched from the far side of the ship that fired it, straight through her: it passes through her and holes the hulk beyond. This one is made to sink her.
    const { kills, gold } = fight.g.local;
    const mine = fight.ship.health.hp;
    const behind = { x: fight.ship.pos.x - Math.cos(fight.out) * 30, y: fight.ship.pos.y - Math.sin(fight.out) * 30 };
    const through = !!hullMetBetween(fight.ship, behind.x, behind.y, hulk.pos.x, hulk.pos.y);
    fireTorpedo(fight.g, fight.ship, behind.x, behind.y, Math.cos(fight.out) * tube.speed, Math.sin(fight.out) * tube.speed, tube.range / tube.speed, 'torpedo', 100);
    for (let n = 0; n < 6 / STEP; n++) tick(fight.g, { turn: 0 }, STEP);
    const onMe = met(fight.g).filter((e) => e.ship === fight.ship.id).length;
    check('a torpedo does not hit the ship that fired it, though it runs through her', through && onMe === 0 && fight.ship.health.hp === mine && hulk.health.hp === 0, `its path crosses her hull: ${through}; ${onMe} struck her, and she has ${fight.ship.health.hp} of ${mine}; the hulk beyond has ${hulk.health.hp}`);
    check('whoever owns the ship that fired a torpedo is credited with what it sinks', hulk.hull.sinking > 0 && fight.g.local.kills === kills + 1 && fight.g.local.gold === gold + BOUNTY, `kills ${kills} → ${fight.g.local.kills}; gold ${gold} → ${fight.g.local.gold}`);
    {
      const { g, hulk: other } = gunnery(60, 0);
      const before = other.health.hp;
      fireTorpedo(g, g.player, g.player.pos.x, g.player.pos.y, 25, 0, 16, 'torpedo', 0.5);
      for (let n = 0; n < 4 / STEP; n++) tick(g, { turn: 0 }, STEP);
      check('a hit by a torpedo takes off what it does, times the power of its tube', before - other.health.hp === 60, `a torpedo from a tube of power 0.5: ${before - other.health.hp}`);
    }

    // Off the home shore, one is sent straight at the land, and a cannonball after it the same way to come down 20 m inland.
    const coast = armed();
    const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
    const off = directionAwayFromNearestLand(head.x, head.y);
    const sea = { x: head.x + off.x * 50 - off.y * 70, y: head.y + off.y * 50 + off.x * 70 };
    const toShore = distanceToNearestShoreline(sea.x, sea.y);
    const away = directionAwayFromNearestLand(sea.x, sea.y);
    fireTorpedo(coast.g, coast.ship, sea.x, sea.y, -away.x * tube.speed, -away.y * tube.speed, tube.range / tube.speed);
    fireCannonball(coast.g, coast.ship, sea.x, sea.y, -away.x * 120, -away.y * 120, (toShore + 20) / 120);
    for (let n = 0; n < (toShore / tube.speed + 3) / STEP; n++) tick(coast.g, { turn: 0 }, STEP);
    const beached = met(coast.g);
    const ball = (coast.g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[]).find((e) => e.shot === 'cannonball');
    const stoppedAt = beached[0] ? distanceToNearestShoreline(beached[0].x, beached[0].y) : NaN;
    const ballAt = ball ? distanceToNearestShoreline(ball.x, ball.y) : NaN;
    check('a torpedo stops at the shore, where a cannonball sent the same way flies on over the land', toShore > 20 && beached.length === 1 && beached[0].surface === 'land' && Math.abs(stoppedAt) < 0.5 && torpedoes(coast.g).length === 0 && ball?.surface === 'land' && ballAt < -10, `sent from ${toShore.toFixed(0)} m off the shore; the torpedo was gone on the ${beached[0]?.surface}, ${stoppedAt.toFixed(2)} m from the shoreline; the cannonball came down on the ${ball?.surface}, ${(-ballAt).toFixed(1)} m inland`);

    // The home pier is in the way of what floats: one sent across it from 10 m off its side goes no further.
    const dock = soloGame();
    const { pier } = HOME;
    const mid = { x: (pier.x0 + pier.x1) / 2, y: (pier.y0 + pier.y1) / 2 };
    const facing = HOME.spawn.facing;
    const beside = { x: mid.x - Math.sin(facing) * 10, y: mid.y + Math.cos(facing) * 10 };
    const across = Math.atan2(mid.y - beside.y, mid.x - beside.x);
    fireTorpedo(dock, dock.player, beside.x, beside.y, Math.cos(across) * tube.speed, Math.sin(across) * tube.speed, tube.range / tube.speed);
    for (let n = 0; n < 2 / STEP; n++) tick(dock, { turn: 0 }, STEP);
    const [stopped] = met(dock);
    const short = stopped ? Math.hypot(stopped.x - beside.x, stopped.y - beside.y) : NaN;
    check('a torpedo is stopped by what is in the way of ships, such as a pier', met(dock).length === 1 && stopped.surface === 'structure' && kindDef(stopped.on!).pier !== undefined && Math.abs(short - (10 - pier.width / 2)) < 0.5 && torpedoes(dock).length === 0, `sent across the pier from 10 m off its middle line: gone after ${short.toFixed(2)} m, on a ${stopped?.surface}: ${stopped?.on}`);

    // What a client is told of one, and what it makes of it.
    const net = armed();
    orderFire(net.ship, net.at(100).x, net.at(100).y, 'tube');
    for (let n = 0; n < 3; n++) tick(net.g, { turn: 0 }, STEP);
    const snap = seenOf(net.g, net.g.local);
    const seen = [...eachOf(decode(snap), 'torpedo', 'pos', 'motion', 'flight')];
    check('a torpedo reaches the client as an entity with its component, and is one for the torpedo painter', seen.length === 1 && seen[0].kind === 'torpedo' && seen[0].torpedo?.damage === 120 && seen[0].torpedo?.from === net.ship.id && Math.abs(Math.hypot(seen[0].motion.vx, seen[0].motion.vy) - 25) < 0.01 && Math.abs(seen[0].flight.life - 16) < 1e-9, `the client sees ${seen.length} ${seen[0]?.kind}: damage ${seen[0]?.torpedo?.damage}, from ship ${seen[0]?.torpedo?.from}, a run of ${seen[0]?.flight.life} s`);

    // What a gun fires must be something that can be launched.
    (tube as GunDef).shot = 'grenade';
    const wrong = checkKinds();
    (tube as GunDef).shot = 'torpedo';
    check('a gun that fires a kind that is neither a cannonball nor a torpedo is found when the kinds are checked', wrong.filter((w) => w.startsWith('gun ')).join() === 'gun torpedo-tube: it fires a kind that is neither a cannonball nor a torpedo: grenade', wrong.filter((w) => w.startsWith('gun ')).join('; ') || 'nothing wrong');
  } finally {
    mounts[i].type = 'gun';
  }
  check('with the mount put back again, every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');
}

// Her guns and her torpedo tubes are fired apart, and asked about apart. No ship has a tube or a gun on her middle line yet, so a galleon is
// given them while this is checked, and put back after: the first mount of each side is made a tube, and the last of each side is turned to face dead ahead and dead astern.
{
  const mounts = KINDS.galleon.guns.mounts as Mount[];
  const starboard = mounts.flatMap((m, n) => (m.face > 0 ? [n] : []));
  const port = mounts.flatMap((m, n) => (m.face < 0 ? [n] : []));
  const tubes = [port[0], starboard[0]];
  const ahead = port[port.length - 1];
  const astern = starboard[starboard.length - 1];
  const asBuilt = mounts.map((m) => ({ type: m.type, face: m.face }));
  const plain = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'galleon');
  const plainBatteries = `${hasBattery(plain, 'port')} ${hasBattery(plain, 'starboard')} ${hasBattery(plain, 'centre')} ${hasBattery(plain, 'tubes')}`;
  /** Stand a torpedo tube on each of the two tube mounts of a galleon, and leave her other guns as they are. With `only`, take every other gun off her. */
  const giveTubes = (ship: Ship, only = false) => restoreGuns(ship.guns, def(ship, 'guns'), mounts.map((_, n) => (tubes.includes(n) ? 'torpedo-tube' : only ? null : undefined)));
  /** A galleon with the player at her helm in open water, with her tubes fitted, and a point 80 m off her starboard beam. */
  const armed = () => {
    const g = soloGame(1, SPAWN, 'galleon');
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    giveTubes(g.player);
    const out = g.player.heading + Math.PI / 2;
    return { g, ship: g.player, x: g.player.pos.x + Math.cos(out) * 80, y: g.player.pos.y + Math.sin(out) * 80 };
  };
  /** Which of her mounts have been ordered to fire and have not yet: 'g' for a gun, 't' for a tube, in the order of her kind's mounts. */
  const ordered = (ship: Ship) => ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [mounts[n].type === 'tube' ? 't' : 'g'] : [])).join('');
  for (const n of tubes) mounts[n].type = 'tube';
  mounts[ahead].face = 0;
  mounts[astern].face = Math.PI;
  try {
    // Seven mounts a side: one of each side is a tube and one faces fore or aft, which leaves five guns of the starboard side to bear on a point off that beam.
    const a = armed();
    const guns = orderFire(a.ship, a.x, a.y);
    const gunsOrdered = ordered(a.ship);
    const b = armed();
    const tube = orderFire(b.ship, b.x, b.y, 'tube');
    const tubeOrdered = ordered(b.ship);
    check('an order to fire fires her guns and not her tubes, and an order to her tubes fires them and not her guns', guns && /^g+$/.test(gunsOrdered) && tube && tubeOrdered === 't', `with no sort named: ${gunsOrdered || 'none'}; to her tubes: ${tubeOrdered || 'none'}`);
    check('she can fire at a point with a sort of gun only while one of that sort is loaded and bears', !canFire(a.ship, a.x, a.y) && canFire(a.ship, a.x, a.y, 'tube') && canFire(b.ship, b.x, b.y) && !canFire(b.ship, b.x, b.y, 'tube'), `guns ordered: guns ${canFire(a.ship, a.x, a.y)}, tubes ${canFire(a.ship, a.x, a.y, 'tube')}; tube ordered: guns ${canFire(b.ship, b.x, b.y)}, tubes ${canFire(b.ship, b.x, b.y, 'tube')}`);

    const heavy = GUNS['heavy-cannon'];
    const row = GUNS['torpedo-tube'];
    const tubesOnly = armed();
    giveTubes(tubesOnly.ship, true);
    check('the reach and the speed of her guns leave her tubes out, and those of her tubes are the tube\'s', gunReach(a.ship) === heavy.range && shotSpeed(a.ship) === heavy.speed && gunReach(a.ship, 'tube') === row.range && shotSpeed(a.ship, 'tube') === row.speed && gunReach(tubesOnly.ship) === 0 && shotSpeed(tubesOnly.ship) === 0 && gunReach(tubesOnly.ship, 'tube') === row.range, `guns ${gunReach(a.ship)} m at ${shotSpeed(a.ship)} m/s; tubes ${gunReach(a.ship, 'tube')} m at ${shotSpeed(a.ship, 'tube')} m/s; with tubes alone, guns ${gunReach(tubesOnly.ship)} m and tubes ${gunReach(tubesOnly.ship, 'tube')} m`);

    // The fire command: 'tube' is her tubes, and no sort or anything else is her guns.
    const told = (type: unknown) => {
      const c = armed();
      applyCommand(c.g, c.g.local, { c: 'fire', x: c.x, y: c.y, ...(type === undefined ? {} : { type }) } as Command);
      return ordered(c.ship);
    };
    const [bare, asTube, asGun, rubbish, number] = [told(undefined), told('tube'), told('gun'), told('torpedo'), told(7)];
    check('the fire command fires her tubes when it says so, and her guns when it says nothing or anything else', asTube === 't' && /^g+$/.test(bare) && asGun === bare && rubbish === bare && number === bare, `no sort: ${bare}; 'tube': ${asTube}; 'gun': ${asGun}; 'torpedo': ${rubbish}; 7: ${number}`);

    // How loaded each battery is. Starboard has five guns, which go off 0.09 s apart, so that 2 s on they have been loading for 1.82 s on average. The mounts turned fore and aft are the two of the centre, and the two tubes are the tubes.
    const loadedOf = (ship: Ship) => (['port', 'starboard', 'centre', 'tubes'] as const).map((id) => batteryLoaded(ship, id).toFixed(2)).join(' ');
    const fresh = loadedOf(armed().ship);
    for (let n = 0; n < 2 / STEP; n++) tick(a.g, { turn: 0 }, STEP);
    for (let n = 0; n < 2 / STEP; n++) tick(b.g, { turn: 0 }, STEP);
    const afterGuns = loadedOf(a.ship);
    const afterTube = loadedOf(b.ship);
    // The gun turned to face astern fires at a point astern, and then the centre is half loaded.
    const c = armed();
    const aft = { x: c.ship.pos.x - Math.cos(c.ship.heading) * 120, y: c.ship.pos.y - Math.sin(c.ship.heading) * 120 };
    const aftFired = orderFire(c.ship, aft.x, aft.y);
    const aftOrdered = c.ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [n] : []));
    const afterAft = loadedOf(c.ship);
    check('every mount is in one battery: a gun that faces dead ahead or dead astern is of the centre, a tube is of the tubes, and a plain galleon has neither', batteryOf(mounts[ahead]) === 'centre' && batteryOf(mounts[astern]) === 'centre' && sideOf(mounts[astern]) === null && tubes.every((n) => batteryOf(mounts[n]) === 'tubes') && sideOf({ ...mounts[ahead], face: 0.3 }) === 1 && sideOf({ ...mounts[ahead], face: -2.5 }) === 0 && sideOf({ ...mounts[ahead], face: (3 * Math.PI) / 2 }) === 0 && plainBatteries === 'true true false false' && hasBattery(a.ship, 'centre') && hasBattery(a.ship, 'tubes'), `facing 0: ${batteryOf(mounts[ahead])}; facing π: ${batteryOf(mounts[astern])}; a plain galleon has port, starboard, centre, tubes: ${plainBatteries}`);
    check('each battery is as loaded as its own guns are, whatever the others have done', fresh === '1.00 1.00 1.00 1.00' && afterGuns === `1.00 ${((2 - 2 * 0.09) / heavy.reload).toFixed(2)} 1.00 1.00` && afterTube === `1.00 1.00 1.00 ${(0.5 + 1 / row.reload).toFixed(2)}` && aftFired && aftOrdered.join() === String(astern) && afterAft === '1.00 1.00 0.50 1.00', `port, starboard, centre, tubes. Fresh: ${fresh}; 2 s after a broadside to starboard: ${afterGuns}; 2 s after the starboard tube: ${afterTube}; the stern gun ordered to fire: ${afterAft}`);

    // The attack order: a galleon with nobody aboard, a tube on each side, sinks a sloop with her guns and launches nothing.
    const home = soloGame();
    home.maxEnemies = 0; home.ships = [home.player];
    const escort = addShip(home, home.local, 'galleon');
    giveTubes(escort);
    const out = HOME.spawn.facing;
    const prey = shipAt(home, HOME.pier.x1 + Math.cos(out) * 320 - Math.sin(out) * 80, HOME.pier.y1 + Math.sin(out) * 320 + Math.cos(out) * 80, 'sloop');
    orderSail(prey.sails, 0);
    applyCommand(home, home.local, { c: 'order', unit: escort.id, order: { do: 'attack', target: prey.id } });
    const took = escort.orders!.length;
    let launched = 0;
    let t = 0;
    while (t < 200 && prey.hull.sinking === 0) {
      tick(home, { turn: 0 }, STEP);
      t += STEP;
      launched += [...each(home, 'torpedo')].length + tubes.filter((n) => escort.guns.mounts[n].reload > 0 || escort.guns.mounts[n].fireIn >= 0).length;
    }
    check('a ship ordered to attack fights with her guns and never launches a torpedo', took === 1 && prey.hull.sinking > 0 && launched === 0 && tubes.every((n) => escort.guns.mounts[n].gun === 'torpedo-tube'), `order taken: ${took}; the sloop sunk: ${prey.hull.sinking > 0} after ${t.toFixed(0)} s; torpedoes seen and tubes found loading, over every tick: ${launched}`);

    // With tubes and no gun she cannot be ordered to attack at all.
    const unarmed = addShip(home, home.local, 'galleon');
    giveTubes(unarmed, true);
    const other = shipAt(home, prey.pos.x + 60, prey.pos.y, 'sloop');
    applyCommand(home, home.local, { c: 'order', unit: unarmed.id, order: { do: 'attack', target: other.id } });
    check('a ship with tubes and no gun cannot be ordered to attack', unarmed.orders!.length === 0 && gunReach(unarmed, 'tube') === row.range, `orders taken: ${unarmed.orders!.length}; her tubes reach ${gunReach(unarmed, 'tube')} m and her guns ${gunReach(unarmed)} m`);

    // What her detail view says of her guns: every one fitted, tubes among them.
    const line = inspect(a.g, { kind: 'ship', id: a.ship.id }, a.g.local)!.info.lines.find((l) => l.t === 'text' && l.left === 'Guns');
    check('her detail view counts every gun she has fitted, tubes among them', line?.t === 'text' && line.right === String(mounts.length), `Guns: ${line?.t === 'text' ? line.right : 'no such line'}, of ${mounts.length} mounts all filled`);
  } finally {
    mounts.forEach((m, n) => Object.assign(m, asBuilt[n]));
  }
  check('with the galleon put back again, every kind is well formed and she has no centre and no tubes', checkKinds().length === 0 && !hasBattery(plain, 'centre') && !hasBattery(plain, 'tubes'), checkKinds().join('; ') || 'nothing wrong');
}

// The destroyer: the first ship with no masts, with a gun turret on her middle line forward and aft and a torpedo tube on each side.
{
  const row = KINDS.destroyer;
  const mounts: Mount[] = row.guns.mounts;
  const turrets = mounts.flatMap((m, n) => (m.type === 'turret' ? [n] : []));
  const tubes = mounts.flatMap((m, n) => (m.type === 'tube' ? [n] : []));
  const [fore, aft] = turrets;
  /** A destroyer with the player at her helm in open water, heading east and stopped, with nothing else afloat. */
  const steel = () => {
    const g = soloGame(1, SPAWN, 'destroyer');
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    g.player.heading = 0;
    return { g, ship: g.player };
  };
  /** A point `far` metres from her middle, `round` radians clockwise from her bow. */
  const off = (ship: Ship, round: number, far = 150) => ({ x: ship.pos.x + Math.cos(ship.heading + round) * far, y: ship.pos.y + Math.sin(ship.heading + round) * far });
  /** Which of her mounts have been ordered to fire and have not yet, by the sort of each, in the order of her kind's mounts. */
  const ordered = (ship: Ship) => ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [mounts[n].type] : [])).join(' ');

  const a = steel();
  const carried = a.ship.guns.mounts.map((gun) => gun.gun).join(' ');
  check('the kinds are well formed with a destroyer among them, and she has no masts', checkKinds().length === 0 && row.sails.masts.length === 0, checkKinds().join('; ') || 'nothing wrong');
  check('a destroyer starts with a deck gun forward and aft and a torpedo tube on each side', turrets.length === 2 && tubes.length === 2 && turrets.every((n) => a.ship.guns.mounts[n].gun === 'deck-gun') && tubes.every((n) => a.ship.guns.mounts[n].gun === 'torpedo-tube') && mounts[fore].x > mounts[aft].x, `her mounts carry: ${carried}`);

  // Fired with the guns: an order that names no sort fires her turrets, and one to her tubes fires only those. A point on her starboard beam is in reach of both turrets and of the starboard tube.
  const beam = off(a.ship, Math.PI / 2, 80);
  const guns = orderFire(a.ship, beam.x, beam.y);
  const gunsOrdered = ordered(a.ship);
  const b = steel();
  const tube = orderFire(b.ship, beam.x, beam.y, 'tube');
  const tubeOrdered = ordered(b.ship);
  const c = steel();
  applyCommand(c.g, c.g.local, { c: 'fire', x: beam.x, y: beam.y });
  check('an order to fire that names no sort fires her turrets and not her tubes, an order to her tubes the reverse, and the fire command fires her turrets', guns && gunsOrdered === 'turret turret' && tube && tubeOrdered === 'tube' && ordered(c.ship) === 'turret turret', `no sort: ${gunsOrdered || 'none'}; to her tubes: ${tubeOrdered || 'none'}; the fire command: ${ordered(c.ship) || 'none'}`);
  check('her reach and the speed of her shot are those of her deck guns, and she can fire where a turret bears', gunReach(c.ship) === GUNS['deck-gun'].range && shotSpeed(c.ship) === GUNS['deck-gun'].speed && gunReach(c.ship, 'tube') === GUNS['torpedo-tube'].range && canFire(steel().ship, beam.x, beam.y), `guns reach ${gunReach(c.ship)} m at ${shotSpeed(c.ship)} m/s; tubes reach ${gunReach(c.ship, 'tube')} m`);

  // Where each turret bears: the forward one ahead and well round on either bow, the after one astern and well round on either quarter, and both on either beam.
  const d = steel().ship;
  const bearsAt = (n: number, round: number) => { const at = off(d, round); return bears(d, mounts[n], at.x, at.y); };
  // A bow and a quarter are taken as 0.6 of a radian, about 34 degrees, off her bow and off her stern.
  const rounds = { ahead: 0, 'starboard bow': 0.6, 'starboard beam': Math.PI / 2, 'starboard quarter': Math.PI - 0.6, astern: Math.PI, 'port quarter': -(Math.PI - 0.6), 'port beam': -Math.PI / 2, 'port bow': -0.6 };
  const where = (n: number) => Object.entries(rounds).flatMap(([name, round]) => (bearsAt(n, round) ? [name] : [])).join(', ');
  check('the forward turret bears ahead, on either bow and on either beam, and not astern or on a quarter', where(fore) === 'ahead, starboard bow, starboard beam, port beam, port bow', where(fore));
  check('the after turret bears astern, on either quarter and on either beam, and not ahead or on a bow', where(aft) === 'starboard beam, starboard quarter, astern, port quarter, port beam', where(aft));

  // Her batteries: her turrets are of the centre and her tubes are the tubes, and she has no mount of either broadside.
  const has = (['port', 'starboard', 'centre', 'tubes'] as const).filter((id) => hasBattery(d, id)).join(' ');
  check('a destroyer has guns on her middle line and tubes, and no broadside', has === 'centre tubes' && turrets.every((n) => batteryOf(mounts[n]) === 'centre' && sideOf(mounts[n]) === null) && tubes.map((n) => sideOf(mounts[n])).join() === '0,1', `her batteries: ${has}; her tubes are on sides ${tubes.map((n) => sideOf(mounts[n])).join()}`);

  // A twin gun on the forward turret fires two shells at a point ahead, where the after turret does not bear.
  const e = steel();
  e.g.local.gold = 5000;
  const wrongOnTurret = fitBlock(e.ship, fore, 'cannon', e.g.local);
  const tubeOnTurret = fitBlock(e.ship, fore, 'torpedo-tube', e.g.local);
  const gunOnTube = fitBlock(e.ship, tubes[0], 'deck-gun', e.g.local);
  applyCommand(e.g, e.g.local, { c: 'fit', ship: e.ship.id, mount: fore, gun: 'twin-deck-gun' });
  const paid = 5000 - e.g.local.gold;
  for (let n = 0; n < (GUNS['twin-deck-gun'].reload + 0.1) / STEP; n++) tick(e.g, { turn: 0 }, STEP);
  const ahead = off(e.ship, 0, 200);
  orderFire(e.ship, ahead.x, ahead.y);
  tick(e.g, { turn: 0 }, STEP);
  const shells = [...each(e.g, 'cannonball')].filter((s) => s.kind === 'shell').length;
  const fires = e.g.events.filter((ev) => ev.type === 'fire').length;
  check('a twin gun bought for a turret mount fires two shells at once, as one gun', e.ship.guns.mounts[fore].gun === 'twin-deck-gun' && paid === GUNS['twin-deck-gun'].price && shells === 2 && fires === 1, `fitted: ${e.ship.guns.mounts[fore].gun}, for ${paid} gold; shells in the air after one tick: ${shells}; guns heard to fire: ${fires}`);

  // Each sort of gun goes only on its own sort of mount.
  const g = soloGame(1, SPAWN, 'galleon');
  g.local.gold = 5000;
  const turretOnGalleon = fitBlock(g.player, 0, 'deck-gun', g.local);
  applyCommand(g, g.local, { c: 'fit', ship: g.player.id, mount: 0, gun: 'deck-gun' });
  check('a cannon is refused on a turret mount, and a deck gun on a galleon\'s mount or a tube\'s, as the wrong sort', wrongOnTurret === 'Wrong sort of mount' && tubeOnTurret === 'Wrong sort of mount' && gunOnTube === 'Wrong sort of mount' && turretOnGalleon === 'Wrong sort of mount' && g.player.guns.mounts[0].gun === 'heavy-cannon' && g.local.gold === 5000, `a cannon on her turret: ${wrongOnTurret}; a tube on her turret: ${tubeOnTurret}; a deck gun on her tube mount: ${gunOnTube}; a deck gun on a galleon: ${turretOnGalleon}`);

  // A galleon and a reaver are each changed for a destroyer for 3000 gold, and she then steams, turns and fires both sorts of gun without anything going wrong.
  for (const from of ['galleon', 'reaver'] as const) {
    const w = soloGame(1, SPAWN, from);
    w.ships = [w.player];
    w.maxEnemies = 0;
    w.local.gold = 3500;
    const ship = w.player;
    const short = (() => { w.local.gold = 2999; const why = becomeBlock(ship, 'destroyer', w.local); w.local.gold = 3500; return why; })();
    applyCommand(w, w.local, { c: 'upgrade-ship', ship: ship.id, to: 'destroyer' });
    orderSail(ship.sails, 4);
    let wrong = '';
    let fired = 0;
    let launched = 0;
    let fastest = 0;
    let turned = 0;
    const before = w.events.length;
    try {
      for (let n = 0; n < 30 / STEP; n++) {
        const at = off(ship, Math.PI / 2, 120);
        if (n % 120 === 0) applyCommand(w, w.local, { c: 'fire', x: at.x, y: at.y });
        if (n % 600 === 60) applyCommand(w, w.local, { c: 'fire', x: at.x, y: at.y, type: 'tube' });
        const heading = ship.heading;
        tick(w, { turn: n * STEP > 15 ? 1 : 0 }, STEP);
        turned += Math.abs(wrapAngle(ship.heading - heading));
        launched = Math.max(launched, [...each(w, 'torpedo')].length);
        fastest = Math.max(fastest, speed(ship.motion));
      }
    } catch (err) {
      wrong = String(err);
    }
    fired = w.events.slice(before).filter((ev) => ev.type === 'fire').length;
    check(`a ${from} is changed for a destroyer for 3000 gold, and she then steams, turns and fires her turrets and her tubes`, short === 'Not enough gold' && ship.kind === 'destroyer' && w.local.gold === 500 && wrong === '' && fastest > topSpeed(ship, 1) * 0.9 && turned > 0.5 && fired >= 10 && launched > 0 && isAtHelm(w.person) && Math.abs(helmPosition(ship).x - row.hull.wheel) < 1e-9, `with 2999 gold: ${short}; now a ${ship.kind} with ${w.local.gold} gold left; ${wrong || 'nothing thrown'}; fastest ${fastest.toFixed(1)} of ${topSpeed(ship, 1).toFixed(1)} m/s; turned ${turned.toFixed(2)} rad; guns fired ${fired} times; torpedoes in the water at once: ${launched}`);
  }

  // Someone at her helm is on her bridge, and someone walking her deck from end to end is kept aboard and within her hull.
  {
    const w = steel();
    const { g: world, ship } = w;
    const person = world.person;
    orderSail(ship.sails, 4);
    for (let n = 0; n < 5 / STEP; n++) tick(world, { turn: 0.5 }, STEP);
    const local = () => { const dx = person.pos.x - ship.pos.x, dy = person.pos.y - ship.pos.y, fx = Math.cos(ship.heading), fy = Math.sin(ship.heading); return { x: dx * fx + dy * fy, y: -dx * fy + dy * fx }; };
    const atWheel = local();
    const steering = isAtHelm(person) && pointInHull(ship, person.pos.x, person.pos.y, 0);
    interact(world, world.local);
    let outside = 0;
    let foremost = -99;
    let aftmost = 99;
    // Forward along her for 15 s, then aft for 25 s, then across her for 5 s, with her turning under them the whole time.
    for (let n = 0; n < 45 / STEP; n++) {
      const t = n * STEP;
      const [lx, ly] = t < 15 ? [1, 0] : t < 40 ? [-1, 0] : [0, 1];
      const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
      tick(world, { turn: 0.5, moveX: lx * fx - ly * fy, moveY: lx * fy + ly * fx }, STEP);
      if (!isAboard(person) || !pointInHull(ship, person.pos.x, person.pos.y, 0)) outside++;
      foremost = Math.max(foremost, local().x);
      aftmost = Math.min(aftmost, local().x);
    }
    check('at a destroyer\'s helm you stand on her bridge, and walking her deck from end to end you stay aboard and inside her hull', steering && Math.abs(atWheel.x - row.hull.wheel) < 0.01 && Math.abs(atWheel.y) < 0.01 && outside === 0 && isAboard(person) && foremost > 20 && aftmost < -20, `at the helm ${atWheel.x.toFixed(1)} m forward of midships; walked from ${foremost.toFixed(1)} m forward to ${(-aftmost).toFixed(1)} m aft; ticks outside her hull: ${outside}`);
  }

  // The attack order: a destroyer with nobody aboard closes with a sloop and sinks her with her turrets, launching nothing.
  {
    const home = soloGame();
    home.maxEnemies = 0; home.ships = [home.player];
    const escort = addShip(home, home.local, 'destroyer');
    const out = HOME.spawn.facing;
    const prey = shipAt(home, HOME.pier.x1 + Math.cos(out) * 420 - Math.sin(out) * 80, HOME.pier.y1 + Math.sin(out) * 420 + Math.cos(out) * 80, 'sloop');
    orderSail(prey.sails, 0);
    const began = Math.hypot(prey.pos.x - escort.pos.x, prey.pos.y - escort.pos.y);
    applyCommand(home, home.local, { c: 'order', unit: escort.id, order: { do: 'attack', target: prey.id } });
    const took = escort.orders!.length;
    let nearest = began;
    let shells = 0;
    let launched = 0;
    let t = 0;
    while (t < 200 && prey.hull.sinking === 0) {
      tick(home, { turn: 0 }, STEP);
      t += STEP;
      nearest = Math.min(nearest, Math.hypot(prey.pos.x - escort.pos.x, prey.pos.y - escort.pos.y));
      launched += [...each(home, 'torpedo')].length;
    }
    shells = home.events.filter((ev) => ev.type === 'fire').length;
    check('a destroyer ordered to attack closes and sinks the other ship with her turrets, and launches no torpedo', took === 1 && prey.hull.sinking > 0 && nearest < began && nearest < GUNS['deck-gun'].range && shells > 0 && launched === 0, `order taken: ${took}; began ${began.toFixed(0)} m off and came to ${nearest.toFixed(0)} m; guns fired ${shells} times; the sloop sunk: ${prey.hull.sinking > 0} after ${t.toFixed(0)} s; torpedoes seen: ${launched}`);
  }
}

// Let the AI patrol for 10 minutes: every class should keep moving and stay in touch.
{
  const g = soloGame(1, SPAWN);
  g.player.sails.notch = 0;
  const enemies = g.ships.filter((s) => s.owner === undefined);
  const aground = enemies.map(() => 0);
  const slow = enemies.map(() => 0);
  const n = 600 / STEP;
  for (let i = 0; i < n; i++) {
    tick(g, { turn: 0 }, STEP);
    enemies.forEach((e, k) => {
      if (e.hull.aground) aground[k]++;
      if (speed(e.motion) < 1) slow[k]++;
    });
  }
  enemies.forEach((e, k) => {
    const d = Math.hypot(e.pos.x - g.player.pos.x, e.pos.y - g.player.pos.y);
    check(`${kindDef(e.kind).name} patrol keeps sailing and stays near`, slow[k] / n < 0.1 && aground[k] / n < 0.05 && d < 2000, `slow ${((100 * slow[k]) / n).toFixed(0)}%, aground ${((100 * aground[k]) / n).toFixed(0)}%, ${d.toFixed(0)} m away`);
  });
}

// --- Deck walking and going ashore -------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  g.ships = [g.player];
 
  const ship = g.player;
  const c = g.person;
  const local = () => {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
    return { lx: (c.pos.x - ship.pos.x) * fx + (c.pos.y - ship.pos.y) * fy, ly: -(c.pos.x - ship.pos.x) * fy + (c.pos.y - ship.pos.y) * fx };
  };
  const hullK = () => { const p = local(); return Math.hypot(p.lx / (def(ship, 'hull').length / 2), p.ly / (def(ship, 'hull').beam / 2)); };

  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('character rides at the helm', isAboard(c) && isAtHelm(c) && hullK() < 1, `${Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y).toFixed(1)} m from midships`);

  // Leave the wheel and walk about while the ship sails on, turning hard beforehand so the deck is moving under them.
  const left = interact(g, g.local);
  let maxK = 0, minSpeed = 99, reachedBow = 0;
  for (let i = 0; i < 20 / STEP; i++) {
    // Walk a square in screen directions: the ship is under way the whole time.
    const phase = Math.floor((i * STEP) / 5) % 4;
    tick(g, { turn: 1, moveX: [0, 1, 0, -1][phase], moveY: [-1, 0, 1, 0][phase] }, STEP);
    maxK = Math.max(maxK, hullK());
    minSpeed = Math.min(minSpeed, speed(ship.motion));
    reachedBow = Math.max(reachedBow, local().lx);
  }
  check('leaving the helm keeps you aboard', left === 'leave-helm' && isAboard(c) && !isAtHelm(c), `action ${left}`);
  check('the rail keeps you on deck', maxK < 1, `furthest out ${(maxK * 100).toFixed(0)}% of the way to the rail`);
  check('can walk forward past the mainmast', reachedBow > 4, `got ${reachedBow.toFixed(1)} m forward of midships`);
  check('ship sails on, wheel centred, with nobody steering', minSpeed > 3 && Math.abs(ship.sails.turning) < 0.01, `slowest ${minSpeed.toFixed(1)} m/s, turn rate ${ship.sails.turning.toFixed(3)}`);

  // Masts block the way.
  {
    const mast = def(ship, 'sails').masts[0];
    let closest = 99;
    for (let i = 0; i < 12 / STEP; i++) {
      const p = local();
      const dx = mast.x - p.lx, dy = -p.ly;
      const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
      tick(g, { turn: 0, moveX: dx * fx - dy * fy, moveY: dx * fy + dy * fx }, STEP);
      const q = local();
      closest = Math.min(closest, Math.hypot(q.lx - mast.x, q.ly));
    }
    check('cannot walk through a mast', closest > 1.3 && closest < 1.5, `closest ${closest.toFixed(2)} m from its centre`);
  }

  // Back to the wheel.
  {
    let t = 0;
    while (availableAction(c, ship) !== 'take-helm' && t < 30) {
      const p = local();
      const dx = -def(ship, 'hull').length * 0.3 - p.lx, dy = -p.ly;
      const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
      tick(g, { turn: 0, moveX: dx * fx - dy * fy, moveY: dx * fy + dy * fx }, STEP);
      t += STEP;
    }
    const took = interact(g, g.local);
    tick(g, { turn: 1 }, STEP);
    check('walk back to the wheel and take it', took === 'take-helm' && isAtHelm(c) && ship.sails.rudder > 0, `after ${t.toFixed(1)} s`);
  }

  // Leave again, walk to the starboard rail and jump.
  interact(g, g.local);
  for (let i = 0; i < 3 / STEP; i++) {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
    tick(g, { turn: 0, moveX: -fy, moveY: fx }, STEP);
  }
  const sideBefore = local().ly;
  const r1 = interact(g, g.local);
  const beside = Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y);
  check('jumping from the starboard rail lands in the water to starboard', r1 === 'overboard' && !isAboard(c) && isSwimming(c) && sideBefore > 1 && local().ly > def(ship, 'hull').beam / 2, `${beside.toFixed(1)} m from midships`);

  for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 1, moveX: 1, moveY: 0 }, STEP);
  const swim = Math.hypot(c.motion.vx, c.motion.vy);
  check('swims at swimming speed', Math.abs(swim - 2.2) < 0.05, `${swim.toFixed(2)} m/s`);
  check('abandoned ship furls and stops', speed(ship.motion) < 0.1 && ship.sails.notch === 0 && Math.abs(ship.sails.turning) < 0.01, `${speed(ship.motion).toFixed(2)} m/s`);

  // Swim far away: can't board. Swim back: can, and with the wheel free you take it straight away.
  for (let i = 0; i < 10 / STEP; i++) tick(g, { turn: 0, moveX: 1, moveY: 0 }, STEP);
  const far = interact(g, g.local);
  let t = 0;
  while (interact(g, g.local) !== 'board' && t < 60) {
    tick(g, { turn: 0, moveX: ship.pos.x - c.pos.x, moveY: ship.pos.y - c.pos.y }, STEP);
    t += STEP;
  }
  tick(g, { turn: 1 }, STEP);
  check('can only climb aboard when alongside, and take the empty helm', far === null && isAboard(c) && isAtHelm(c) && ship.sails.rudder > 0, `refused when far, boarded after swimming back ${t.toFixed(0)} s`);

  // Swimming straight at the hull must not pass through it.
  goOverboard(c, ship, g);
  let inside = 0;
  for (let i = 0; i < 8 / STEP; i++) {
    tick(g, { turn: 0, moveX: ship.pos.x - c.pos.x, moveY: ship.pos.y - c.pos.y }, STEP);
    if (hullK() < 0.999) inside++;
  }
  check('cannot swim through a hull', inside === 0, `${inside} steps inside`);

  // Walk across the nearest island: faster than swimming, and back to swimming on the far side.
  let isl = null;
  for (let r = 1; r < 6 && !isl; r++)
    for (let cy = -r; cy <= r && !isl; cy++)
      for (let cx = -r; cx <= r && !isl; cx++) isl = islandInCell(cx, cy);
  if (isl) {
    c.pos.x = isl.x - isl.r * 2; c.pos.y = isl.y; c.motion.vx = c.motion.vy = 0;
    let walked = false, topWalk = 0, swamAfter = false, wasSwimmingFirst = false;
    for (let i = 0; i < 400 / STEP && !swamAfter; i++) {
      tick(g, { turn: 0, moveX: 1, moveY: 0 }, STEP);
      if (!walked && isSwimming(c)) wasSwimmingFirst = true;
      if (!isSwimming(c)) { walked = true; topWalk = Math.max(topWalk, Math.hypot(c.motion.vx, c.motion.vy)); }
      else if (walked) swamAfter = true;
    }
    check('swim to an island, walk across it, swim off the far side', wasSwimmingFirst && walked && swamAfter && Math.abs(topWalk - WALK_SPEED) < 0.05, `walk speed ${topWalk.toFixed(2)} m/s`);
  }
}

// --- Items, cargo and loot -------------------------------------------------------------
{
  const st = createStorage(112);
  const a1 = addItem(st, 'timber', 5);
  const a2 = addItem(st, 'cutlass', 5);
  check('storage only takes what fits', a1 === 2 && a2 === 2 && storageUsed(st) === 112, `took ${a1} of 5 timber (50 each), then ${a2} of 5 cutlasses (6 each), ${storageUsed(st)}/112 used`);

  // Sink a loaded ship: its whole cargo ends up floating.
  const { g, hulk } = gunnery(60, 1);
  hulk.storage.items = {};
  addItem(hulk.storage, 'timber', 10);
  addItem(hulk.storage, 'rum', 3);
  addItem(hulk.storage, 'cutlass', 1);
  let t = 0;
  while (hulk.health.hp > 0 && t < 120) { orderFire(g.player, hulk.pos.x, hulk.pos.y); tick(g, { turn: 0 }, STEP); t += STEP; }
  const floating = (id: string) => drops(g).filter((d) => d.item === id).reduce((n, d) => n + d.qty, 0);
  check('a sunk ship spills its cargo', floating('timber') === 10 && floating('rum') === 3 && floating('cutlass') === 1 && storageUsed(hulk.storage) === 0, `${drops(g).length} floating bundles: timber ${floating('timber')}, rum ${floating('rum')}, cutlass ${floating('cutlass')}`);
  const nearWreck = drops(g).every((d) => Math.hypot(d.x - hulk.pos.x, d.y - hulk.pos.y) < 40);
  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const stillThere = floating('timber') === 10 && drops(g).every((d) => Math.hypot(d.vx, d.vy) < 0.1);
  check('loot stays near the wreck and waits', nearWreck && stillThere, 'all within 40 m, at rest after 20 s');
}
{
  const fresh = () => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player]; g.player.sails.notch = 0;
    return g;
  };
  const run = (g: ReturnType<typeof fresh>, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };

  // Sail over loot: it goes into the hold.
  let g = fresh();
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  dropItems(g, g.player.pos.x + 200, g.player.pos.y, 'iron', 3, 0);
  run(g, 2);
  check('a crewed ship collects what it sails over', g.player.storage.items.timber === 3 && drops(g).length === 1 && drops(g)[0].item === 'iron', `hold timber ${g.player.storage.items.timber}, ${drops(g).length} bundle left out of reach`);

  // Nearly full hold: take what fits, leave the rest, say so once.
  g = fresh();
  addItem(g.player.storage, 'iron', 49);
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  run(g, 3);
  const refusals = g.events.filter((e) => e.type === 'no-room').length;
  check('a full hold leaves the rest floating', g.player.storage.items.timber === 1 && drops(g).length === 1 && drops(g)[0].qty === 2 && refusals === 1, `took ${g.player.storage.items.timber} of 3, ${drops(g)[0]?.qty} left, told the player ${refusals} time(s)`);

  // Nobody aboard: the ship collects nothing.
  g = fresh();
  goOverboard(g.person, g.player, g);
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  run(g, 3);
  check('an empty ship collects nothing', storageUsed(g.player.storage) === 0 && drops(g).length === 1, `hold ${storageUsed(g.player.storage)} used`);

  // Swimming: a cutlass fits in the pack, a crate does not, and a second cutlass does not either.
  const c = g.person;
  dropItems(g, c.pos.x, c.pos.y, 'cutlass', 2, 0);
  dropItems(g, c.pos.x, c.pos.y, 'timber', 1, 0);
  run(g, 3);
  const left = (id: string) => drops(g).filter((d) => d.item === id && Math.hypot(d.x - c.pos.x, d.y - c.pos.y) < 2).reduce((n, d) => n + d.qty, 0);
  check('a swimmer can carry one cutlass and no cargo', isSwimming(c) && c.storage.items.cutlass === 1 && !c.storage.items.timber && left('cutlass') === 1 && left('timber') === 1 && storageUsed(g.player.storage) === 0, `pack: ${c.storage.items.cutlass} cutlass; left floating: ${left('cutlass')} cutlass, ${left('timber')} timber`);
}

// Every enemy sails with cargo that fits its hold; bigger ships carry more.
{
  const g = soloGame(1, SPAWN);
  const loads = g.ships.filter((s) => s.owner === undefined).map((s) => ({ name: kindDef(s.kind).name, used: storageUsed(s.storage), cap: s.storage.capacity }));
  const by = (n: string) => loads.find((l) => l.name === n)!;
  check('enemies carry cargo in proportion to their size', loads.every((l) => l.used > 0 && l.used <= l.cap) && by('Sloop').used < by('Brig').used && by('Brig').used < by('Galleon').used, loads.map((l) => `${l.name} ${l.used}/${l.cap}`).join(', '));
}

// --- Land creatures and melee -----------------------------------------------------------
{
  const home = () => {
    const g = soloGame();
    g.maxEnemies = 0; g.ships = [g.player];
    return g;
  };
  const run = (g: ReturnType<typeof home>, sec: number, input: Parameters<typeof stepGame>[1] = { turn: 0 }) => {
    for (let i = 0; i < sec / STEP; i++) tick(g, input, STEP);
  };
  /** Clear the island, then put one creature of a kind right in front of the player, who faces it. */
  const duel = (kind: typeof CRAB, gap = 1.2) => {
    const g = home();
    clearCreatures(g);
    for (const s of g.creatureSpawns) s.respawn = 0;
    g.creatureSpawns.push({ kind: kind.id, x: g.person.pos.x, y: g.person.pos.y - gap - kind.radius, respawn: 0 });
    const m = viewOf(spawnCreature(g, g.creatureSpawns.length - 1));
    g.person.heading = -Math.PI / 2;
    return { g, m };
  };

  let g = home();
  const c0 = g.person;
  const crabs = creaturesOf(g).filter((m) => m.kind === CRAB).length;
  const boars = creaturesOf(g).filter((m) => m.kind === BOAR).length;
  const gulls = creaturesOf(g).filter((m) => m.kind === GULL).length;
  const nearest = Math.min(...creaturesOf(g).map((m) => Math.hypot(m.x - c0.pos.x, m.y - c0.pos.y)));
  check('the home island is populated, with none on top of the player', crabs >= 5 && boars >= 3 && gulls >= 2 && creaturesOf(g).every((m) => !!m.kind.flies !== distanceToNearestShoreline(m.x, m.y) < 0) && nearest > 25, `${crabs} crabs, ${boars} boars, ${gulls} gulls off the beach, nearest ${nearest.toFixed(0)} m away`);

  // Left alone, they amble about near home and never bother a player who keeps away. Those on foot never leave dry land.
  let wet = 0, strayed = 0;
  for (let i = 0; i < 120 / STEP; i++) {
    tick(g, { turn: 0 }, STEP);
    if (i % 30) continue;
    for (const m of creaturesOf(g)) {
      if (!m.kind.flies && distanceToNearestShoreline(m.x, m.y) >= 0) wet++;
      if (Math.hypot(m.x - m.homeX, m.y - m.homeY) > 8) strayed++;
    }
  }
  check('idle creatures stay near home, on land, and leave a distant player alone', wet === 0 && strayed === 0 && c0.health.hp === def(c0, 'health').max, `${wet} off land, ${strayed} strayed, player hp ${c0.health.hp}`);

  // A seagull swoops, pecks and is away again before it can be answered; then it comes round for another.
  {
    const d = duel(GULL, 6);
    const c = d.g.person;
    let pecks = 0, farthest = 0, t = 0, firstAt = 0;
    while (pecks < 2 && t < 12) {
      const before = c.health.hp;
      tick(d.g, { turn: 0 }, STEP);
      t += STEP;
      if (c.health.hp < before) { pecks++; firstAt ||= t; }
      else if (pecks === 1) farthest = Math.max(farthest, Math.hypot(d.m.x - c.pos.x, d.m.y - c.pos.y));
    }
    check('a seagull pecks, wheels away out of reach and comes back', pecks === 2 && c.health.hp === def(c, 'health').max - 2 * GULL.damage && farthest > 5 && t - firstAt > GULL.cooldown, `${pecks} pecks ${(t - firstAt).toFixed(1)} s apart, ${farthest.toFixed(1)} m off in between; player on ${c.health.hp}`);

    // It follows over water, where nothing on foot can, but leaves a swimmer be.
    const w = duel(GULL, 6);
    const wc = w.g.person;
    const away = directionAwayFromNearestLand(wc.pos.x, wc.pos.y);
    const out = Math.atan2(away.y, away.x);
    let wet = false;
    for (let i = 0; i < 20 / STEP && !wet; i++) { tick(w.g, { turn: 0, moveX: Math.cos(out), moveY: Math.sin(out) }, STEP); wet = isSwimming(wc); }
    const hpWet = wc.health.hp;
    run(w.g, 8);
    check('a seagull leaves a swimmer alone', wet && wc.health.hp >= hpWet && w.m.state !== 'chase' && w.m.state !== 'windup', `swimming: ${wet}; hp ${hpWet.toFixed(0)} then ${wc.health.hp.toFixed(0)}; gull ${w.m.state}`);

    // Easy to kill once reached, and it leaves feathers.
    const k = duel(GULL, 1);
    addItem(k.g.person.storage, 'cutlass', 1);
    run(k.g, 0.1, { turn: 0, attack: true });
    const feathers = drops(k.g).filter((x) => x.item === 'feather').reduce((n, x) => n + x.qty, 0);
    check('one cutlass blow kills a seagull, which drops feathers', !alive(k.m) && feathers >= 1 && feathers <= 3, `gull ${alive(k.m) ? 'alive' : 'dead'}, ${feathers} feathers`);
  }

  // Fists versus a crab: several blows. A cutlass: one.
  const swingsToKill = (armed: boolean) => {
    const d = duel(CRAB);
    if (armed) addItem(d.g.person.storage, 'cutlass', 1);
    run(d.g, 6, { turn: 0, attack: true });
    return { swings: d.g.events.filter((e) => e.type === 'swing').length, dead: !alive(d.m), kills: d.g.events.filter((e) => e.type === 'creature-die').length, g: d.g };
  };
  const fists = swingsToKill(false);
  const blade = swingsToKill(true);
  const hitsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'creature-hit').length;
  check('fists kill a crab in four hits, a cutlass in one', fists.dead && blade.dead && hitsOf(fists.g) === 4 && hitsOf(blade.g) === 1, `fists ${hitsOf(fists.g)} hits, cutlass ${hitsOf(blade.g)} hit`);

  // A mace against a cutlass. Slower, but a boar it hits never gets its own blow in.
  {
    const fight = (weapon: 'cutlass' | 'mace') => {
      const d = duel(BOAR);
      addItem(d.g.person.storage, weapon, 1);
      let t = 0;
      while (alive(d.m) && t < 10) { tick(d.g, { turn: 0, attack: true }, STEP); t += STEP; }
      return { t, hits: hitsOf(d.g), hp: d.g.person.health.hp };
    };
    const blade = fight('cutlass');
    const mace = fight('mace');
    check('a mace kills a boar in two blows and takes none; a cutlass needs three and takes one', mace.hits === 2 && mace.hp === 100 && blade.hits === 3 && blade.hp < 100, `mace: ${mace.hits} blows in ${mace.t.toFixed(2)} s, player on ${mace.hp}; cutlass: ${blade.hits} blows in ${blade.t.toFixed(2)} s, player on ${blade.hp}`);

    const pace = (weapon: 'cutlass' | 'mace') => {
      const g = home();
      clearCreatures(g);
      addItem(g.person.storage, weapon, 1);
      run(g, 2, { turn: 0, attack: true });
      return g.events.filter((e) => e.type === 'swing').length;
    };
    check('a mace swings at half the pace of a cutlass', pace('mace') === 3 && pace('cutlass') === 5, `in 2 s: ${pace('mace')} mace swings, ${pace('cutlass')} cutlass swings`);

    // A blow aimed 50 degrees wide of the creature: inside a cutlass's sweep, outside a mace's.
    const wide = (weapon: 'cutlass' | 'mace') => {
      const d = duel(CRAB);
      addItem(d.g.person.storage, weapon, 1);
      run(d.g, 0.1, { turn: 0, attack: true, aim: -Math.PI / 2 + (50 * Math.PI) / 180 });
      return hitsOf(d.g);
    };
    check('a mace comes down on one spot where a cutlass sweeps', wide('cutlass') === 1 && wide('mace') === 0, `aimed 50 degrees wide: cutlass ${wide('cutlass')} hit, mace ${wide('mace')} hits`);

    // Hit a boar that is part-way through its wind-up: the blow never comes, and it is thrown back.
    const d = duel(BOAR);
    addItem(d.g.person.storage, 'mace', 1);
    let t = 0;
    while (d.m.state !== 'windup' && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; }
    run(d.g, 0.2);
    const before = Math.hypot(d.m.x - d.g.person.pos.x, d.m.y - d.g.person.pos.y);
    run(d.g, STEP, { turn: 0, attack: true });
    const after = Math.hypot(d.m.x - d.g.person.pos.x, d.m.y - d.g.person.pos.y);
    const reeling = d.m.state === 'recover';
    run(d.g, 0.6);
    check('a mace blow breaks a wind-up and throws the creature back', reeling && after - before > 0.9 && d.g.person.health.hp === 100 && d.m.state === 'recover', `boar went from winding up to ${reeling ? 'reeling' : d.m.state}, thrown ${(after - before).toFixed(2)} m; player on ${d.g.person.health.hp} 0.6 s later`);

    const pack = createStorage(d.g.person.storage.capacity);
    check('there is room on a person for a mace or a cutlass, not both', addItem(pack, 'mace', 1) === 1 && addItem(pack, 'cutlass', 1) === 0, `mace in, then ${storageUsed(pack)}/${pack.capacity} used and no room for a cutlass`);
  }

  // Ranged weapons: a pistol looses a ball that flies to the first creature in its way.
  {
    const spent = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shot-spent').length;
    const shotsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shoot').length;
    const armed = (kind: typeof CRAB, gap: number) => {
      const d = duel(kind, gap);
      addItem(d.g.person.storage, 'pistol', 1);
      return d;
    };

    // Well out of a cutlass's reach, and of the boar's notice.
    const far = armed(BOAR, 13);
    run(far.g, 0.1, { turn: 0, attack: true });
    const inFlight = shotsIn(far.g).length;
    run(far.g, 0.4);
    check('a pistol ball flies to a boar 13 m off and wounds it', inFlight === 1 && shotsIn(far.g).length === 0 && hitsOf(far.g) === 1 && far.m.hp === BOAR.maxHp - 40 && far.m.state === 'chase', `${inFlight} ball in flight, then ${hitsOf(far.g)} hit; boar on ${far.m.hp}/${BOAR.maxHp} and gone to ${far.m.state}`);

    const fight = (gap: number) => {
      const d = armed(BOAR, gap);
      let t = 0;
      while (alive(d.m) && t < 20) { tick(d.g, { turn: 0, attack: true }, STEP); t += STEP; }
      return { t, shots: shotsOf(d.g), hp: d.g.person.health.hp };
    };
    const long = fight(14);
    const close = fight(3);
    check('two pistol balls kill a boar three seconds apart; up close it gets a blow in between them', long.shots === 2 && close.shots === 2 && long.t > 3 && close.hp < long.hp && long.hp <= 100, `from 14 m: ${long.shots} shots, ${long.t.toFixed(2)} s, player on ${long.hp}; from 3 m: ${close.shots} shots, ${close.t.toFixed(2)} s, player on ${close.hp}`);

    const pace = home();
    clearCreatures(pace);
    addItem(pace.person.storage, 'pistol', 1);
    run(pace, 6.5, { turn: 0, attack: true });
    check('a pistol takes three seconds to reload, and a ball that meets nothing is spent at 16 m', shotsOf(pace) === 3 && spent(pace) === 3, `${shotsOf(pace)} shots in 6.5 s, ${spent(pace)} spent`);

    const beyond = armed(CRAB, 17);
    run(beyond.g, 1, { turn: 0, attack: true, aim: -Math.PI / 2 });
    check('a creature beyond range is not hit', hitsOf(beyond.g) === 0 && spent(beyond.g) === 1, `crab 17 m off: ${hitsOf(beyond.g)} hits, ${spent(beyond.g)} ball spent short of it`);

    // Two crabs in a line: the ball stops in the first.
    const line = armed(CRAB, 5);
    line.g.creatureSpawns.push({ kind: 'crab', x: line.m.x, y: line.m.y - 3, respawn: 0 });
    const behind = viewOf(spawnCreature(line.g, line.g.creatureSpawns.length - 1));
    run(line.g, 0.5, { turn: 0, attack: true, aim: -Math.PI / 2 });
    check('a ball stops in the first creature it meets', !alive(line.m) && behind.hp === CRAB.maxHp && spent(line.g) === 0, `near crab ${alive(line.m) ? 'alive' : 'dead'}, the one behind on ${behind.hp}/${CRAB.maxHp}`);

    // A pistol is no club: something beside you, not in the line of fire, is untouched.
    const beside = armed(CRAB, 1.2);
    run(beside.g, 0.3, { turn: 0, attack: true, aim: 0 });
    check('a pistol only hurts what the ball hits', hitsOf(beside.g) === 0 && shotsOf(beside.g) === 1, `crab at arm's length, pistol fired past it: ${hitsOf(beside.g)} hits`);

    // With no aim given, the shooter turns to the nearest creature in range.
    const auto = armed(CRAB, 9);
    auto.g.person.heading = 1;
    run(auto.g, 0.5, { turn: 0, attack: true });
    check('an unaimed shot turns to the nearest creature in range', !alive(auto.m), `crab 9 m off, shooter facing away: ${alive(auto.m) ? 'missed' : 'killed'}`);

    // Online, a ball is drawn between the two latest pictures of it, and one just loosed never appears behind the muzzle.
    const net = armed(CRAB, 15);
    const cy = net.g.person.pos.y;
    run(net.g, 0.02, { turn: 0, attack: true, aim: -Math.PI / 2 });
    const a = seenOf(net.g, net.g.local);
    run(net.g, 0.05);
    const b = seenOf(net.g, net.g.local);
    const mid = shotsIn(between(a, b, 0.5, -0.025))[0];
    const fresh = shotsIn(between({ ...a, entities: [] }, a, 0, -0.05))[0];
    check('a ball in flight is drawn half-way between two snapshots, and never behind the muzzle', Math.abs(mid.y - (shotsIn(a)[0].y + shotsIn(b)[0].y) / 2) < 1e-9 && Math.abs(mid.age - (shotsIn(a)[0].age + shotsIn(b)[0].age) / 2) < 1e-9 && fresh.age >= 0 && cy - fresh.y >= 1.2 - 1e-9, `half-way: ${(cy - mid.y).toFixed(2)} m out (snapshots at ${(cy - shotsIn(a)[0].y).toFixed(2)} and ${(cy - shotsIn(b)[0].y).toFixed(2)}); newly loosed and wound back 50 ms: ${(cy - fresh.y).toFixed(2)} m out`);
  }

  // The other ranged weapons, each against a boar and each at what it is for.
  {
    const shotsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shoot').length;
    const fight = (weapon: 'musket' | 'blunderbuss' | 'bow' | 'pistol', gap: number) => {
      const d = duel(BOAR, gap);
      addItem(d.g.person.storage, weapon, 1);
      let t = 0;
      while (alive(d.m) && t < 30) { tick(d.g, { turn: 0, attack: true, aim: -Math.PI / 2 }, STEP); t += STEP; }
      return { t, shots: shotsOf(d.g), hits: hitsOf(d.g), hp: d.g.person.health.hp, dead: !alive(d.m) };
    };

    const musket = fight('musket', 28);
    const pistolFar = fight('pistol', 28);
    check('a musket fells a boar with one ball from 28 m, where a pistol cannot reach', musket.dead && musket.shots === 1 && musket.hp === 100 && !pistolFar.dead && pistolFar.hits === 0, `musket: ${musket.shots} shot, ${musket.t.toFixed(2)} s; pistol: ${pistolFar.shots} shots in ${pistolFar.t.toFixed(0)} s, ${pistolFar.hits} hits`);

    const reload = home();
    clearCreatures(reload);
    addItem(reload.person.storage, 'musket', 1);
    run(reload, 9, { turn: 0, attack: true });
    check('a musket takes five seconds to reload', shotsOf(reload) === 2, `${shotsOf(reload)} shots in 9 s`);

    // A blunderbuss: every pellet lands at arm's length, few at the end of its range.
    const volley = (gap: number) => {
      const d = duel(BOAR, gap);
      addItem(d.g.person.storage, 'blunderbuss', 1);
      run(d.g, 0.02, { turn: 0, attack: true, aim: -Math.PI / 2 });
      const loosed = shotsIn(d.g).length + hitsOf(d.g);
      run(d.g, 0.5);
      return { loosed, hits: hitsOf(d.g), dead: !alive(d.m) };
    };
    const near = volley(1.2);
    const mid = volley(5.5);
    check('a blunderbuss looses six pellets: all land and kill a boar at arm\'s length, fewer land at 5.5 m', near.loosed === 6 && near.dead && near.hits === 6 && mid.hits < 6 && !mid.dead, `at 1.2 m: ${near.hits} of ${near.loosed} hit, boar ${near.dead ? 'dead' : 'alive'}; at 5.5 m: ${mid.hits} of ${mid.loosed} hit`);

    // Its fan catches several creatures at once. Where pellets go is chance, so try it in twenty different worlds.
    {
      let several = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const g = soloGame(seed);
        g.maxEnemies = 0; g.ships = [g.player];
        clearCreatures(g);
        const c = g.person;
        addItem(c.storage, 'blunderbuss', 1);
        const crabs = [0, -1.4, 1.4].map((dx) => {
          g.creatureSpawns.push({ kind: 'crab', x: c.pos.x + dx, y: c.pos.y - 4.5 - CRAB.radius, respawn: 0 });
          return viewOf(spawnCreature(g, g.creatureSpawns.length - 1));
        });
        run(g, 0.5, { turn: 0, attack: true, aim: -Math.PI / 2 });
        if (crabs.filter((m) => m.hp < CRAB.maxHp || !alive(m)).length >= 2) several++;
      }
      check('a blunderbuss blast usually hurts more than one creature', several >= 15, `${several} of 20 blasts at three crabs standing abreast hit at least two`);
    }

    const bow = fight('bow', 18);
    const bowPace = home();
    clearCreatures(bowPace);
    addItem(bowPace.person.storage, 'bow', 1);
    run(bowPace, 4.1, { turn: 0, attack: true });
    check('a bow looses an arrow every 0.8 s and takes five to kill a boar', shotsOf(bowPace) === 6 && bow.dead && bow.hits === 5, `${shotsOf(bowPace)} arrows in 4.1 s; boar from 18 m: ${bow.hits} hits, ${bow.t.toFixed(2)} s, player on ${bow.hp}`);

    // Each of these is a whole armful.
    const fits = (a: 'musket' | 'blunderbuss' | 'bow' | 'pistol', b: 'cutlass' | 'pistol') => {
      const pack = createStorage(home().person.storage.capacity);
      return addItem(pack, a, 1) === 1 && addItem(pack, b, 1) === 1;
    };
    check('no ranged weapon can be carried with a second weapon', !fits('musket', 'cutlass') && !fits('blunderbuss', 'cutlass') && !fits('bow', 'cutlass') && !fits('pistol', 'cutlass') && !fits('bow', 'pistol'), 'musket 9, blunderbuss 8, bow 6, pistol 6, cutlass 6, in a pack of 10');
  }

  // The crab dropped something, and walking onto it picks it up.
  {
    const g = blade.g;
    const c = g.person;
    const dropped = drops(g).reduce((n, d) => n + d.qty, 0);
    const meat = drops(g).filter((d) => d.item === 'crabmeat').reduce((n, d) => n + d.qty, 0);
    let t = 0;
    while (drops(g).length && t < 10) {
      const d = drops(g)[0];
      tick(g, { turn: 0, moveX: d.x - c.pos.x, moveY: d.y - c.pos.y }, STEP);
      t += STEP;
    }
    check('a dead creature drops loot the player can pick up on foot', meat >= 1 && drops(g).length === 0 && (c.storage.items.crabmeat ?? 0) === meat && c.storage.items.cutlass === 1, `dropped ${dropped} item(s); pack now holds ${storageUsed(c.storage)}/${c.storage.capacity}`);

    // Carry it down the pier and aboard: the loot goes into the hold, the sword stays on you.
    // Step onto the line of the pier first: the loot may have lain to one side of it, and a
    // straight line from there to the far end goes through the water on the wrong side.
    t = 0;
    while (availableAction(c, g.player) !== 'board' && t < 40) {
      tick(g, { turn: 0, moveX: (HOME.pier.x1 - c.pos.x) * 20, moveY: HOME.pier.y1 - c.pos.y }, STEP);
      t += STEP;
    }
    interact(g, g.local);
    check('boarding stows loot in the hold but keeps the weapon', isAtHelm(c) && (g.player.storage.items.crabmeat ?? 0) === meat && !c.storage.items.crabmeat && c.storage.items.cutlass === 1, `hold ${storageUsed(g.player.storage)}, pack ${storageUsed(c.storage)}`);
  }

  // Swinging at nothing, or with your back turned, hits nothing; aim assist turns you to a near target.
  {
    const d = duel(CRAB, 6);
    run(d.g, 0.1, { turn: 0, attack: true });
    const missed = hitsOf(d.g) === 0;
    const e = duel(CRAB);
    e.g.person.heading = Math.PI / 2; // back turned
    run(e.g, 0.1, { turn: 0, attack: true });
    check('swings only hit what is in reach; a near target is faced automatically', missed && hitsOf(e.g) === 1, `out of reach: ${hitsOf(d.g)} hits; back turned but adjacent: ${hitsOf(e.g)} hit`);
  }

  // With an aim given, the punch goes where it was aimed: no auto-facing.
  {
    const away = duel(CRAB);
    run(away.g, 0.1, { turn: 0, attack: true, aim: Math.PI / 2 });
    const at = duel(CRAB);
    at.g.person.heading = Math.PI / 2;
    run(at.g, 0.1, { turn: 0, attack: true, aim: -Math.PI / 2 });
    // Walking the other way mid-swing does not turn them round.
    const back = duel(CRAB);
    run(back.g, 0.2, { turn: 0, attack: true, aim: -Math.PI / 2, moveX: 0, moveY: 1 });
    check('an aimed swing goes where it is aimed and turns the character', hitsOf(away.g) === 0 && Math.abs(away.g.person.heading - Math.PI / 2) < 1e-9 && hitsOf(at.g) === 1 && Math.abs(back.g.person.heading + Math.PI / 2) < 1e-9, `aimed away: ${hitsOf(away.g)} hits; aimed at it: ${hitsOf(at.g)} hit; facing held while backing off`);
  }

  // Stand still next to a boar: it winds up, hits, and eventually kills. Death drops the pack and sends you home.
  {
    const d = duel(BOAR);
    const c = d.g.person;
    addItem(c.storage, 'tusk', 2);
    earn(d.g.local, 250);
    c.pos.x += 20; d.m.x += 20; d.m.homeX += 20; // fight away from the spawn point so the respawn is visible
    const where = { x: c.pos.x, y: c.pos.y };
    let firstHit = -1, t = 0;
    while (!d.g.events.some((e) => e.type === 'player-die') && t < 60) {
      tick(d.g, { turn: 0 }, STEP);
      t += STEP;
      if (firstHit < 0 && c.health.hp < def(c, 'health').max) firstHit = t;
    }
    const hits = d.g.events.filter((e) => e.type === 'player-hit').length;
    const dropped = drops(d.g).filter((x) => x.item === 'tusk').reduce((n, x) => n + x.qty, 0);
    const dropNear = drops(d.g).every((x) => Math.hypot(x.x - where.x, x.y - where.y) < 12);
    check('dying on foot loses all your gold', d.g.local.gold === 0, `${d.g.local.gold} gold left of 250`);
    check('a creature telegraphs, then hurts', firstHit > BOAR.windup - 0.05 && firstHit < 2, `first blow landed after ${firstHit.toFixed(2)} s`);
    check('dying drops what you carry and returns you home at full health', hits === Math.ceil(100 / BOAR.damage) && dropped === 2 && dropNear && storageUsed(c.storage) === 0 && c.health.hp === def(c, 'health').max && Math.hypot(c.pos.x - HOME.spawn.x, c.pos.y - HOME.spawn.y) < 0.01, `killed by ${hits} blows in ${t.toFixed(0)} s; ${dropped} tusks left where they fell`);
  }

  // Step back during the wind-up and the blow misses.
  {
    const d = duel(CRAB);
    const c = d.g.person;
    let t = 0;
    while (d.m.state !== 'windup' && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; }
    run(d.g, CRAB.windup + 0.2, { turn: 0, moveX: 0, moveY: 1 });
    check('backing off during the wind-up dodges the blow', d.m.state !== 'windup' && c.health.hp === def(c, 'health').max, `hp ${c.health.hp} after the crab struck at air`);
  }

  // Creatures will not follow into the water, and a hurt player recovers once left alone.
  {
    const d = duel(BOAR);
    const c = d.g.person;
    run(d.g, 2.5);
    const hurtTo = c.health.hp;
    // Run for the sea (due south, past the pier) and float there.
    let t = 0, wetCreature = 0;
    while (t < 40) {
      tick(d.g, { turn: 0, moveX: 0.3, moveY: isSwimming(c) && distanceToNearestShoreline(c.pos.x, c.pos.y) >= 12 ? 0 : 1 }, STEP);
      if (distanceToNearestShoreline(d.m.x, d.m.y) >= 0) wetCreature++;
      t += STEP;
    }
    check('creatures do not follow into the sea, and health comes back', isSwimming(c) && wetCreature === 0 && hurtTo < def(c, 'health').max && c.health.hp === def(c, 'health').max && d.m.state === 'idle', `hurt to ${hurtTo}, back to ${c.health.hp} after swimming off; boar went ${d.m.state}`);
  }

  // A killed creature comes back, but not while you are standing on its spot.
  {
    const d = duel(CRAB);
    addItem(d.g.person.storage, 'cutlass', 1);
    run(d.g, 1, { turn: 0, attack: true });
    run(d.g, 60);
    const whileNear = creaturesOf(d.g).length;
    d.g.person.pos.x += 60;
    run(d.g, 8);
    check('creatures respawn once the player has moved away', whileNear === 0 && creaturesOf(d.g).length === 1, `${whileNear} while camping the spot, ${creaturesOf(d.g).length} after leaving`);
  }
}

// --- Harbour -----------------------------------------------------------------------
{
  const H = HOME.harbor;
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  /** A game with the player at the helm in open water just off the end of the harbour pier. */
  const approach = (kind: KindId = 'brig', dist = 30) => {
    const g = soloGame(1, { x: H.pier.x1 + dist, y: H.pier.y1 - 10 }, kind);
    g.maxEnemies = 0; g.ships = [g.player];
    g.player.sails.notch = 0;
    return g;
  };
  /** Tie a dummy ship up in a berth. */
  const fill = (g: Game, berth: number) => {
    const s = shipAt(g, 0, 0, 'sloop');
    moor(s, H, berth, true);
    return s;
  };

  // A new game starts with the ship tied up, and a moored ship goes nowhere.
  {
    const g = soloGame();
    const p = g.player;
    const at = { x: p.pos.x, y: p.pos.y };
    p.sails.notch = 3;
    run(g, 10);
    check('the ship starts moored in the home harbour and stays put', p.mooring?.berth === 0 && Math.hypot(p.pos.x - at.x, p.pos.y - at.y) < 1e-6 && freeBerths(g, H) === H.berths.length - 1, `moved ${Math.hypot(p.pos.x - at.x, p.pos.y - at.y).toFixed(2)} m under full sail; ${freeBerths(g, H)} of ${H.berths.length} berths free`);
  }

  // Out at sea, holding F is still the jump overboard.
  {
    const g = soloGame(1, SPAWN);
    check('away from a harbour, holding F jumps overboard', dockCheck(g, g.player) === null && holdAction(g, g.local) === 'overboard', `hold action: ${holdAction(g, g.local)}`);
  }

  // Close in, hold F: the ship is hauled into the nearest berth that fits and held there.
  {
    const far = approach('brig', DOCK_RANGE + 10);
    const g = approach();
    const offered = holdAction(g, g.local);
    holdInteract(g, g.local);
    run(g, DOCK_TIME + 0.5);
    const p = g.player;
    const pose = berthPose(H.berths[p.mooring?.berth ?? 0], def(p, 'hull'));
    const off = Math.hypot(p.pos.x - pose.x, p.pos.y - pose.y);
    check('a ship in range docks with a hold of F and ends up lying in a berth', holdAction(far, far.local) === 'overboard' && offered === 'dock' && p.mooring?.berth === 2 && p.mooring.t === 1 && off < 1e-6 && isAtHelm(g.person) && g.events.some((e) => e.type === 'docked'), `offered ${offered}; berth ${p.mooring?.berth}, ${off.toFixed(2)} m from its place; out of range offers ${holdAction(far, far.local)}`);

    // Cast off and sail away; the berth is free again.
    const before = freeBerths(g, H);
    const second = holdAction(g, g.local);
    holdInteract(g, g.local);
    p.sails.notch = 3;
    run(g, 10);
    const gone = Math.hypot(p.pos.x - pose.x, p.pos.y - pose.y);
    check('holding F again casts off and frees the berth', second === 'cast-off' && !p.mooring && gone > 40 && freeBerths(g, H) === before + 1, `sailed ${gone.toFixed(0)} m in 10 s; ${before} then ${freeBerths(g, H)} berths free`);
  }

  // Only a berth long enough will do.
  {
    const sloop = approach('sloop');
    const galleon = approach('galleon');
    const gCheck = dockCheck(galleon, galleon.player);
    holdInteract(galleon, galleon.local);
    holdInteract(sloop, sloop.local);
    const brig = approach();
    fill(brig, 0); fill(brig, 2); // both long berths taken, short ones free
    const bCheck = dockCheck(brig, brig.player);
    const sloop2 = approach('sloop');
    fill(sloop2, 0); fill(sloop2, 2);
    check('a ship docks only if a free berth is long enough for it', sloop.player.mooring !== undefined && gCheck?.refusal === 'too-big' && !galleon.player.mooring && isAboard(galleon.person) && galleon.events.some((e) => e.type === 'dock-refused') && bCheck?.refusal === 'too-big' && dockCheck(sloop2, sloop2.player)?.refusal === null, `sloop docks; galleon: ${gCheck?.refusal}; brig with only short berths free: ${bCheck?.refusal}; sloop there: ok`);
  }

  // Berths are limited: when all are taken nobody else gets in, until one is vacated.
  {
    const g = approach('sloop');
    const hulks = H.berths.map((_, i) => fill(g, i));
    const full = dockCheck(g, g.player);
    const offered = holdAction(g, g.local);
    holdInteract(g, g.local);
    const refused = !g.player.mooring;
    hulks[3].hull.sinking = 0.1; // one of them goes down at its berth
    const after = dockCheck(g, g.player);
    check('a full harbour turns ships away until a berth is vacated', full?.refusal === 'full' && offered === 'refused' && refused && freeBerths(g, H) === 1 && after?.berth === 3, `all ${H.berths.length} taken: ${full?.refusal}; after one sinks: berth ${after?.berth} offered`);
  }
}

// --- Construction ------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  /** A home game with the player at the helm of the moored ship. */
  const fresh = () => {
    const g = soloGame();
    g.maxEnemies = 0; g.ships = [g.player];
    standAtHelm(g.person, g.player);
    return g;
  };
  const count = (g: Game, item: 'timber' | 'iron') => g.player.storage.items[item] ?? 0;
  const isl = HOME.middle;
  const east = firstPointWithin(isl.x + 2000, isl.y, Math.PI, 5); // just off the east shore
  /** Move the player's ship to lie stopped off the east shore. */
  const shipEast = (g: Game) => {
    castOff(g.player);
    g.player.pos.x = east.x + 45; g.player.pos.y = east.y + 40; g.player.motion.vx = g.player.motion.vy = 0; g.player.sails.notch = 0; g.player.sails.set = 0;
  };

  // Where things may go.
  {
    const g = fresh();
    const land = checkPlacement(g, 'chest', 340.3, 459.6);
    const sea = checkPlacement(g, 'chest', 420, 560);
    placeGhost(g, 'chest', 340, 460);
    const taken = checkPlacement(g, 'chest', 340.4, 460.2);
    const shore = checkPlacement(g, 'harbor-small', east.x, east.y);
    const inland = checkPlacement(g, 'harbor-small', isl.x, isl.y);
    const crowded = checkPlacement(g, 'harbor-small', HOME.pier.x0 + 30, HOME.pier.y0);
    check('chests go on a land grid, harbours on a clear shoreline', land.ok && land.x === 340 && land.y === 460 && !sea.ok && !taken.ok && shore.ok && Math.abs(shore.rot) < 0.5 && !inland.ok && !crowded.ok, `sea: "${sea.reason}"; occupied: "${taken.reason}"; inland harbour: "${inland.reason}"; beside home harbour: "${crowded.reason}"`);
  }

  // A person sets things out where they stand, not from across the island.
  {
    const g = fresh();
    const c = g.person;
    putAshore(c, HOME.spawn.x, HOME.spawn.y, HOME.spawn.facing);
    const near = checkPlacement(g, 'chest', c.pos.x - 3, c.pos.y - 3, c.pos);
    const far = checkPlacement(g, 'chest', c.pos.x - 3, c.pos.y - 12, c.pos);
    const before = buildingsOf(g).length;
    applyCommand(g, g.local, { c: 'place', kind: 'chest', x: c.pos.x - 3, y: c.pos.y - 12 });
    const refused = buildingsOf(g).length === before;
    applyCommand(g, g.local, { c: 'place', kind: 'chest', x: c.pos.x - 3, y: c.pos.y - 3 });
    // The home pier's own shore is spoken for, so try the harbour's reach on the east shore: from here it is far off.
    const harbour = checkPlacement(g, 'harbor-small', east.x, east.y, c.pos);
    const onTheSpot = checkPlacement(g, 'harbor-small', east.x, east.y, { x: east.x - 3, y: east.y });
    check('a building can only be set out within reach of whoever places it', near.ok && !far.ok && far.reason === 'Too far away' && refused && buildingsOf(g).length === before + 1 && !harbour.ok && onTheSpot.ok, `${BUILD_REACH} m reach: chest 4 m off ${near.ok ? 'allowed' : 'refused'}, 12 m off "${far.reason}"; harbour across the island "${harbour.reason}", from its own shore ${onTheSpot.ok ? 'allowed' : 'refused'}`);
  }

  // Placing is free and leaves a ghost; the moored ship's crew builds it from the hold.
  {
    const g = fresh();
    const s = placeGhost(g, 'chest', 340, 460)!;
    const atPlace = { timber: count(g, 'timber'), built: s.built };
    run(g, 2);
    check('a ghost costs nothing to place and is built from the ship\'s hold', atPlace.timber === 24 && !atPlace.built && s.built && count(g, 'timber') === 22 && s.storage?.capacity === 200 && g.events.some((e) => e.type === 'built'), `timber 24 at placing, ${count(g, 'timber')} once built`);

    // Out of the ship's reach nothing happens, however long you wait.
    const far = placeGhost(g, 'chest', isl.x, isl.y - 100)!;
    run(g, 20);
    check('a ghost beyond the ship\'s reach waits', !far.built && jobProgress(far) === 0 && count(g, 'timber') === 22 && supplier(g, far) === null, `${Math.hypot(g.player.pos.x - far.x, g.player.pos.y - far.y).toFixed(0)} m from the ship (reach ${SUPPLY_RANGE} m)`);
  }

  // No material, no building; it resumes when the hold has some.
  {
    const g = fresh();
    g.player.storage.items = {};
    const s = placeGhost(g, 'chest', 340, 460)!;
    run(g, 5);
    const stalled = !s.built && s.missing === 'timber';
    addItem(g.player.storage, 'timber', 1);
    run(g, 2);
    const half = jobProgress(s);
    addItem(g.player.storage, 'timber', 1);
    run(g, 2);
    check('building waits for missing materials and resumes', stalled && half === 0.5 && s.built, `stalled on ${stalled ? 'timber' : '?'}, half built with one crate, finished with two`);
  }

  // A ship under way does not supply.
  {
    const g = fresh();
    castOff(g.player);
    g.player.sails.notch = 1;
    run(g, 3);
    const s = placeGhost(g, 'chest', 340, 460)!;
    run(g, 2);
    check('a ship under way does not supply', !s.built && count(g, 'timber') === 24, `moving at ${speed(g.player.motion).toFixed(1)} m/s, ${Math.hypot(g.player.pos.x - s.x, g.player.pos.y - s.y).toFixed(0)} m away`);
  }

  // Build a harbour somewhere new, dock at it, improve it, then take it down.
  {
    const g = fresh();
    const s = placeGhost(g, 'harbor-small', east.x, east.y)!;
    run(g, 10);
    const waited = !s.built;
    shipEast(g);
    run(g, 5);
    const h = getHarbor(g.harbors, s.id);
    const afterBuild = { timber: count(g, 'timber'), iron: count(g, 'iron') };
    check('a harbour is built once the ship lies off the site', waited && s.built && !!h && h.berths.length === 2 && g.harbors.length === 2 && afterBuild.timber === 16 && afterBuild.iron === 6, `hold after: ${afterBuild.timber} timber, ${afterBuild.iron} iron; ${g.harbors.length} harbours in the world`);

    const offer = dockCheck(g, g.player);
    holdInteract(g, g.local);
    run(g, DOCK_TIME + 0.5);
    const berth = g.player.mooring?.berth;
    const lying = { x: g.player.pos.x, y: g.player.pos.y };
    check('ships can dock at a player-built harbour', offer?.harbor.id === s.id && g.player.mooring?.harbor === s.id && g.player.mooring.t === 1, `docked in berth ${berth} of ${h?.name}`);

    // Improve it: costs the difference, and the moored ship stays where she is.
    const why = markUpgrade(s);
    run(g, 8);
    const big = getHarbor(g.harbors, s.id);
    check('upgrading costs the difference and keeps moored ships in place', why === '' && s.kind === 'harbor-large' && s.upgrade === null && big?.berths.length === 4 && count(g, 'timber') === 4 && count(g, 'iron') === 2 && g.player.mooring?.berth === berth && Math.hypot(g.player.pos.x - lying.x, g.player.pos.y - lying.y) < 1e-6 && upgradeBlock(s) !== '', `now a ${kindDef(s.kind).name} with ${big?.berths.length} berths; hold ${count(g, 'timber')} timber, ${count(g, 'iron')} iron`);

    // Take it down: not while a ship is moored; afterwards the materials come back.
    const refused = markDemolish(g, s);
    castOff(g.player);
    const allowed = markDemolish(g, s);
    run(g, 1);
    check('removing a building returns its materials, but not from under a moored ship', refused !== '' && allowed === '' && !buildingsOf(g).includes(s) && g.harbors.length === 1 && getHarbor(g.harbors, s.id) === undefined && count(g, 'timber') === 24 && count(g, 'iron') === 8, `first try: "${refused}"; then removed, hold back to ${count(g, 'timber')} timber, ${count(g, 'iron')} iron`);
  }

  // Cancelling a half-supplied ghost gives back what was delivered.
  {
    const g = fresh();
    shipEast(g);
    const s = placeGhost(g, 'harbor-small', east.x, east.y)!;
    run(g, 1.2);
    const part = jobProgress(s);
    const inHold = count(g, 'timber') + count(g, 'iron');
    cancelJob(g, s);
    check('cancelling a ghost returns what was delivered', part > 0 && part < 1 && inHold < 32 && !buildingsOf(g).includes(s) && count(g, 'timber') === 24 && count(g, 'iron') === 8, `${Math.round(part * 100)}% supplied when cancelled; hold restored`);
    const g2 = soloGame();
    check('a new game starts with only the home harbour', g2.harbors.length === 1 && buildingsOf(g2).length === 1 && buildingsOf(g2)[0].fixed === true && demolishBlock(g2, buildingsOf(g2)[0]) !== '', `${g2.harbors.length} harbour`);
  }
}

// --- Storehouses -------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const hold = g.player.storage;
  const isl = HOME.middle;

  // Built like anything else, from the moored ship.
  const house = placeGhost(g, 'storehouse', 350, 440)!;
  const plannedSupplies = sources(g, { x: isl.x, y: isl.y - 100 }).length;
  run(g, 6);
  check('a storehouse is built from the ship and starts empty', house.built && house.storage?.capacity === 2500 && storageUsed(house.storage) === 0 && plannedSupplies === 0 && (hold.items.timber ?? 0) === 14, `capacity ${house.storage?.capacity}; hold left with ${hold.items.timber} timber, ${hold.items.iron} iron`);

  // With the ship lying in its area, the storehouse trades with the hold; otherwise with the pack.
  const other = counterpart(g, house, g.local);
  for (const st of storageStacks(hold)) transfer(hold, house.storage!, st.id, st.qty);
  const stored = { timber: house.storage!.items.timber ?? 0, iron: house.storage!.items.iron ?? 0 };
  check('a storehouse unloads a ship lying anywhere in its area', other.storage === hold && storageUsed(hold) === 0 && stored.timber === 14 && stored.iron === 6, `took ${stored.timber} timber and ${stored.iron} iron from a ship ${Math.hypot(g.player.pos.x - house.x, g.player.pos.y - house.y).toFixed(0)} m away`);

  // It supplies sites the ship could never reach, with the hold empty.
  const far = placeGhost(g, 'chest', isl.x, isl.y - 100)!;
  const dist = Math.hypot(far.x - house.x, far.y - house.y);
  run(g, 2);
  check('a storehouse supplies building sites across the island', far.built && supplier(g, far) === null && (house.storage!.items.timber ?? 0) === 12 && dist > SUPPLY_RANGE, `chest built ${dist.toFixed(0)} m from the storehouse and ${Math.hypot(g.player.pos.x - far.x, g.player.pos.y - far.y).toFixed(0)} m from the ship`);

  // But its reach is a distance, not "the island".
  const edge = sources(g, { x: house.x + STOREHOUSE_RANGE - 1, y: house.y }).length;
  const beyond = sources(g, { x: house.x + STOREHOUSE_RANGE + SUPPLY_RANGE + 200, y: house.y }).length;
  check('a storehouse reaches a fixed distance', edge >= 1 && beyond === 0, `reach ${STOREHOUSE_RANGE} m`);

  // Improving it holds more and keeps what it held; it can pay for that out of its own stock.
  house.storage!.items.timber = 40; house.storage!.items.iron = 14;
  markUpgrade(house);
  run(g, 8);
  const second = { kind: house.kind, cap: house.storage!.capacity, timber: house.storage!.items.timber };
  markUpgrade(house);
  run(g, 20);
  check('each upgrade holds more and keeps the contents', second.kind === 'storehouse-2' && second.cap === 8000 && second.timber === 26 && house.kind === 'storehouse-3' && house.storage!.capacity === 25000 && storageUsed(house.storage!) === 0 && upgradeBlock(house) !== '', `2500 → ${second.cap} → ${house.storage!.capacity}; timber 40 → ${second.timber} → ${house.storage!.items.timber ?? 0}`);

  // Opening it: only when standing at it, and with the pack when no ship lies in reach.
  const c = g.person;
  const away = nearContainer(g, g.local);
  c.pos.x = house.x; c.pos.y = house.y + 5;
  const at = nearContainer(g, g.local);
  standAtHelm(g.person, g.player);
  castOff(g.player); g.player.sails.notch = 3;
  run(g, 3);
  g.person.place = { at: 'ashore' };
  check('a container opens only when you stand at it, and trades with your pack when no ship is stopped in reach', away === null && at === house && counterpart(g, house, g.local).storage === c.storage, `counterpart with the ship under way: ${counterpart(g, house, g.local).name}`);
}

// --- Inspecting things --------------------------------------------------------------
{
  const g = soloGame();
  const c = g.person;
  const m = creaturesOf(g)[0];
  const enemy = g.ships.find((s) => s.owner === undefined)!;
  dropItems(g, c.pos.x + 3, c.pos.y - 3, 'tusk', 1, 0);
  const d = drops(g)[drops(g).length - 1];
  const chest = placeGhost(g, 'chest', 340, 460)!;
  const home = buildingsOf(g)[0];

  // One call finds whatever is at a point, whatever kind it is.
  const picks = [pickAt(g, m.x, m.y), pickAt(g, d.x, d.y), pickAt(g, enemy.pos.x, enemy.pos.y), pickAt(g, g.player.pos.x, g.player.pos.y), pickAt(g, chest.x, chest.y), pickAt(g, HOME.pier.x1, HOME.pier.y1 - 2), pickAt(g, c.pos.x - 20, c.pos.y - 20)];
  const kinds = picks.map((r) => r?.kind ?? 'nothing').join(', ');
  check('a click finds creatures, loot, ships, buildings and the home harbour alike', kinds === 'creature, drop, ship, ship, building, building, nothing' && picks[0]?.id === m.id && picks[3]?.id === g.player.id && picks[5]?.id === home.id, kinds);

  // Every kind describes itself in the same shape, with its distance.
  const all = picks.slice(0, 6).map((r) => inspect(g, r!, g.local)!);
  const titled = all.every((v) => v.info.title.length > 0 && v.info.r > 0 && v.info.lines.some((l) => l.t === 'text' && l.left === 'Distance'));
  const enemyInfo = inspect(g, { kind: 'ship', id: enemy.id }, g.local)!;
  const hidden = enemyInfo.info.lines.some((l) => l.t === 'text' && l.left.startsWith('Cargo unknown'));
  check('everything describes itself the same way, and strangers keep their secrets', titled && hidden && all[0].info.title === m.kind.name && all[5].info.title === 'Home Harbour', all.map((v) => v.info.title).join(' | '));

  // Actions are offered as data and carried out by id.
  const ghostActs = inspect(g, picks[4]!, g.local)!.actions.map((a) => a.id).join(',');
  const homeActs = inspect(g, picks[5]!, g.local)!.actions;
  const result = act(g, picks[4]!, 'cancel', g.local);
  const gone = inspect(g, picks[4]!, g.local) === null && !buildingsOf(g).includes(chest);
  const refused = act(g, picks[5]!, 'remove', g.local);
  check('actions come as data and are carried out by id; ones not on offer do nothing', ghostActs === 'cancel' && result.deselect === true && gone && homeActs.some((a) => a.id === 'remove' && !a.enabled) && refused.deselect === undefined && buildingsOf(g).includes(home) && !home.demolish, `ghost offers: ${ghostActs}; home harbour: "${homeActs.find((a) => a.id === 'remove')?.label}"`);

  // A storehouse offers to open only when you stand at it, and opening is handed back to the client.
  const house = placeGhost(g, 'storehouse', 350, 440)!;
  for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const ref = { kind: 'building' as const, id: house.id };
  const farOpen = inspect(g, ref, g.local)!.actions.find((a) => a.id === 'open');
  c.pos.x = house.x; c.pos.y = house.y + 5;
  const nearOpen = inspect(g, ref, g.local)!.actions.find((a) => a.id === 'open');
  check('what is on offer depends on where you stand', farOpen?.enabled === false && nearOpen?.enabled === true && act(g, ref, 'open', g.local).open === house && inspect(g, ref, g.local)!.actions.some((a) => a.id === 'upgrade' && !!a.note), `far: "${farOpen?.label}"; near: "${nearOpen?.label}"`);
}

// --- Starting at home ----------------------------------------------------------------
{
  const g = soloGame();
  g.maxEnemies = 0;
  g.ships = [g.player];
 
  const ship = g.player;
  const c = g.person;
  const berth = { x: ship.pos.x, y: ship.pos.y };
  check('starts on the home beach, off the ship', !isAboard(c) && !isAtHelm(c) && distanceToNearestShoreline(c.pos.x, c.pos.y) < 0, `${Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y).toFixed(0)} m from the ship`);

  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const drift = Math.hypot(ship.pos.x - berth.x, ship.pos.y - berth.y);
  check('ship stays in its berth', drift < 0.5 && !ship.hull.aground, `drifted ${drift.toFixed(2)} m`);

  // Walk down the pier: dry all the way, and able to board from it.
  let wet = 0, t = 0;
  while (availableAction(c, ship) !== 'board' && t < 30) {
    tick(g, { turn: 0, moveX: HOME.pier.x1 - c.pos.x, moveY: HOME.pier.y1 - c.pos.y }, STEP);
    if (isSwimming(c)) wet++;
    t += STEP;
  }
  const onPier = distanceToNearestShoreline(c.pos.x, c.pos.y) >= 0 && onLand(g, c.pos.x, c.pos.y);
  check('can walk down the pier without getting wet', wet === 0 && t < 30, `reached boarding range in ${t.toFixed(1)} s`);
  const boarded = interact(g, g.local);
  check('boards from the pier and takes the helm', onPier && boarded === 'board' && isAtHelm(c), `action ${boarded}`);

  // Jumping from the helm should land on the pier, not in the water on the far side.
  goOverboard(c, ship, g);
  check('going overboard at the berth steps onto the pier', !isSwimming(c) && onLand(g, c.pos.x, c.pos.y), isSwimming(c) ? 'landed in the water' : 'landed dry');

  // Sail out, come back and ram the pier side-on: the ship must not pass through it.
  interact(g, g.local);
  ship.pos.x = HOME.pier.x1 + 60; ship.pos.y = HOME.pier.y1 - 20; ship.heading = Math.PI; ship.sails.notch = 3;
  let minGap = 99;
  for (let i = 0; i < 30 / STEP; i++) {
    sail(ship, 0, STEP);
    collideShip(ship, HOME_ONLY, STEP);
    minGap = Math.min(minGap, Math.abs(ship.pos.x - HOME.pier.x1));
  }
  check('ships cannot sail through the pier', ship.pos.x > HOME.pier.x1 && minGap > HOME.pier.width / 2, `stopped ${minGap.toFixed(1)} m from its centreline`);
}

// --- More than one ship ----------------------------------------------------------------
{
  // Out at sea, at the helm of a brig; a sloop of hers lies stopped a little way off.
  const g = soloGame(1, { x: HOME.pier.x1 + 600, y: HOME.pier.y1 + 900 });
  const me = g.local;
  const c = g.person;
  const brig = g.player;
  addItem(brig.storage, 'timber', 5);
  const sloop = addShip(g, me, 'sloop');
  const atHome = sloop.mooring?.harbor === HOME.harbor.id;
  check('another ship arrives at home: hers, empty, and not the one she sails', fleet(g, me).length === 2 && sloop.owner === me.id && storageUsed(sloop.storage) === 0 && atHome && me.ship === brig, `${fleet(g, me).map((s) => kindDef(s.kind).name).join(' and ')}; the sloop is ${atHome ? 'in a home berth' : 'not berthed'}`);

  castOff(sloop);
  sloop.pos.x = brig.pos.x + 80; sloop.pos.y = brig.pos.y; sloop.heading = 0;
  addItem(sloop.storage, 'rum', 2);
  const beside = (s: typeof brig) => { c.pos.x = s.pos.x - Math.sin(s.heading) * (def(s, 'hull').beam / 2 + 1); c.pos.y = s.pos.y + Math.cos(s.heading) * (def(s, 'hull').beam / 2 + 1); };
  const run = (seconds: number, turn = 0) => { for (let i = 0; i < seconds / STEP; i++) tick(g, { turn }, STEP); };

  // Left alone, the sloop goes nowhere, and the world does not mistake her for an enemy.
  brig.sails.notch = 3;
  const sloopAt = { x: sloop.pos.x, y: sloop.pos.y };
  run(30);
  const strangers = g.ships.filter((s) => s.owner === undefined).length;
  check('a ship with nobody aboard lies where she was left', Math.hypot(sloop.pos.x - sloopAt.x, sloop.pos.y - sloopAt.y) < 1 && speed(brig.motion) > 3 && strangers === g.maxEnemies, `the sloop moved ${Math.hypot(sloop.pos.x - sloopAt.x, sloop.pos.y - sloopAt.y).toFixed(2)} m while the brig made ${speed(brig.motion).toFixed(1)} m/s; ${strangers} enemy ships`);

  // Over the side, across to the sloop, and up: now the sloop answers the helm and the brig is the one left.
  interact(g, g.local);
  goOverboard(c, brig, g);
  beside(g.ships.find((s) => s.owner === undefined)!);
  const stranger = action(g, g.local);
  beside(sloop);
  const offered = action(g, g.local);
  interact(g, g.local);
  const took = me.ship === sloop && g.player === sloop && isAboard(c) && isAtHelm(c);
  sloop.sails.notch = 3;
  run(15, 1);
  const brigAt = { x: brig.pos.x, y: brig.pos.y };
  const h0 = sloop.heading;
  run(10, 1);
  check('she can board any ship of hers, and the one she boards is the one she sails', stranger === null && offered === 'board' && took && speed(sloop.motion) > 3 && sloop.heading !== h0 && speed(brig.motion) < 0.2 && Math.hypot(brig.pos.x - brigAt.x, brig.pos.y - brigAt.y) < 1, `beside a stranger: ${stranger}; beside her sloop: ${offered}; sloop at ${speed(sloop.motion).toFixed(1)} m/s, brig at ${speed(brig.motion).toFixed(2)} m/s`);

  // She is told what is in every hold of hers, and each ship says whose it is.
  const sent = seenOf(g, me);
  const seenWorld = decode(sent);
  const seen = seenBy(seenWorld, playerById(seenWorld, me.id)!);
  const far = inspect(g, { kind: 'ship', id: brig.id }, g.local)!;
  check('both ships are hers on the wire and in the detail view, cargo and all', seen.local.ship.id === sloop.id && seen.ships.filter((s) => s.owner === me.id).length === 2 && seen.ships.find((s) => s.id === brig.id)!.storage.items.timber === 5 && seen.player.storage.items.rum === 2 && far.info.title.startsWith('Your ship') && far.info.lines.some((l) => l.t === 'text' && l.left === 'Timber') && far.info.lines.some((l) => l.t === 'text' && l.right === 'Nobody aboard'), `${far.info.title}; brig's timber as seen over the wire: ${seen.ships.find((s) => s.id === brig.id)!.storage.items.timber}`);

  // Losing the ship she is not aboard leaves her where she is. Losing the one under her puts her on the beach.
  earn(me, 250);
  brig.hull.sinking = 1e-6;
  run(SINK_TIME + 1);
  const goldKept = me.gold;
  const brigHome = brig.hull.sinking === 0 && brig.health.hp === def(brig, 'health').max && Math.hypot(brig.pos.x - HOME.pier.x1, brig.pos.y - HOME.pier.y1) < 400;
  const stillSailing = isAboard(c) && me.ship === sloop && sloop.hull.sinking === 0;
  sloop.hull.sinking = 1e-6;
  run(SINK_TIME + 1);
  check('losing a ship with nobody aboard costs no gold; going down with one loses all of it', goldKept === 250 && me.gold === 0, `${goldKept} gold after the brig sank empty, ${me.gold} after the sloop sank under her`);
  check('a sunk ship comes back at home whether or not she was aboard', brigHome && stillSailing && !isAboard(c) && onLand(g, c.pos.x, c.pos.y) && sloop.hull.sinking === 0 && fleet(g, me).length === 2, `brig back at home: ${brigHome}; she sailed on in the sloop: ${stillSailing}; then ashore: ${!isAboard(c)}`);
}

// --- Grenades --------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const count = (g: Game, type: string) => g.events.filter((e) => e.type === type).length;
  /** The player walking the deck of their ship, stopped in open water, with a motionless hulk 16 m off the beam. */
  const atSea = () => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 0;
    stow(g.player.sails); drive(g.player.motion, 0, 0);
    standOnDeck(g.person, g.player, helmPosition(g.player).x, 0);
    const hulk = shipAt(g, g.player.pos.x + 16, g.player.pos.y, 'brig', 99);
    hulk.sails.notch = 0;
    run(g, STEP);
    return { g, hulk, me: g.local, c: g.person };
  };

  // Onto a deck: it goes off and the ship is hurt. Into the sea beside her: nothing, however close.
  const deck = atSea();
  const had = deck.c.storage.items.grenade;
  const threw = throwGrenade(deck.g, deck.me, deck.hulk.pos.x, deck.hulk.pos.y);
  const again = throwGrenade(deck.g, deck.me, deck.hulk.pos.x, deck.hulk.pos.y);
  const inAir = grenadesIn(deck.g).length;
  run(deck.g, 1);
  check('everyone starts with a few grenades, and a throw uses one', had === STARTING_GRENADES && threw && deck.c.storage.items.grenade === had - 1, `started with ${had}, ${deck.c.storage.items.grenade} after a throw`);
  check('a grenade thrown onto a deck goes off and hurts the ship', inAir === 1 && grenadesIn(deck.g).length === 0 && count(deck.g, 'explode') === 1 && deck.hulk.health.hp < def(deck.hulk, 'health').max && deck.g.player.health.hp === def(deck.g.player, 'health').max, `${count(deck.g, 'explode')} explosion; hulk on ${deck.hulk.health.hp}/${def(deck.hulk, 'health').max}, thrower's ship on ${deck.g.player.health.hp}/${def(deck.g.player, 'health').max}`);
  check('a second grenade cannot follow straight after the first', !again, `second throw at once: ${again ? 'thrown' : 'refused'}`);

  const wet = atSea();
  // A spot in the water a metre and a half off the hulk's side: well inside the blast, had it gone off.
  const side = { x: wet.hulk.pos.x - def(wet.hulk, 'hull').beam / 2 - 1.5, y: wet.hulk.pos.y };
  const close = pointInHull(wet.hulk, side.x, side.y, BLAST_RADIUS) && !pointInHull(wet.hulk, side.x, side.y, 0) && !pointInHull(wet.g.player, side.x, side.y, 0);
  throwGrenade(wet.g, wet.me, side.x, side.y);
  run(wet.g, 1);
  check('a grenade that lands in the sea beside a ship only splashes', close && count(wet.g, 'splash') === 1 && count(wet.g, 'explode') === 0 && wet.hulk.health.hp === def(wet.hulk, 'health').max, `landed ${close ? 'within' : 'NOT within'} the blast of her hull: ${count(wet.g, 'splash')} splash, ${count(wet.g, 'explode')} explosion, hulk on ${wet.hulk.health.hp}/${def(wet.hulk, 'health').max}`);

  // Too far: it comes down at the end of the throw, short of where it was aimed.
  const long = atSea();
  throwGrenade(long.g, long.me, long.c.pos.x - 100, long.c.pos.y);
  const from = { x: long.c.pos.x, y: long.c.pos.y };
  run(long.g, 1);
  const fell = long.g.events.find((e) => e.type === 'splash') as { x: number; y: number } | undefined;
  const went = fell ? Math.hypot(fell.x - from.x, fell.y - from.y) : NaN;
  check('a grenade thrown at somewhere out of reach falls short', Math.abs(went - THROW_RANGE) < 0.01, `aimed 100 m off, came down ${went.toFixed(1)} m off`);

  // Who may throw, and when.
  const who = atSea();
  const onDeck = who.c.place;
  standAtHelm(who.c, who.g.player);
  const atHelm = throwGrenade(who.g, who.me, who.hulk.pos.x, who.hulk.pos.y);
  who.c.place = { at: 'swimming' };
  const swimming = throwGrenade(who.g, who.me, who.hulk.pos.x, who.hulk.pos.y);
  who.c.place = onDeck;
  let thrown = 0;
  for (let i = 0; i < STARTING_GRENADES + 2; i++) {
    applyCommand(who.g, who.me, { c: 'throw', x: who.hulk.pos.x, y: who.hulk.pos.y });
    thrown += grenadesIn(who.g).length;
    run(who.g, THROW_TIME + 0.1);
  }
  check('no throwing from the wheel or the water, and none once they are gone', !atHelm && !swimming && thrown === STARTING_GRENADES && !who.c.storage.items.grenade, `at the helm: ${atHelm}; swimming: ${swimming}; ${thrown} thrown by command out of ${STARTING_GRENADES + 2} tries`);

  // The last of a ship's strength: she sinks, and the thrower is credited.
  const kill = atSea();
  kill.hulk.health.hp = 1;
  throwGrenade(kill.g, kill.me, kill.hulk.pos.x, kill.hulk.pos.y);
  run(kill.g, 1);
  check('a grenade can sink a ship, to the thrower\'s credit', kill.hulk.hull.sinking > 0 && kill.me.kills === 1, `hulk sinking: ${kill.hulk.hull.sinking > 0}; kills ${kill.me.kills}`);

  // Ashore: thrown onto the pier beside a moored ship, it hurts her, even though she is the thrower's own.
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const spot = pierClosest(HOME.pier, g.player.pos.x, g.player.pos.y);
  const beside = onLand(g, spot.x, spot.y) && pointInHull(g.player, spot.x, spot.y, BLAST_RADIUS) && !pointInHull(g.player, spot.x, spot.y, 0);
  const far = Math.hypot(spot.x - g.person.pos.x, spot.y - g.person.pos.y);
  // Walk to within a throw of it, staying on the pier.
  if (far > THROW_RANGE) { g.person.pos.x = spot.x; g.person.pos.y = spot.y; }
  const ashore = !isAboard(g.person) && throwGrenade(g, g.local, spot.x, spot.y);
  run(g, 1);
  check('a grenade that goes off on the pier hurts the ship moored beside it, the thrower\'s own included', beside && ashore && count(g, 'explode') === 1 && g.player.health.hp < def(g.player, 'health').max, `pier spot ${beside ? 'beside' : 'NOT beside'} her hull; thrown: ${ashore}; ship on ${g.player.health.hp}/${def(g.player, 'health').max}`);

  // Online, a grenade is drawn between the two latest pictures of it, and one just thrown never appears behind the hand.
  const net = atSea();
  throwGrenade(net.g, net.me, net.hulk.pos.x, net.hulk.pos.y);
  run(net.g, 0.2);
  const s1 = seenOf(net.g, net.me);
  run(net.g, 0.05);
  const s2 = seenOf(net.g, net.me);
  const mid = grenadesIn(between(s1, s2, 0.5, -0.025))[0];
  const fresh = grenadesIn(between({ ...s1, entities: [] }, s1, 0, -5))[0];
  const [g1, g2] = [grenadesIn(s1)[0], grenadesIn(s2)[0]];
  // Where it left the hand: back along its path by as long as it has been in the air.
  const hand = { x: g1.x - g1.vx * g1.age, y: g1.y - g1.vy * g1.age };
  const out = (g: { x: number; y: number }) => Math.hypot(g.x - hand.x, g.y - hand.y);
  const seen = grenadesIn(decode(s2)).length;
  check('a grenade in flight reaches the client and is drawn half-way between two snapshots', seen === 1 && Math.abs(mid.x - (g1.x + g2.x) / 2) < 1e-9 && Math.abs(fresh.age) < 1e-9 && out(fresh) < 1e-9, `client sees ${seen}; half-way at ${out(mid).toFixed(2)} m out (snapshots at ${out(g1).toFixed(2)} and ${out(g2).toFixed(2)}); wound back too far: ${out(fresh).toFixed(2)} m out`);

  // Coming aboard, the grenades stay in your pockets.
  const b = atSea();
  check('grenades stay on you aboard', isAboard(b.c) && b.c.storage.items.grenade === STARTING_GRENADES, `aboard with ${b.c.storage.items.grenade}`);
}

// --- Kinds -------------------------------------------------------------------------
check('every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');

// --- Entities on the wire -----------------------------------------------------------
// A client that has only ever been sent changes ends up with the same world as one that joins now and is sent everything.
{
  const g = soloGame(1, SPAWN);
  const other = addPlayer(g, 'Other', 'galleon');
  const foe = spawnEnemy(g, 'brig');
  // Some far enough off to be told of less often.
  for (const [n, d] of [950, 1500, 2100, 3000].entries()) { const s = spawnEnemy(g, 'sloop'); s.pos.x = g.player.pos.x + d; s.pos.y = g.player.pos.y - 200 * n; }
  const ledger = new Ledger();
  const clients = [g.local, other].map((who) => ({ who, told: toldNothing(), picture: new Picture(), last: null as Snapshot | null, bytes: 0 }));
  const wrong: string[] = [];
  let compared = 0;
  let far = 0;
  for (let i = 0; i < 40 / STEP; i++) {
    const secs = i * STEP;
    // Something of everything: sailing, broadsides, things dropped, someone leaving a ship, a ship lost.
    g.player.sails.notch = 2;
    if (i % 90 === 0) orderFire(other.ship, foe.pos.x, foe.pos.y);
    if (i % 200 === 0) dropItems(g, g.player.pos.x + 30, g.player.pos.y, 'timber', 3, 4);
    if (Math.abs(secs - 10) < STEP / 2) damageShip(g, foe, 500, other);
    if (Math.abs(secs - 20) < STEP / 2) throwGrenade(g, g.local, g.person.pos.x + 10, g.person.pos.y);
    if (Math.abs(secs - 25) < STEP / 2) removePlayer(g, other);
    tick(g, { turn: i % 400 < 200 ? 0.5 : -0.5 }, STEP);
    if (i % 3) continue;
    ledger.look(g);
    for (const c of clients) {
      if (!g.players.includes(c.who)) continue;
      const text = ledger.tell(g, c.who, c.told, i, 0, []);
      c.bytes += text.length;
      c.last = c.picture.add(JSON.parse(text));
      if (i % 60) continue;
      const fresh = seenOf(g, c.who);
      compared++;
      const flat = (snap: Snapshot) => new Map([...snap.standing.map((e) => ({ ...e, health: e.health?.hp })), ...snap.entities].map((e) => [e.id, JSON.stringify(Object.entries(e).sort(([a], [b]) => (a < b ? -1 : 1)))]));
      const [had, has] = [flat(c.last), flat(fresh)];
      const where = (id: number) => { const e = byId(g, id)!; return Math.hypot(e.pos!.x - c.who.person.pos.x, e.pos!.y - c.who.person.pos.y); };
      const told = new Map([...c.last.entities, ...c.last.standing].map((e) => [e.id, e.pos!]));
      for (const [id, text] of has) {
        // Far off, a client may be a little behind, but only a little.
        if (where(id) >= 900) {
          far++;
          const [a, b] = [told.get(id), byId(g, id)!.pos!];
          if (!a || Math.hypot(a.x - b.x, a.y - b.y) > 6) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s: ${id} is ${a ? Math.hypot(a.x - b.x, a.y - b.y).toFixed(1) : '?'} m out`);
        } else if (had.get(id) !== text) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s: ${had.get(id) ?? 'nothing'} for ${text}`);
      }
      if (had.size !== has.size) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s has ${had.size} for ${has.size}`);
    }
  }
  check('a client sent only what changes has the same world as one that has just joined', wrong.length === 0 && compared > 40, wrong.length ? `${wrong.length} differences, the first: ${wrong[0].slice(0, 700)}` : `compared ${compared} times over 40 s; ${far} times something was over 900 m off, and never more than 6 m from where it should be`);
}

// A crowded sea on the wire: a hundred ships under way cost each client little, and lying still they cost next to nothing.
{
  // Her guns are sent a mount at a time, so a ship changed for one with fewer mounts must lose the rest on the client too.
  const g = soloGame(1, SPAWN);
  const ship = g.local.ship;
  const ledger = new Ledger();
  const told = toldNothing();
  const picture = new Picture();
  const wrong: string[] = [];
  const kinds: KindId[] = ['galleon', 'destroyer', 'reaver', 'sloop', 'brig', 'cutter', 'destroyer', 'galleon'];
  kinds.forEach((to, n) => {
    rebuild(ship, to);
    ledger.look(g);
    const seen = picture.add(JSON.parse(ledger.tell(g, g.local, told, n, 0, []))).entities.find((e) => e.id === ship.id)!;
    const guns = (list: { gun: string | null }[]) => list.map((m) => m?.gun).join();
    if (guns(seen.guns!.mounts) !== guns(ship.guns.mounts)) wrong.push(`${to}: ${seen.guns!.mounts.length} mounts for ${ship.guns.mounts.length}`);
  });
  check('a client sees the guns of the new ship, and no others, when a ship is changed for another kind', !wrong.length, wrong.join('; ') || kinds.join(', '));
}

{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  const added = Array.from({ length: 100 }, (_, i) => {
    const s = spawnEnemy(g, 'galleon');
    s.pos.x = 3000 + (i % 10) * 120;
    s.pos.y = 3000 + Math.floor(i / 10) * 120;
    return s;
  });
  // Seen from the middle of them, and then from five kilometres off.
  const { x, y } = g.player.pos;
  const from = (px: number, py: number) => { g.player.mooring = undefined; g.player.pos.x = px; g.player.pos.y = py; standAtHelm(g.person, g.player); };
  from(3600, 3600);
  const ledger = new Ledger();
  const told = toldNothing();
  const average = (n: number) => { let sum = 0; for (let i = 0; i < n * 3; i++) { tick(g, { turn: 0 }, STEP); if (i % 3 === 2) { ledger.look(g); sum += ledger.tell(g, g.local, told, i, 0, []).length; } } return sum / n / 1024; };
  average(5);
  const sailing = average(20);
  from(x - 5000, y);
  average(5);
  const distant = average(20);
  from(3600, 3600);
  for (const s of added) { s.patrol = undefined; s.sails.notch = 0; s.sails.set = 0; s.sails.rudder = 0; s.sails.turning = 0; s.motion.vx = 0; s.motion.vy = 0; }
  average(60);
  const still = average(20);
  check('a hundred ships under way are sent in little, and far off or lying still in next to nothing', sailing < 12 && distant < sailing / 5 && still < 2, `${sailing.toFixed(1)} KB a snapshot under way, ${distant.toFixed(1)} KB from far off, ${still.toFixed(1)} KB lying still`);
}

{
  const g = soloGame(1, SPAWN);
  dropItems(g, g.player.pos.x + 50, g.player.pos.y, 'timber', 3, 4);
  const s1 = seenOf(g, g.local);
  for (let i = 0; i < 3; i++) tick(g, { turn: 0 }, STEP);
  const s2 = seenOf(g, g.local);
  const drop = (snap: { entities: Entity[] }) => snap.entities.filter((e) => e.kind === 'drop');
  const [e1, e2] = [drop(s1)[0], drop(s2)[0]];
  const mid = drop(between(s1, s2, 0.5, -0.025))[0];
  const seen = drop(decode(s2));
  const moved = Math.hypot(e2.pos!.x - e1.pos!.x, e2.pos!.y - e1.pos!.y);
  const halfway = Math.abs(mid.pos!.x - (e1.pos!.x + e2.pos!.x) / 2) < 1e-9 && Math.abs(mid.pos!.y - (e1.pos!.y + e2.pos!.y) / 2) < 1e-9;
  check('loose goods reach the client as an entity, and are drawn half-way between two snapshots', seen.length === 1 && seen[0].kind === 'drop' && seen[0].stack?.qty === 3 && moved > 0 && halfway, `client sees ${seen.length} ${seen[0]?.kind} of ${seen[0]?.stack?.qty} ${seen[0]?.stack?.item}; it drifted ${moved.toFixed(3)} m between the two`);
}

// A ship crosses the wire as an entity. What she carries is told only to whoever she belongs to, and how she patrols to nobody.
{
  const g = soloGame(1, SPAWN);
  const snap = seenOf(g, g.local);
  const sent = snap.entities.filter((e) => e.hull);
  const mine = sent.filter((e) => e.owner === g.local.id);
  const others = sent.filter((e) => e.owner === undefined);
  const laden = g.ships.filter((s) => s.owner === undefined && storageUsed(s.storage) > 0).length;
  const seen = seenBy(decode(snap), g.local);
  const shown = seen.ships.filter((s) => s.owner === undefined);
  check('a ship is sent as an entity, and only her owner is told what she carries', sent.length === g.ships.length && mine.length === 1 && !!mine[0].storage && others.length === ENEMY_KINDS.length && laden === others.length && others.every((e) => !e.storage && !e.patrol && !!e.sails && !!e.guns) && shown.every((s) => storageUsed(s.storage) === 0 && s.storage.capacity > 0), `${sent.length} ships sent; ${others.filter((e) => e.storage).length} of ${others.length} enemy holds told; ${others.filter((e) => e.patrol).length} patrols told`);
}

// A person crosses the wire as an entity too. Everyone sees what is in their hand; only they are told what else they carry.
{
  const g = soloGame();
  const other = addPlayer(g, 'Other');
  addItem(other.person.storage, 'cutlass', 1);
  tick(g, { turn: 0 }, STEP);
  const snap = seenOf(g, g.local);
  const people = snap.entities.filter((e) => e.place);
  const mine = people.find((e) => e.owner === g.local.id);
  const theirs = people.find((e) => e.owner === other.id);
  const seen = decode(snap);
  const them = playerById(seen, other.id)!.person;
  check('a person is sent as an entity, and only they are told what they carry', people.length === 2 && (mine?.storage?.items.grenade ?? 0) === STARTING_GRENADES && !!mine?.thrower && !!theirs && !theirs.storage && !theirs.thrower && theirs.fighter?.wielding === 'cutlass' && them.id === other.person.id && storageUsed(them.storage) === 0 && them.place.at === 'ashore', `${people.length} people sent; the other's pack told: ${!!theirs?.storage}; seen holding a ${theirs?.fighter?.wielding}`);
}

// --- Orders ---------------------------------------------------------------------------
// A ship of the player's with nobody aboard can be sent somewhere. She casts off, sails there and stops.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const sloop = addShip(g, me, 'sloop');
  const other = addPlayer(g, 'Other');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const a = off(260, 0);
  const b = off(260, 160);
  const run = (sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const far = (p: { x: number; y: number }) => Math.hypot(sloop.pos.x - p.x, sloop.pos.y - p.y);

  // What may not be ordered.
  applyCommand(g, other, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  const stranger = sloop.orders!.length;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...HOME.middle } });
  const ashore = sloop.orders!.length;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'dance' } });
  applyCommand(g, me, { c: 'order', unit: g.ships.find((s) => s.owner === other.id)!.id, order: { do: 'move', ...a } });
  const theirs = g.ships.find((s) => s.owner === other.id)!.orders!.length;
  check('only her owner can order a ship, and only to open water', stranger === 0 && ashore === 0 && sloop.orders!.length === 0 && theirs === 0, `orders taken from a stranger: ${stranger}; to the middle of the island: ${ashore}; for someone else's ship: ${theirs}`);

  // There and stopped, then on to a second point given with the first still to do.
  const wasMoored = !!sloop.mooring;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...b }, queue: true });
  const given = sloop.orders!.length;
  const told = inspect(g, { kind: 'ship', id: sloop.id }, me)!;
  const snap = seenOf(g, me);
  const seenByOther = seenOf(g, other);
  let atA = false;
  for (let i = 0; i < 240 / STEP && sloop.orders!.length > 0; i++) { tick(g, { turn: 0 }, STEP); if (sloop.orders!.length === 1 && !atA) atA = far(a) < ARRIVE + 1; }
  run(10);
  check('a ship under orders casts off, sails to each point in turn and stops at the last', wasMoored && given === 2 && atA && !sloop.mooring && far(b) < ARRIVE + 15 && speed(sloop.motion) < 0.5 && sloop.orders!.length === 0, `given ${given} orders while ${wasMoored ? 'moored' : 'adrift'}; passed the first: ${atA}; ended ${far(b).toFixed(0)} m from the second at ${speed(sloop.motion).toFixed(2)} m/s`);
  check('her owner is told her orders, in the detail view and on the wire, and nobody else is', told.info.lines.some((l) => l.t === 'text' && l.left === 'Orders') && told.actions.some((x) => x.id === 'stop') && snap.entities.find((e) => e.id === sloop.id)?.orders?.length === 2 && seenByOther.entities.find((e) => e.id === sloop.id)?.orders === undefined, `detail view: ${told.info.lines.some((l) => l.t === 'text' && l.left === 'Orders')}; sent to her owner: ${snap.entities.find((e) => e.id === sloop.id)?.orders?.length}; to another: ${seenByOther.entities.find((e) => e.id === sloop.id)?.orders?.length}`);

  // Calling them off, and taking the wheel, both end her orders.
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  run(1);
  applyCommand(g, me, { c: 'act', ref: { kind: 'ship', id: sloop.id }, id: 'stop' });
  const calledOff = sloop.orders!.length;
  run(15);
  const lying = speed(sloop.motion);
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  putAshore(me.person, sloop.pos.x, sloop.pos.y + def(sloop, 'hull').beam / 2 + 1, 0);
  me.person.place = { at: 'swimming' };
  const boarded = interact(g, me);
  run(0.1);
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  check('calling off her orders stops her, and she takes none with her owner aboard', calledOff === 0 && lying < 0.5 && boarded === 'board' && me.ship === sloop && sloop.orders!.length === 0, `orders after calling off: ${calledOff}, then lying at ${lying.toFixed(2)} m/s; ${boarded}; orders with her owner aboard: ${sloop.orders!.length}`);
}

// A ship of the player's with nobody aboard can be sent against another ship. She chases, turns her side to her and fires until she goes down.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const escort = addShip(g, me, 'brig');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const attack = (target: number, queue = false) => applyCommand(g, me, { c: 'order', unit: escort.id, order: { do: 'attack', target }, queue });
  const hunt = (prey: { hull: { sinking: number } }, sec: number) => { let t = 0; while (t < sec && prey.hull.sinking === 0) { tick(g, { turn: 0 }, STEP); t += STEP; } return t; };

  // What may not be attacked.
  attack(escort.id);
  attack(g.player.id);
  attack(me.person.id);
  attack(987654);
  const refused = escort.orders!.length;

  // One lying still, then one under sail.
  const still = shipAt(g, off(320, 80).x, off(320, 80).y, 'sloop');
  orderSail(still.sails, 0);
  const sailing = shipAt(g, off(420, -150).x, off(420, -150).y, 'brig');
  face(sailing, out + Math.PI / 2);
  attack(still.id);
  attack(sailing.id, true);
  const told = inspect(g, { kind: 'ship', id: escort.id }, me)!.info.lines.find((l) => l.t === 'text' && l.left === 'Orders');
  const first = hunt(still, 150);
  tick(g, { turn: 0 }, STEP);
  const between = escort.orders!.length;
  const second = hunt(sailing, 300);
  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('only another ship can be attacked: not herself, not one of her owner\'s, and nothing that is not a ship', refused === 0, `orders taken: ${refused}`);
  check('a ship ordered to attack sinks one ship after another, and then lies to', still.hull.sinking > 0 && between === 1 && sailing.hull.sinking > 0 && me.kills === 2 && escort.orders!.length === 0 && speed(escort.motion) < 0.5 && escort.hull.sinking === 0, `the one lying still sunk: ${still.hull.sinking > 0} after ${first.toFixed(0)} s; then ${between} order left; the one under sail sunk: ${sailing.hull.sinking > 0} after ${second.toFixed(0)} s; kills ${me.kills}; then lying at ${speed(escort.motion).toFixed(2)} m/s with ${escort.orders!.length} orders`);
  check('her detail view says what she is attacking', told?.t === 'text' && /Attacking a sloop/.test(told.right ?? '') && /then 1 more/.test(told.right ?? ''), `Orders: ${told?.t === 'text' ? told.right : ''}`);
}

// A ship of the player's with nobody aboard can be sent to gather loose goods. She takes those she was pointed at, then what else floats close by.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const escort = addShip(g, me, 'brig');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const gather = (from: number, queue = false) => applyCommand(g, me, { c: 'order', unit: escort.id, order: { do: 'gather', from }, queue });
  const stacks = () => [...each(g, 'pos', 'stack')];
  const before = stacks().length;
  dropItems(g, off(260, 0).x, off(260, 0).y, 'timber', 18, 14);
  const wreck = stacks().slice(before);
  dropItems(g, off(260, 420).x, off(260, 420).y, 'iron', 6, 0);
  const far = stacks().at(-1)!;
  dropItems(g, HOME.middle.x, HOME.middle.y, 'rum', 1, 0);
  const inland = stacks().at(-1)!;

  // What may not be gathered.
  gather(g.player.id);
  gather(inland.id);
  const kept = { ...escort.storage.items };
  addItem(escort.storage, 'timber', 9999);
  gather(wreck[0].id);
  const refused = escort.orders!.length;
  escort.storage.items = kept;

  gather(wreck[0].id);
  const told = inspect(g, { kind: 'ship', id: escort.id }, me)!.info.lines.find((l) => l.t === 'text' && l.left === 'Orders');
  g.events.length = 0;
  let t = 0;
  while (t < 240 && escort.orders!.length > 0) { tick(g, { turn: 0 }, STEP); t += STEP; }
  const heard = g.events.filter((e) => e.type === 'pickup' && e.to === me.id).length;
  check('only loose goods afloat can be gathered, and only by a ship with room', refused === 0, `orders taken for a ship, for goods inland and with a full hold: ${refused}`);
  check('a ship ordered to gather takes what she was pointed at and what floats near it, and leaves what is far off', wreck.length === 3 && (escort.storage.items.timber ?? 0) === 18 && !far.removed && far.stack.qty === 6 && escort.orders!.length === 0 && /Gathering timber/.test(told?.t === 'text' ? told.right ?? '' : ''), `${wreck.length} bundles; ${escort.storage.items.timber ?? 0} of 18 timber aboard after ${t.toFixed(0)} s; iron 420 m off still there: ${!far.removed}; her owner told ${heard} times; Orders: ${told?.t === 'text' ? told.right : ''}`);
}

// --- A crew for each player --------------------------------------------------------------
// Each player's jobs wait only behind their own. A job whose player has left is still done.
{
  const g = soloGame();
  g.maxEnemies = 0;
  const me = g.local;
  const other = addPlayer(g, 'Other');
  addItem(me.ship.storage, 'timber', 40);
  const at = me.person.pos;
  const spots = [0, 3, 6, 9].map((dx) => checkPlacement(g, 'chest', at.x + dx, at.y)).filter((p) => p.ok);
  const mine1 = place(g, 'chest', spots[0].x, spots[0].y, undefined, me.id)!;
  const mine2 = place(g, 'chest', spots[1].x, spots[1].y, undefined, me.id)!;
  const theirs1 = place(g, 'chest', spots[2].x, spots[2].y, undefined, other.id)!;
  const theirs2 = place(g, 'chest', spots[3].x, spots[3].y, undefined, other.id)!;
  // Time for two pieces of work, which is one chest.
  for (let t = 0; t < WORK_TIME * 1.5; t += STEP) tick(g, { turn: 0 }, STEP);
  const together = mine1.building.built && theirs1.building.built && !mine2.building.built && !theirs2.building.built;
  removePlayer(g, other);
  for (let t = 0; t < WORK_TIME * 2; t += STEP) tick(g, { turn: 0 }, STEP);
  check('each player has a crew of their own, and a job whose player has left is still done', spots.length === 4 && together && mine2.building.built && theirs2.building.built && mine2.building.askedBy === undefined, `${spots.length} places; after time for one chest: mine ${mine1.building.built}, theirs ${theirs1.building.built}, second of mine ${!together && mine2.building.built}; after they left: mine ${mine2.building.built}, theirs ${theirs2.building.built}`);
}

// --- Commands wait for the next step -------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  const me = g.local;
  const before = g.player.sails.notch;
  queueCommand(g, me, { c: 'sail', d: -1 });
  const waiting = g.player.sails.notch === before && g.pending.length === 1;
  tick(g, { turn: 0 }, STEP);
  const applied = g.player.sails.notch === before - 1 && g.pending.length === 0;
  // A command from someone who has left by the time it would be carried out is dropped.
  queueCommand(g, me, { c: 'sail', d: -1 });
  removePlayer(g, me);
  stepGame(g, STEP);
  const dropped = me.ship.sails.notch === before - 1 && g.pending.length === 0;
  check('a command changes nothing until the next step, and one from a player who has left is dropped', waiting && applied && dropped, `sail ${before} while waiting, ${before - 1} after the step; after leaving: ${me.ship.sails.notch}`);
}

// Shapes say how far a point is from their edge, and which way leads away from them.
{
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const dist = (s: Shape, x: number, y: number) => distanceToShape(s, x, y);
  const circle: Shape = { shape: 'circle', x: 10, y: 0, r: 5 };
  const capsule: Shape = { shape: 'capsule', x0: 0, y0: 0, x1: 20, y1: 0, r: 3 };
  const box: Shape = { shape: 'box', x: 0, y: 0, length: 20, width: 10, rot: Math.PI / 2, round: 0 };
  const rounded: Shape = { ...box, rot: 0, round: 2 };
  const square: Shape = { shape: 'polygon', points: [[0, 0], [10, 0], [10, 10], [0, 10]] };
  const notch: Shape = { shape: 'polygon', points: [[0, 0], [10, 0], [10, 10], [5, 2], [0, 10]] };
  check('a circle measures from its edge', near(dist(circle, 20, 0), 5) && near(dist(circle, 10, 2), -3), `${dist(circle, 20, 0)} outside, ${dist(circle, 10, 2)} inside`);
  check('a capsule measures from its line and round its ends', near(dist(capsule, 10, 7), 4) && near(dist(capsule, 24, 3), 2) && near(dist(capsule, 5, 0), -3), `${dist(capsule, 10, 7)} beside, ${dist(capsule, 24, 3)} off the end, ${dist(capsule, 5, 0)} on the line`);
  check('a box measures from its sides however it is turned', near(dist(box, 0, 14), 4) && near(dist(box, 9, 0), 4) && near(dist(box, 8, 14), 5) && near(dist(box, 0, 0), -5), `${dist(box, 0, 14)} off its end, ${dist(box, 9, 0)} off its side, ${dist(box, 8, 14)} off a corner, ${dist(box, 0, 0)} in the middle`);
  check('a rounded box is cut back at its corners only', near(dist(rounded, 14, 0), 4) && near(dist(rounded, 10, 5), 2 * Math.SQRT2 - 2), `${dist(rounded, 14, 0)} off its end, ${dist(rounded, 10, 5).toFixed(3)} at a corner`);
  check('a polygon measures from its nearest edge, inside and out', near(dist(square, 5, 5), -5) && near(dist(square, 13, 14), 5) && dist(notch, 5, 6) > 0 && dist(notch, 5, 1) < 0, `${dist(square, 5, 5)} in the middle, ${dist(square, 13, 14)} off a corner; in the notch ${dist(notch, 5, 6).toFixed(2)}, under it ${dist(notch, 5, 1).toFixed(2)}`);
  // Away from a shape is the way its distance grows: a step that way adds a step to the distance.
  const isl: Shape & { shape: 'blob' } = { shape: 'blob', x: 100, y: 200, r: 130, ripples: [{ k: 2, amp: 0.1, phase: 1 }, { k: 3, amp: 0.05, phase: 4 }] };
  const all: [string, Shape, number, number][] = [['circle', circle, 18, 3], ['capsule', capsule, 25, 4], ['box', box, 7, 3], ['rounded box', rounded, 12, 7], ['polygon', square, 14, 12], ['polygon, inside', square, 2, 5]];
  const wrong = all.filter(([, s, x, y]) => {
    const away = directionAwayFromShape(s, x, y);
    return !near(Math.hypot(away.x, away.y), 1) || Math.abs(dist(s, x + away.x * 0.5, y + away.y * 0.5) - dist(s, x, y) - 0.5) > 1e-3;
  });
  const out = directionAwayFromShape(isl, isl.x + 300, isl.y);
  check('away from a shape is the way that gets further from it', wrong.length === 0 && near(out.x, 1) && near(out.y, 0), `wrong for: ${wrong.map(([name]) => name).join(', ') || 'none'}; from east of a blob (${out.x}, ${out.y})`);
  const east = { x: isl.x + blobRadius(isl, 0) + 7, y: isl.y };
  check('a blob measures along the line to its middle', near(dist(isl, east.x, east.y), 7) && near(dist(isl, isl.x - 10, isl.y), 10 - blobRadius(isl, Math.PI)), `${dist(isl, east.x, east.y).toFixed(3)} m off its east edge, ${dist(isl, isl.x - 10, isl.y).toFixed(1)} near its middle`);
  // Shapes are added and cut to make one: a round island with a bay let into its south side.
  const bayed: Shape = { shape: 'compound', blend: 0, add: [{ shape: 'circle', x: 0, y: 0, r: 100 }], cut: [{ shape: 'capsule', x0: 0, y0: 60, x1: 0, y1: 300, r: 30 }] };
  const soft: Shape = { ...bayed, blend: 20 };
  check('a shape cut from another leaves water where it was, and the land round it as it was', near(dist(bayed, 0, 60), 30) && near(dist(bayed, 0, 20), -10) && near(dist(bayed, 0, -90), -10) && near(dist(bayed, 60, 60), -Math.min(30, 100 - Math.hypot(60, 60))) && near(dist(bayed, 0, 150), 50), `${dist(bayed, 0, 60)} in the bay, ${dist(bayed, 0, 20)} at its head, ${dist(bayed, 0, -90)} on the far shore, ${dist(bayed, 0, 150)} out past its mouth`);
  check('a blend rounds the corner where shapes meet and leaves the rest alone', dist(soft, 30, 95.4) > 1 && Math.abs(dist(bayed, 30, 95.4)) < 0.1 && near(dist(soft, 0, -90), -10) && near(dist(soft, 0, 60), 30), `at the corner of the mouth ${dist(bayed, 30, 95.4).toFixed(2)} sharp, ${dist(soft, 30, 95.4).toFixed(2)} blended`);
  // The home island is made this way, and big enough for a town.
  const { bay, middle, spawn, pier } = HOME;
  const mouth = firstPointWithin(bay.x, bay.y, Math.PI / 2, -1, 1500);
  const width = [0, Math.PI].map((a) => firstPointWithin(bay.x, bay.y, a, 0)).reduce((w, p) => w + Math.abs(p.x - bay.x), 0);
  check('the home island has a bay, with the pier at its head and open sea beyond its mouth', distanceToNearestShoreline(middle.x, middle.y) < -150 && distanceToNearestShoreline(bay.x, bay.y) > 200 && width > 450 && distanceToNearestShoreline(spawn.x, spawn.y) < 0 && distanceToNearestShoreline(pier.x1, pier.y1) > 60 && Math.hypot(mouth.x - bay.x, mouth.y - bay.y) >= 1499, `the middle is ${(-distanceToNearestShoreline(middle.x, middle.y)).toFixed(0)} m inland; the bay is ${width.toFixed(0)} m wide; the pier head has ${distanceToNearestShoreline(pier.x1, pier.y1).toFixed(0)} m of water round it; due south of the bay there is no land for ${Math.hypot(mouth.x - bay.x, mouth.y - bay.y).toFixed(0)} m`);

}

// The coast is drawn by tracing where the distance to the shoreline passes a level.
{
  const circle: Shape = { shape: 'circle', x: 52, y: 47, r: 30 };
  const field = measure((x, y) => distanceToShape(circle, x, y), 0, 0, 100, 5);
  // The area of a closed outline, from its corners.
  const area = (o: number[]) => {
    let sum = 0;
    for (let i = 0; i < o.length; i += 2) sum += o[i] * o[(i + 3) % o.length] - o[(i + 2) % o.length] * o[i + 1];
    return Math.abs(sum) / 2;
  };
  const traced = (level: number) => traceWithin(field, level).reduce((sum, o) => sum + area(o), 0);
  const corners = traceWithin(field, 0).flatMap((o) => o.flatMap((_, i) => (i % 2 ? [] : [distanceToShape(circle, o[i], o[i + 1])])));
  const furthest = Math.max(...corners);
  check('tracing a circle on a grid gives its area, and nothing outside it', Math.abs(traced(0) / (Math.PI * 900) - 1) < 0.01 && Math.abs(traced(10) / (Math.PI * 1600) - 1) < 0.01 && traced(-40) === 0 && furthest < 0.05, `${traced(0).toFixed(0)} of ${(Math.PI * 900).toFixed(0)} m2; 10 m out ${traced(10).toFixed(0)} of ${(Math.PI * 1600).toFixed(0)}; furthest corner ${furthest.toFixed(3)} m outside`);
}

// What stands on the ground is in the way of whatever goes on foot.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  for (const m of creatures(g)) remove(m);
  g.creatureSpawns.length = 0;
  const c = g.person;
  // A storehouse, 7 m wide and 5 m deep, straight up the beach from where they stand.
  const at = { x: Math.round(HOME.spawn.x), y: Math.round(HOME.spawn.y) - 30 };
  const house = placeGhost(g, 'storehouse', at.x, at.y)!;
  const walkNorth = (sec: number, moveX = 0) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0, moveX, moveY: -1 }, STEP); };
  putAshore(c, at.x + 1, at.y + 12, -Math.PI / 2);
  const planned = distanceToNearestObstacle(g, at.x, at.y, 'ground');
  walkNorth(0.5);
  const throughPlan = house.built === false && c.pos.y < at.y + 12;
  for (let i = 0; i < 20 / STEP && !house.built; i++) tick(g, { turn: 0 }, STEP);
  // It is in the way from the step after the one that finished it.
  tick(g, { turn: 0 }, STEP);
  const inside = distanceToNearestObstacle(g, at.x, at.y, 'ground');
  const beside = distanceToNearestObstacle(g, at.x + 5.5, at.y, 'ground');
  const away = directionAwayFromNearestObstacle(g, at.x + 5.5, at.y, 'ground');
  const far = distanceToNearestObstacle(g, at.x + 200, at.y, 'ground');
  const afloat = distanceToNearestObstacle(g, at.x + 5.5, at.y, 'water');
  check('a building is an obstacle once it is built, to what goes on the ground', planned === Infinity && throughPlan && house.built && Math.abs(inside + 2.5) < 1e-6 && Math.abs(beside - 2) < 1e-6 && Math.abs(away.x - 1) < 1e-6 && far === Infinity && afloat === Infinity, `while planned ${planned}; built: ${inside} in its middle, ${beside} m off its side, away is (${away.x.toFixed(2)}, ${away.y.toFixed(2)}); 200 m off ${far}; to a ship ${afloat}`);
  // What is fired or thrown across it is stopped at the wall it comes to first.
  const south = { x: at.x, y: at.y + 10 };
  const north = { x: at.x, y: at.y - 10 };
  const met = firstObstacleBetween(g, south.x, south.y, north.x, north.y, 'shot');
  const past = firstObstacleBetween(g, south.x + 5, south.y, north.x + 5, north.y, 'shot');
  const short = firstObstacleBetween(g, south.x, south.y, south.x, at.y + 4, 'shot');
  const onFoot = firstObstacleBetween(g, south.x, south.y, north.x, north.y, 'water');
  check('a line across a building meets its nearer wall, and one beside it or short of it meets nothing', !!met && met.id === house.id && Math.abs(met.y - (at.y + 2.5)) < 0.02 && past === null && short === null && onFoot === null, `met ${met ? (met.y - at.y).toFixed(3) : 'nothing'} m south of its middle; beside it: ${past}; short of it: ${short}`);
  const seen = g.events.length;
  const since = (type: string) => g.events.slice(seen).filter((e) => e.type === type) as { type: string; x: number; y: number }[];
  let crossed = 0;
  const fly = (sec: number) => {
    for (let i = 0; i < sec / STEP; i++) {
      tick(g, { turn: 0 }, STEP);
      for (const e of each(g, 'pos', 'flight')) if (e.pos.y < at.y + 2.4) crossed++;
    }
  };
  putAshore(c, south.x + 20, south.y, 0);
  g.creatureSpawns.push({ kind: 'boar', x: north.x, y: north.y, respawn: 0 });
  const behind = spawnCreature(g, g.creatureSpawns.length - 1);
  looseBullet(g, 'musket', south.x, south.y, 0, -120, 1);
  fly(1);
  const spentAt = since('shot-spent');
  const unhurt = behind.health.hp === kindDef('boar').health!.max;
  remove(behind);
  g.creatureSpawns.length = 0;
  lob(g, g.local, south, north, 1);
  fly(1.2);
  const burst = since('explode');
  const atWall = (e?: { y: number }) => !!e && Math.abs(e.y - (at.y + 2.5)) < 0.05;
  check('a bullet and a grenade are each stopped by a building in their way', crossed === 0 && spentAt.length === 1 && atWall(spentAt[0]) && unhurt && burst.length === 1 && atWall(burst[0]), `${crossed} steps past the wall; ${spentAt.length} bullet spent, ${burst.length} burst, each at the wall: ${atWall(spentAt[0])}, ${atWall(burst[0])}; the boar behind it unhurt: ${unhurt}`);

  // Walking straight at its wall they stop against it.
  putAshore(c, at.x + 1, at.y + 8, -Math.PI / 2);
  walkNorth(4);
  const stopped = { x: c.pos.x, y: c.pos.y };
  const gap = distanceToNearestObstacle(g, c.pos.x, c.pos.y, 'ground');
  // Walking at it on a slant they slide along the wall and go on past the corner.
  putAshore(c, at.x - 2, at.y + 8, -Math.PI / 2);
  let touched = false, sunkIn = 0;
  for (let i = 0; i < 6 / STEP; i++) {
    tick(g, { turn: 0, moveX: 1, moveY: -1 }, STEP);
    const d = distanceToNearestObstacle(g, c.pos.x, c.pos.y, 'ground');
    if (d < PERSON_RADIUS + 0.01) touched = true;
    if (d < PERSON_RADIUS - 1e-6) sunkIn++;
  }
  check('someone walking into a building stops at its wall, and on a slant slides along it and past', Math.abs(gap - PERSON_RADIUS) < 1e-6 && Math.abs(stopped.x - (at.x + 1)) < 0.01 && touched && sunkIn === 0 && c.pos.y < at.y - 2.5 && c.pos.x > at.x + 3.5, `stopped ${gap.toFixed(3)} m from the wall, ${(stopped.y - at.y).toFixed(2)} m south of its middle; on a slant ended at (${(c.pos.x - at.x).toFixed(1)}, ${(c.pos.y - at.y).toFixed(1)}) from it, having touched it: ${touched}`);
  // A boar chasing someone past the corner of it slides along the wall, and never goes through.
  g.creatureSpawns.push({ kind: 'boar', x: at.x, y: at.y - 8, respawn: 0 });
  const boar = spawnCreature(g, 0);
  putAshore(c, at.x + 6, at.y + 1, -Math.PI / 2);
  const hp = c.health.hp;
  let through = 0;
  for (let i = 0; i < 12 / STEP && c.health.hp === hp; i++) {
    tick(g, { turn: 0 }, STEP);
    if (distanceToNearestObstacle(g, boar.pos.x, boar.pos.y, 'ground') < kindDef('boar').body!.radius - 1e-6) through++;
  }
  check('a creature on foot slides round the corner of a building to get at someone', through === 0 && c.health.hp < hp, `${through} steps inside it; player on ${c.health.hp} of ${hp}`);
}

// A pier stops ships and bears up people: it is in the way of the water and carries the ground.
{
  const g = soloGame();
  const { pier } = HOME;
  const mid = { x: (pier.x0 + pier.x1) / 2, y: (pier.y0 + pier.y1) / 2 };
  const head = { x: pier.x1, y: pier.y1 };
  const out = HOME.spawn.facing;
  const beside = { x: mid.x - Math.sin(out) * 10, y: mid.y + Math.cos(out) * 10 };
  const beyond = { x: head.x + Math.cos(out) * 6, y: head.y + Math.sin(out) * 6 };
  const toShips = distanceToNearestObstacle(g, mid.x, mid.y, 'water');
  const toFeet = distanceToNearestObstacle(g, mid.x, mid.y, 'ground');
  const off = distanceToNearestObstacle(g, beside.x, beside.y, 'water');
  const far = distanceToNearestObstacle(g, mid.x + 40, mid.y, 'water', 60);
  check('a pier is in the way of ships and not of people, whom it carries', Math.abs(toShips + pier.width / 2) < 1e-6 && toFeet === Infinity && Math.abs(off - (10 - pier.width / 2)) < 1e-6 && Math.abs(far - 38) < 1e-6 && carriedByObstacle(g, mid.x, mid.y, 'ground') && !carriedByObstacle(g, mid.x, mid.y, 'water') && onLand(g, head.x, head.y) && !onLand(g, beside.x, beside.y) && !onLand(g, beyond.x, beyond.y), `on its middle: ${toShips} to a ship, ${toFeet} to someone on foot; ${off} m off its side; ${far} from 40 m off when looked for that far; its head is somewhere to stand: ${onLand(g, head.x, head.y)}, 6 m past it: ${onLand(g, beyond.x, beyond.y)}`);
}

// Trees and rocks are put into the world, a chunk at a time, when a player first comes near.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  for (const m of creatures(g)) remove(m);
  g.creatureSpawns.length = 0;
  const of = (kind: string) => g.entities.filter((e) => e.kind === kind && !e.removed) as (Entity & { pos: { x: number; y: number } })[];
  const before = of('tree').length + of('rock').length;
  tick(g, { turn: 0 }, STEP);
  const trees = of('tree');
  const rocks = of('rock');
  const again = soloGame();
  tick(again, { turn: 0 }, STEP);
  const same = again.entities.filter((e) => e.kind === 'tree').length === trees.length && again.entities.find((e) => e.kind === 'tree')!.pos!.x === trees[0].pos.x;
  for (let i = 0; i < 20; i++) tick(g, { turn: 0 }, STEP);
  const wet = [...trees, ...rocks].filter((e) => distanceToNearestShoreline(e.pos.x, e.pos.y) > 0).length;
  const nearStart = [...trees, ...rocks].filter((e) => Math.hypot(e.pos.x - HOME.spawn.x, e.pos.y - HOME.spawn.y) < 60).length;
  const reach = Math.max(...trees.map((e) => Math.hypot(e.pos.x - g.person.pos.x, e.pos.y - g.person.pos.y)));
  check('trees and rocks grow on the land near a player, once, and the same each time', before === 0 && trees.length > 50 && rocks.length > 5 && of('tree').length === trees.length && same && wet === 0 && nearStart === 0 && reach < 3 * CHUNK, `${before} before the first step; then ${trees.length} trees and ${rocks.length} rocks, none more after 20 steps; ${wet} in the sea; ${nearStart} within 60 m of where a player starts; the furthest ${reach.toFixed(0)} m off`);

  // Each is in the way of whoever walks, and of building.
  const tree = trees.reduce((a, b) => (Math.hypot(a.pos.x - HOME.spawn.x, a.pos.y - HOME.spawn.y) < Math.hypot(b.pos.x - HOME.spawn.x, b.pos.y - HOME.spawn.y) ? a : b));
  const rock = rocks[0];
  const c = g.person;
  putAshore(c, tree.pos.x + 0.2, tree.pos.y + 5, -Math.PI / 2);
  let gap = Infinity;
  for (let i = 0; i < 2 / STEP; i++) {
    tick(g, { turn: 0, moveX: 0, moveY: -1 }, STEP);
    gap = Math.min(gap, Math.hypot(c.pos.x - tree.pos.x, c.pos.y - tree.pos.y));
  }
  const trunk = kindDef('tree').footprint!.size[0] / 2;
  const onRock = checkPlacement(g, 'chest', rock.pos.x, rock.pos.y);
  const beside = checkPlacement(g, 'chest', Math.round(HOME.spawn.x), Math.round(HOME.spawn.y) - 20);
  check('a tree turns aside someone walking into it, and nothing can be built on a rock', gap >= trunk + PERSON_RADIUS - 1e-6 && gap < trunk + PERSON_RADIUS + 0.01 && c.pos.y < tree.pos.y - 1 && !onRock.ok && beside.ok, `never nearer than ${gap.toFixed(2)} m to its middle, and ended ${(tree.pos.y - c.pos.y).toFixed(1)} m past it; a chest on a rock: "${onRock.reason}"`);

  // Each can be picked and looked at, as a building can, though there is nothing yet to do to one.
  const picked = pickAt(g, tree.pos.x + 0.4, tree.pos.y);
  const looked = picked && inspect(g, picked, g.local);
  const rockSeen = inspect(g, { kind: 'nature', id: rock.id }, g.local);
  applyCommand(g, g.local, { c: 'act', ref: { kind: 'nature', id: tree.id }, id: 'fell' });
  check('a tree or a rock can be picked and looked at', picked?.kind === 'nature' && picked.id === tree.id && looked?.info.title === 'Tree' && looked.actions.length === 0 && rockSeen?.info.title === 'Rock' && Math.abs(rockSeen.info.x - rock.pos.x) < 1e-9 && pickAt(g, tree.pos.x + 6, tree.pos.y)?.id !== tree.id, `picked ${picked?.kind} "${looked?.info.title}": ${looked?.info.lines.map((l) => ('left' in l ? l.left + (l.right ? ' ' + l.right : '') : '')).join('; ')}`);

  // A client is told of them once, and hears no more of them until one changes.
  const ledger = new Ledger();
  const told = toldNothing();
  const picture = new Picture();
  const hear = () => { ledger.look(g); const text = ledger.tell(g, g.local, told, 1, 0, []); return { text, snap: picture.add(JSON.parse(text)) }; };
  const first = hear().snap;
  const later = hear();
  const moving = first.entities.filter((e) => e.kind === 'tree' || e.kind === 'rock').length;
  const standing = first.standing.filter((e) => e.kind === 'tree' || e.kind === 'rock').length;
  const seen = decode(first);
  const quiet = later.snap.standing === first.standing && !later.text.includes(`"id":${tree.id},`);
  tree.health!.hp -= 1;
  const hurtTree = hear();
  const retold = hurtTree.text.includes(`"id":${tree.id},`) && !hurtTree.text.includes(`"id":${rock.id},`) && hurtTree.snap.standing.find((e) => e.id === tree.id)?.health?.hp === tree.health!.hp;
  tree.health!.hp += 1;
  check('what stands is kept apart from what moves, and is sent again only when it has changed', moving === 0 && standing === of('tree').length + of('rock').length && standing >= trees.length + rocks.length && quiet && retold && seen.entities.filter((e) => e.kind === 'tree').length === of('tree').length && distanceToNearestObstacle(seen, tree.pos.x, tree.pos.y, 'ground') < 0, `${moving} among what moves, ${standing} standing; nothing new, not sent: ${quiet}; one tree hurt, only it sent: ${retold}`);
}

// An admin can put themselves anywhere, or the ship they are steering anywhere at sea.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const c = g.person;
  const inland = { x: HOME.middle.x + 30, y: HOME.middle.y - 200 };
  const start = { x: c.pos.x, y: c.pos.y };
  applyCommand(g, g.local, { c: 'teleport', ...inland });
  const refused = c.pos.x === start.x && c.pos.y === start.y;
  g.local.admin = true;
  applyCommand(g, g.local, { c: 'teleport', ...inland });
  tick(g, { turn: 0 }, STEP);
  const walked = Math.hypot(c.pos.x - inland.x, c.pos.y - inland.y) < 3 && !isSwimming(c) && !isAboard(c);
  applyCommand(g, g.local, { c: 'teleport', ...HOME.bay });
  tick(g, { turn: 0 }, STEP);
  const swam = Math.hypot(c.pos.x - HOME.bay.x, c.pos.y - HOME.bay.y) < 1 && isSwimming(c);
  // At the helm it is the ship that goes, cast off, and they go with her. She is not put on land.
  standAtHelm(c, g.player);
  const moored = !!g.player.mooring;
  const sea = { x: HOME.bay.x + 20, y: HOME.bay.y + 900 };
  applyCommand(g, g.local, { c: 'teleport', ...sea });
  tick(g, { turn: 0 }, STEP);
  const sailed = Math.hypot(g.player.pos.x - sea.x, g.player.pos.y - sea.y) < 1 && !g.player.mooring && isAtHelm(c) && Math.hypot(c.pos.x - sea.x, c.pos.y - sea.y) < 30;
  applyCommand(g, g.local, { c: 'teleport', ...inland });
  tick(g, { turn: 0 }, STEP);
  const notAshore = Math.hypot(g.player.pos.x - sea.x, g.player.pos.y - sea.y) < 1;
  check('an admin is put where they ask, on foot or with the ship they steer, and nobody else is', refused && walked && swam && moored && sailed && notAshore, `not an admin, stayed: ${refused}; inland on foot: ${walked}; in the bay, swimming: ${swam}; at the helm, ship and all, cast off: ${sailed}; the ship not put on land: ${notAshore}`);
}

// A tree is felled and a rock broken by swinging at it; each gives what it is made of, and comes back.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  for (const m of creatures(g)) remove(m);
  g.creatureSpawns.length = 0;
  tick(g, { turn: 0 }, STEP);
  const c = g.person;
  const standing = (kind: string) => g.entities.filter((e) => e.kind === kind && !e.removed) as (Entity & { pos: { x: number; y: number }; health: { hp: number } })[];
  const nearest = (kind: string) => standing(kind).reduce((a, b) => (Math.hypot(a.pos.x - HOME.spawn.x, a.pos.y - HOME.spawn.y) < Math.hypot(b.pos.x - HOME.spawn.x, b.pos.y - HOME.spawn.y) ? a : b));
  const tree = nearest('tree');
  const rock = nearest('rock');
  const events = (type: string) => g.events.filter((e) => e.type === type).length;
  /** Stand just south of something, facing it, and swing until it is gone or `most` swings have been made. */
  const swingAt = (e: { pos: { x: number; y: number }; removed?: true }, most: number) => {
    putAshore(c, e.pos.x, e.pos.y + kindDef((e as Entity).kind).footprint!.size[0] / 2 + PERSON_RADIUS + 0.1, -Math.PI / 2);
    const before = events('swing');
    for (let i = 0; i < 30 / STEP && !e.removed && events('swing') - before < most; i++) tick(g, { turn: 0, attack: true, aim: -Math.PI / 2 }, STEP);
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return events('swing') - before;
  };
  const stacksOf = (item: string) => [...each(g, 'pos', 'stack')].filter((e) => e.stack.item === item).reduce((n, e) => n + e.stack.qty, 0);

  // Each blow tells, and the last brings it down.
  const whole = kindDef('tree').health!.max;
  swingAt(tree, 1);
  const bitten = tree.health.hp < whole && tree.health.hp > 0 && events('chop') === 1;
  const seen = inspect(g, { kind: 'nature', id: tree.id }, g.local)!;
  const told = seen.info.lines.some((l) => l.t === 'text' && l.left === 'Timber' && l.right === '4') && seen.info.lines.some((l) => l.t === 'bar' && l.frac < 1);
  const blows = 1 + swingAt(tree, 10);
  // With no store near, what it gave lies where it stood.
  const felled = tree.removed === true && blows === 3 && events('felled') === 1 && stacksOf('timber') === 4 && distanceToNearestObstacle(g, tree.pos.x, tree.pos.y, 'ground') > 0;
  check('a tree is felled with three blows and gives timber, which lies where it stood if no store is near', bitten && told && felled, `one blow leaves it on ${whole - 34} of ${whole}: ${bitten}; its details say what is to be had: ${told}; down in ${blows} blows; ${stacksOf('timber')} timber lying there; out of the way: ${distanceToNearestObstacle(g, tree.pos.x, tree.pos.y, 'ground') > 0}`);

  // With a storehouse whose area covers the spot, what is got goes straight into it.
  const house = placeGhost(g, 'storehouse', Math.round(HOME.spawn.x), Math.round(HOME.spawn.y) - 30)!;
  for (let i = 0; i < 20 / STEP && !house.built; i++) tick(g, { turn: 0 }, STEP);
  const rockBlows = swingAt(rock, 10);
  check('a rock is broken with five blows, and its stone goes into a storehouse that serves the spot', house.built && rock.removed === true && rockBlows === 5 && house.storage?.items.stone === 3 && stacksOf('stone') === 0, `broken in ${rockBlows} blows; the storehouse holds ${house.storage?.items.stone} stone, and ${stacksOf('stone')} lies loose`);

  // Each comes back where it stood when its time is up, the sooner felled the sooner back.
  const queue = g.regrowth.map((r) => `${r.kind} at ${r.at.toFixed(0)}`);
  const ordered = g.regrowth.length === 2 && g.regrowth[0].kind === 'tree' && g.regrowth[0].at < g.regrowth[1].at;
  const trees = standing('tree').length;
  putAshore(c, HOME.spawn.x, HOME.spawn.y, 0);
  const wait = g.regrowth[0].at - g.time;
  for (let i = 0; i < (wait - 1) / STEP; i++) stepGame(g, STEP);
  const notYet = standing('tree').length === trees;
  for (let i = 0; i < 2 / STEP; i++) stepGame(g, STEP);
  const back = standing('tree').find((e) => e.pos.x === tree.pos.x && e.pos.y === tree.pos.y);
  check('what was felled comes back where it stood after its time, whole, and is in the way again', ordered && notYet && !!back && back.id !== tree.id && back.health.hp === kindDef('tree').health!.max && g.regrowth.length === 1 && distanceToNearestObstacle(g, tree.pos.x, tree.pos.y, 'ground') < 0, `waiting: ${queue.join(', ')}; a second before its time, back: ${!notYet}; a second after: ${!!back}; ${g.regrowth.length} still waiting`);
}

// Breakage: what a hit does to a ship besides taking from her health.
{
  /** A brig lying east of a player's brig and broadside on to them, and balls fired by hand at a place on her, given in her own frame, at a height. */
  const range = (kind: KindId = 'brig') => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player];
    const hulk = shipAt(g, g.player.pos.x + 60, g.player.pos.y, kind, 1000);
    const spots = spotsOf(kind);
    const at = (x: number, y: number) => [hulk.pos.x + Math.cos(hulk.heading) * x - Math.sin(hulk.heading) * y, hulk.pos.y + Math.sin(hulk.heading) * x + Math.cos(hulk.heading) * y] as const;
    const hit = (x: number, y: number, z: number, damage = 8, hole = 0.7) => breakAt(g, hulk, ...at(x, y), z, damage, hole);
    return { g, hulk, spots, hit };
  };

  const a = range();
  const before = topSpeed(a.hulk);
  const mast = a.spots.find((s) => s.sort === 'mast')!;
  let hits = 0;
  while (!isBroken(a.hulk, 'mast', 0) && hits < 50) { a.hit(mast.x, -4, 2); hits++; }
  check('hits by the foot of a mast bring it down, and she is slower by its share of her sail', hits === Math.ceil(mast.health / 8) && topSpeed(a.hulk) < before * 0.8 && topSpeed(a.hulk) > before * 0.5 && !isBroken(a.hulk, 'mast', 1), `down after ${hits} hits; top speed ${before.toFixed(1)} → ${topSpeed(a.hulk).toFixed(1)} m/s`);

  const b = range();
  const gun = b.spots.find((s) => s.sort === 'gun')!;
  b.hit(gun.x, gun.y, 3, 100);
  const mount = b.hulk.guns.mounts[gun.n];
  const fought = canFire(b.hulk, b.hulk.pos.x + Math.cos(b.hulk.heading + def(b.hulk, 'guns').mounts[gun.n].face) * 50, b.hulk.pos.y + Math.sin(b.hulk.heading + def(b.hulk, 'guns').mounts[gun.n].face) * 50);
  const others = b.hulk.guns.mounts.filter((m) => m.wrecked).length;
  check('a broken gun is not ready and takes no order, and the guns of her other side are untouched', !!mount.wrecked && !gunReady(mount) && !takesOrder(mount) && fought && others <= 2 && b.hulk.guns.mounts.every((m, i) => !m.wrecked || Math.sign(def(b.hulk, 'guns').mounts[i].y) === Math.sign(gun.y)), `${others} of ${b.hulk.guns.mounts.length} guns broken`);

  const c = range();
  const turn = handling(c.hulk).turn;
  c.hit(-def(c.hulk, 'hull').length / 2, 0, 0.5, 100);
  check('with her rudder broken she turns slowly, but turns', isBroken(c.hulk, 'rudder') && handling(c.hulk).turn < turn * 0.5 && handling(c.hulk).turn > 0, `turn ${turn} → ${handling(c.hulk).turn.toFixed(2)}`);

  // Her crew put things right one at a time once she is let alone, but the holes stay until she is made new.
  a.hit(gun.x, gun.y, 3, 100);
  const wrong = a.hulk.breakage.broken.length;
  a.hulk.health.sinceHurt = 0;
  const mended: number[] = [];
  for (let i = 0; i < (REST + MENDS_IN * (wrong + 1)) / STEP; i++) { stepGame(a.g, STEP); if (wrong - a.hulk.breakage.broken.length > mended.length) mended.push(a.g.time); }
  check('left alone, her crew put right what is broken one thing at a time, and the holes stay', wrong >= 2 && mended.length === wrong && Math.abs(mended[1] - mended[0] - MENDS_IN) < 0.1 && a.hulk.breakage.holes.length > 0 && !a.hulk.guns.mounts.some((m) => m.wrecked) && Math.abs(topSpeed(a.hulk) - before) < 1e-9, `${wrong} things broken, put right at ${mended.map((t) => t.toFixed(0)).join(', ')} s; ${a.hulk.breakage.holes.length} holes`);

  // A ball too high for her side goes over her, unless a mast is in the way.
  const aloftAt = (x: number) => {
    const { g, hulk, spots } = range('galleon');
    const z = def(hulk, 'hull').height + 3;
    const met = rigMet(hulk, hulk.pos.x - 10, hulk.pos.y - x, hulk.pos.x + 10, hulk.pos.y - x, z);
    return { met, spots, g };
  };
  const inLine = aloftAt(12).met;
  const between = aloftAt(6).met;
  check('above her side a ball meets a mast, and goes between two', inLine !== null && between === null, `in line with one: ${inLine ? 'met' : 'missed'}; between: ${between ? 'met' : 'missed'}`);

  // Every client is told the same holes, and no more than so many are kept.
  const d = range();
  for (let i = 0; i < 40; i++) d.hit(-10 + i / 2, 4, 1.5, 0.01);
  const seen = seenOf(d.g, d.g.local).entities.find((e) => e.id === d.hulk.id)!;
  const size = JSON.stringify(d.hulk.breakage).length;
  check('every client sees her holes where they are, and only the latest are kept', JSON.stringify(seen.breakage) === JSON.stringify(d.hulk.breakage) && d.hulk.breakage.holes.length < 20 && size < 420, `${d.hulk.breakage.holes.length} holes after 40 hits, ${size} bytes`);
}

// Walls: lengths that face any way, join end to end, and keep out whoever walks and whatever is shot.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  for (const m of creatures(g)) remove(m);
  g.creatureSpawns.length = 0;
  addItem(g.player.storage, 'stone', 12);
  const c = g.person;
  const at = { x: HOME.spawn.x - 3.3, y: HOME.spawn.y - 14.6 };
  // The first lies east and west where it is put, off the grid. The second is set down turned, with an end near the first's, and is joined to it.
  const first = placeGhost(g, 'wall', at.x, at.y, undefined, undefined, 0)!;
  const eastEnd = { x: at.x + 2, y: at.y };
  const turned = Math.PI / 2;
  const second = placeGhost(g, 'wall', eastEnd.x + 0.4, eastEnd.y - 2.3, undefined, undefined, turned)!;
  const joined = !!second && Math.abs(second.x - eastEnd.x) < 1e-9 && Math.abs(second.y - (eastEnd.y - 2)) < 1e-9 && second.rot === turned;
  const third = placeGhost(g, 'wall', at.x + 4.2, at.y + 0.3, undefined, undefined, 0);
  const inLine = !!third && Math.abs(third.x - (at.x + 4)) < 1e-9 && Math.abs(third.y - at.y) < 1e-9;
  // One laid across another, or on top of it, is refused, and so is one in the sea.
  const across = checkPlacement(g, 'wall', at.x, at.y, undefined, Math.PI / 2);
  const onTop = checkPlacement(g, 'wall', at.x + 0.3, at.y, undefined, 0);
  const wet = checkPlacement(g, 'wall', HOME.bay.x, HOME.bay.y, undefined, 0);
  const farOff = checkPlacement(g, 'wall', at.x, at.y - 20, c.pos, 0);
  check('lengths of wall face any way and join end to end; one across another, in the sea or out of reach is refused', first.x === at.x && first.rot === 0 && joined && inLine && !across.ok && !onTop.ok && !wet.ok && wet.reason === 'Must stand on dry land' && !farOff.ok, `first at (${(first.x - at.x).toFixed(1)}, ${(first.y - at.y).toFixed(1)}); second joined at its end: ${joined}; third in line: ${inLine}; across: "${across.reason}"; on top: "${onTop.reason}"; in the bay: "${wet.reason}"; 20 m off: "${farOff.reason}"`);

  // Built of stone from the ship, they are in the way: of someone walking, and of a shot.
  for (let i = 0; i < 20 / STEP && !(first.built && second.built && third!.built); i++) tick(g, { turn: 0 }, STEP);
  tick(g, { turn: 0 }, STEP);
  const stoneLeft = g.player.storage.items.stone ?? 0;
  putAshore(c, at.x, at.y + 4, -Math.PI / 2);
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0, moveX: 0, moveY: -1 }, STEP);
  const held = Math.abs(c.pos.y - (at.y + 0.5 + PERSON_RADIUS)) < 0.01;
  const shot = firstObstacleBetween(g, at.x, at.y + 4, at.x, at.y - 4, 'shot');
  const corner = distanceToNearestObstacle(g, eastEnd.x - 0.2, eastEnd.y - 0.2, 'ground');
  const picked = pickAt(g, at.x - 1, at.y + 0.2);
  check('a built wall costs stone, stops whoever walks into it and whatever is shot at it, and can be picked', first.built && second.built && third!.built && stoneLeft === 6 && held && shot?.id === first.id && corner < 0 && picked?.kind === 'building' && picked.id === first.id, `all three built: ${first.built && second.built && third!.built}; ${stoneLeft} stone left of 12; stopped at its face: ${held}; a shot across it meets it: ${shot?.id === first.id}; no gap at the corner: ${corner < 0}`);
}

process.exit(failures ? 1 : 0);
