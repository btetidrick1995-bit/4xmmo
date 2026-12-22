import * as THREE from 'three';
import { groundHeight, PIER_HEIGHT, standHeight } from '../ground.ts';
import type { BuildingEntity } from '../sim/components/building.ts';
import type { CreatureEntity } from '../sim/components/creature.ts';
import { heightOf } from '../sim/components/flight.ts';
import type { Ship } from '../sim/components/hull.ts';
import { deckPosition, isAboard, isSwimming } from '../sim/components/place.ts';
import type { Person } from '../sim/components/place.ts';
import type { With } from '../sim/entities.ts';
import type { World } from '../sim/game.ts';
import { HARBOR_TIERS, PIER_ASHORE, PIER_WIDTH } from '../sim/islands.ts';
import type { Pier } from '../sim/islands.ts';
import { ITEMS, wieldedItem } from '../sim/items.ts';
import { def, kindDef } from '../sim/kinds.ts';
import type { KindId } from '../sim/kinds.ts';
import { hash2 } from '../sim/math.ts';
import { BALL, CONE, CUBE, LUMP, matrix, near, POST, ROOF, within } from './brush.ts';
import type { Brush } from './brush.ts';
import { colour } from './batches.ts';
import { deckUnder, shipMatrix } from './ship.ts';

// The painters of everything smaller than a ship: who walks, what lives wild, what grows, what
// is built, what lies loose and what flies.

const SKIN = '#e1b48c';
const WOOD = '#8a6238';
const DARK = '#3a2616';

/** Someone, on the ground, in the water or on a deck. `ship` is the one they are aboard. */
export function paintPerson(b: Brush, world: World, c: Person, ship: Ship | undefined, coat: string): void {
  if (!near(b, c.pos, 500)) return;
  let base: THREE.Matrix4;
  if (ship) {
    const on = deckPosition(c, ship);
    base = shipMatrix(ship, b.t).multiply(matrix(on.x, on.y, deckUnder(ship, on.x), c.heading - ship.heading));
  } else base = matrix(c.pos.x, c.pos.y, isSwimming(c) ? -1.25 : standHeight(world, c.pos.x, c.pos.y), c.heading);
  const put = within(b, base);
  const going = c.place.at === 'deck' ? Math.hypot(c.place.vx, c.place.vy) > 0.3 : c.place.at !== 'helm' && Math.hypot(c.motion.vx, c.motion.vy) > 0.3;
  const step = going ? Math.sin(b.t * 14) * 0.28 : 0;
  put(CUBE, '#2b2118', step, -0.17, 0.35, [0.24, 0.7, 0.22]);
  put(CUBE, '#2b2118', -step, 0.17, 0.35, [0.24, 0.7, 0.22]);
  put(POST, coat, 0, 0, 0.65, [0.27, 0.8, 0.4]);
  put(BALL, SKIN, 0.03, 0, 1.68, 0.25);
  put(POST, DARK, 0, 0, 1.78, [0.42, 0.07, 0.42]);
  put(POST, DARK, 0, 0, 1.82, [0.24, 0.2, 0.24]);
  // Hands: the one that strikes goes out and back.
  const item = isAboard(c) ? null : wieldedItem(c.storage);
  const weapon = item ? ITEMS[item].weapon : undefined;
  const p = isAboard(c) ? 1 : Math.min(1, c.fighter.sinceSwing / 0.4);
  const out = p < 1 ? Math.sin(p * Math.PI) * 0.6 : 0;
  put(BALL, SKIN, 0.4 - step * 0.6, -0.42, 1.1, 0.13);
  put(BALL, SKIN, 0.4 + out + step * 0.6, 0.42, 1.1, 0.13);
  if (!weapon) return;
  const hand = 0.45 + out;
  if (weapon.style === 'gun') {
    put(CUBE, DARK, hand, 0.42, 1.14, [0.35, 0.13, 0.09]);
    put(CUBE, '#3c4048', hand + 0.45, 0.42, 1.2, [item === 'pistol' ? 0.5 : 1.0, 0.08, 0.08]);
  } else if (weapon.style === 'bow') put(CUBE, '#6b4a2c', hand, 0.42, 1.15, [0.06, 1.4, 0.06]);
  else {
    // A blade or a haft is held up at rest and comes down with the blow.
    const tip = 0.9 - (p < 1 ? Math.sin(p * Math.PI) * 1.2 : 0);
    put(CUBE, weapon.style === 'blunt' ? '#6b4a2c' : '#c9ced4', hand + Math.cos(tip) * 0.45, 0.42, 1.1 + Math.sin(tip) * 0.45, [0.9, 0.09, 0.05], 0, tip);
    if (weapon.style === 'blunt') put(LUMP, '#8b9096', hand + Math.cos(tip) * 0.95, 0.42, 1.1 + Math.sin(tip) * 0.95, 0.18);
  }
}

export function paintCreature(b: Brush, world: World, e: CreatureEntity): void {
  if (!near(b, e.pos, 500)) return;
  const c = def(e, 'creature');
  const hurt = e.health.sinceHurt < 0.12;
  // It rears back and reddens before it strikes, so that you can see it coming.
  const wind = e.creature.state === 'windup' ? 1 - e.creature.timer / c.windup : 0;
  const going = e.creature.state === 'chase' || e.creature.state === 'return';
  const r = def(e, 'body').radius;
  const step = going ? Math.sin(b.t * 16 + e.id) : 0;
  const tint = (plain: string, angry: string) => (hurt ? '#fbe9e2' : wind > 0 ? angry : plain);
  if (e.kind === 'gull') {
    const beat = wind > 0 ? -0.6 : Math.sin(b.t * (going ? 11 : 6) + e.id) * 0.5;
    const put = within(b, matrix(e.pos.x, e.pos.y, Math.max(0, groundHeight(e.pos.x, e.pos.y)) + 2.6 - wind * 1.3, e.heading));
    const body = tint('#eef1f0', '#f0b8a8');
    put(BALL, body, 0, 0, 0, [0.5, 0.2, 0.2]);
    put(BALL, body, 0.45, 0, 0.12, 0.15);
    put(CONE, '#e0a03c', 0.56, 0, 0.1, [0.06, 0.25, 0.06], 0, -Math.PI / 2);
    for (const s of [-1, 1]) put(CUBE, '#aab4ba', -0.05, s * 0.55, 0.05 + beat * 0.25, [0.32, 0.05, 1], 0, 0, -s * beat);
    return;
  }
  const put = within(b, matrix(e.pos.x, e.pos.y, standHeight(world, e.pos.x, e.pos.y), e.heading, 1 + wind * 0.18));
  if (e.kind === 'boar') {
    const hide = tint('#6b4a36', '#8a4a34');
    put(BALL, hide, -0.1, 0, r * 0.85, [r * 1.2, r * 0.7, r * 0.62]);
    put(CUBE, '#3a2a20', -0.15, 0, r * 1.5, [r * 1.5, 0.18, 0.12]);
    put(BALL, hide, r * 1.05, 0, r * 0.85, [r * 0.55, r * 0.45, r * 0.42]);
    put(CUBE, '#c98f7c', r * 1.6, 0, r * 0.75, [0.16, 0.24, 0.28]);
    for (const s of [-1, 1]) {
      put(CONE, '#efe6d0', r * 1.45, s * 0.2, r * 0.75, [0.06, 0.32, 0.06], 0, 0.4);
      for (const f of [-1, 1]) put(CUBE, '#3a2a20', f * r * 0.65 + step * s * f * 0.16, s * r * 0.35, 0.22, [0.17, 0.5, 0.17]);
    }
    return;
  }
  const shell = tint('#c4543c', '#e0452c');
  put(BALL, shell, 0, 0, r * 0.55, [r * 0.75, r * 0.38, r]);
  for (const s of [-1, 1]) {
    put(BALL, shell, r * (0.85 + wind * 0.25), s * r * 0.8, r * 0.6 + wind * 0.3, [r * 0.36, r * 0.24, r * 0.24]);
    put(BALL, '#14181c', r * 0.65, s * r * 0.25, r * 0.95, 0.08);
    for (const f of [-1, 0, 1]) put(CUBE, '#9c3f2c', f * r * 0.45 + step * s * 0.1, s * r * 1.1, r * 0.25, [0.08, 0.08, r * 0.8], 0, 0, s * 0.5);
  }
}

const PINES = ['#37483f', '#2f4039', '#40503f'];
const LEAVES = ['#b5803f', '#a8713a', '#7c8248'];

export function paintTree(b: Brush, e: With<'pos'>): void {
  if (!near(b, e.pos, 1500)) return;
  const r = hash2(e.pos.x, e.pos.y, 5);
  const size = 0.8 + hash2(e.pos.x, e.pos.y, 6) * 0.5;
  const put = within(b, matrix(e.pos.x, e.pos.y, groundHeight(e.pos.x, e.pos.y) - 0.3, r * 6.3, size));
  // Broad trees grow in stands of their own among the pines.
  if (Math.sin(e.pos.x * 0.021) + Math.cos(e.pos.y * 0.019) > 1.1) {
    put(POST, '#a89c86', 0, 0, 0, [0.35, 4, 0.35]);
    put(LUMP, LEAVES[Math.floor(r * 3)], 0, 0, 5.2, [2.8, 2.4, 2.8]);
    return;
  }
  const green = PINES[Math.floor(r * 3)];
  put(POST, '#4a3b2e', 0, 0, 0, [0.32, 2.2, 0.32]);
  put(CONE, green, 0, 0, 1.7, [2.6, 4.6, 2.6]);
  put(CONE, green, 0, 0, 4.5, [1.8, 4.2, 1.8]);
}

export function paintRock(b: Brush, e: With<'pos'>): void {
  if (!near(b, e.pos, 900)) return;
  const r = hash2(e.pos.x, e.pos.y, 5);
  b.batches.put(LUMP, matrix(e.pos.x, e.pos.y, groundHeight(e.pos.x, e.pos.y) + 0.4, r * 6.3, [1.5, 1 + r * 0.5, 1.3]), colour(r > 0.5 ? '#7c7682' : '#8b8b85'));
}

/** A walk of planks on piles, from the beach out over the water. */
function planks(put: ReturnType<typeof within>, length: number, width: number): void {
  for (let x = 0.5; x < length; x += 1) put(CUBE, Math.floor(x) % 3 ? '#a07a4c' : '#8f6b42', x, 0, PIER_HEIGHT - 0.1, [0.94, 0.2, width]);
  for (let x = 2; x < length; x += 6) for (const s of [-1, 1]) put(POST, '#5b4329', x, s * (width / 2 - 0.15), -5, [0.22, 5 + PIER_HEIGHT + 0.7, 0.22]);
}

export function paintPier(b: Brush, p: Pier): void {
  if (!near(b, { x: p.x0, y: p.y0 }, 1500)) return;
  planks(within(b, matrix(p.x0, p.y0, 0, Math.atan2(p.y1 - p.y0, p.x1 - p.x0))), Math.hypot(p.x1 - p.x0, p.y1 - p.y0), p.width);
}

export function paintBuilding(b: Brush, e: BuildingEntity): void {
  const kind = kindDef(e.kind);
  if (!near(b, e.pos, 1500)) return;
  // A pier that stands is painted with the harbours. Only what is planned for it is a ghost here.
  const plan = !e.building.built ? e.kind : e.building.upgrade;
  if (plan) paintGhost(b, plan, { ...e.pos, rot: e.heading }, '#8fd0ff');
  if (!e.building.built || kind.pier) return;
  const [w, h] = kind.footprint!.size;
  const put = within(b, matrix(e.pos.x, e.pos.y, groundHeight(e.pos.x, e.pos.y), kind.building!.turns ? e.heading : 0));
  if (kind.building!.turns) {
    put(CUBE, '#8f8d86', 0, 0, 0.7, [w, 2.4, h]);
    for (const s of [-1, 1]) for (let x = -w / 2 + 0.5; x < w / 2; x += 1.33) put(CUBE, '#a5a39b', x, s * (h / 2 - 0.14), 2.1, [0.75, 0.5, 0.28]);
  } else if (kind.supply) {
    const tier = e.kind === 'storehouse' ? 1 : e.kind === 'storehouse-2' ? 2 : 3;
    const high = 2.4 + tier * 0.6;
    put(CUBE, '#9a6b3c', 0, 0, high / 2 - 0.5, [w, high + 1, h]);
    put(ROOF, '#6f4a30', 0, 0, high, [w + 0.8, 2.2, h + 1]);
    put(CUBE, DARK, 0, h / 2, 1.1, [2, 2.2, 0.12]);
    for (let i = 0; i < tier; i++) put(CUBE, '#d8a93a', -w / 2 + 0.7 + i * 0.7, 0, high / 2, [0.35, high, h + 0.12]);
  } else {
    put(CUBE, WOOD, 0, 0, 0.35, [w, 0.7, h]);
    put(CUBE, '#5b3a21', 0, 0, 0.75, [w + 0.06, 0.16, h + 0.06]);
    put(CUBE, '#d8a93a', 0, h / 2, 0.62, [0.2, 0.26, 0.08]);
  }
}

/** A building that is not there yet, as something to be seen through. */
export function paintGhost(b: Brush, kind: KindId, at: { x: number; y: number; rot: number }, tint: string): void {
  const k = kindDef(kind);
  const [w, h] = k.footprint!.size;
  const c = colour(tint);
  if (k.pier) {
    const { length } = HARBOR_TIERS[k.pier.tier];
    const mid = (length - PIER_ASHORE) / 2;
    b.batches.putSoft(CUBE, matrix(at.x + Math.cos(at.rot) * mid, at.y + Math.sin(at.rot) * mid, PIER_HEIGHT, at.rot, [length + PIER_ASHORE, 0.3, PIER_WIDTH]), c, 0.45);
    return;
  }
  const high = k.supply ? 3 : k.building!.turns ? 2 : 0.8;
  b.batches.putSoft(CUBE, matrix(at.x, at.y, groundHeight(at.x, at.y) + high / 2, k.building!.turns ? at.rot : 0, [w, high, h]), c, 0.45);
}

/** Loose goods: a crate banded in their colour, a bundle, or a weapon. */
export function paintDrop(b: Brush, world: World, e: With<'pos' | 'stack'>): void {
  if (!near(b, e.pos, 900)) return;
  const item = ITEMS[e.stack.item];
  const land = groundHeight(e.pos.x, e.pos.y) > 0.05;
  const bob = land ? 0 : Math.sin(b.t * 2 + e.id) * 0.12;
  // It comes up out of nothing, and dwindles in its last seconds.
  const fade = Math.max(0.01, Math.min(1, (def(e, 'stack').life - e.stack.age) / 10, e.stack.age / 0.4));
  const size = (item.bulk ? 1.5 + 0.12 * e.stack.qty : 1) * fade;
  const put = within(b, matrix(e.pos.x, e.pos.y, (land ? standHeight(world, e.pos.x, e.pos.y) : 0) + bob, e.id * 1.7, size, bob * 0.4, bob * 0.5));
  const own = `rgb(${item.color})`;
  if (item.bulk) {
    put(CUBE, WOOD, 0, 0, 0.3, [1, 0.8, 1]);
    put(CUBE, own, 0, 0, 0.3, [1.04, 0.84, 0.34]);
  } else if (item.weapon) {
    if (!land) put(CUBE, WOOD, 0, 0, 0, [1.4, 0.16, 0.6]);
    put(CUBE, own, 0.2, 0, 0.2, [1, 0.08, 0.14]);
    put(CUBE, DARK, -0.4, 0, 0.2, [0.3, 0.1, 0.12]);
  } else put(LUMP, own, 0, 0, 0.25, 0.35);
}

type Flying = With<'pos' | 'motion' | 'flight'>;
/** The way something in flight is going, and how steeply up or down. */
function going(e: Flying): { way: number; pitch: number; high: number } {
  const [now, soon] = [heightOf(e.flight), heightOf(e.flight, e.flight.age + 0.05)];
  return { way: Math.atan2(e.motion.vy, e.motion.vx), pitch: Math.atan2(soon - now, Math.hypot(e.motion.vx, e.motion.vy) * 0.05), high: now };
}

// Shot is drawn bigger than it is, so that it can be followed.
export function paintBall(b: Brush, e: Flying): void {
  b.batches.put(BALL, matrix(e.pos.x, e.pos.y, going(e).high, 0, 0.42), colour('#1c2024'));
}

export function paintShell(b: Brush, e: Flying): void {
  const { way, pitch, high } = going(e);
  const put = within(b, matrix(e.pos.x, e.pos.y, high, way, 1, pitch));
  put(POST, '#b08d4a', -0.7, 0, 0, [0.2, 0.9, 0.2], 0, -Math.PI / 2);
  put(CONE, '#4a4f55', 0.2, 0, 0, [0.2, 0.7, 0.2], 0, -Math.PI / 2);
  b.batches.putSoft(CUBE, matrix(e.pos.x - Math.cos(way) * 3, e.pos.y - Math.sin(way) * 3, high, way, [4.5, 0.12, 0.12], pitch), colour('#ffc86a'), 0.6);
}

/** Just under the water, with its track behind it. */
export function paintTorpedo(b: Brush, e: Flying): void {
  const way = Math.atan2(e.motion.vy, e.motion.vx);
  const put = within(b, matrix(e.pos.x, e.pos.y, 0.02, way));
  put(POST, '#4b545a', -2, 0, 0, [0.28, 3.6, 0.28], 0, -Math.PI / 2);
  put(BALL, '#8e2d24', 1.6, 0, 0, [0.5, 0.28, 0.28]);
  const track = Math.min(26, e.flight.age * Math.hypot(e.motion.vx, e.motion.vy));
  for (let d = 3; d < track; d += 2.2) b.batches.putSoft(BALL, matrix(e.pos.x - Math.cos(way) * d, e.pos.y - Math.sin(way) * d, 0.08, way, [1.2, 0.03, 0.35 + d * 0.03]), colour('#eaf6fa'), 0.6 * (1 - d / track));
}

export function paintGrenade(b: Brush, e: With<'pos' | 'flight'>): void {
  b.batches.put(BALL, matrix(e.pos.x, e.pos.y, Math.max(0, groundHeight(e.pos.x, e.pos.y)) + heightOf(e.flight), 0, 0.18), colour('#1c2024'));
}

/** A pistol ball, an arrow and the like. */
export function paintBullet(b: Brush, world: World, e: With<'pos' | 'motion' | 'flight' | 'bullet'>): void {
  const bow = ITEMS[e.bullet.item].weapon?.style === 'bow';
  b.batches.put(CUBE, matrix(e.pos.x, e.pos.y, standHeight(world, e.pos.x, e.pos.y) + 1.2, Math.atan2(e.motion.vy, e.motion.vx), bow ? [1, 0.06, 0.06] : [0.4, 0.1, 0.1]), colour(bow ? '#4a321c' : '#14181c'));
}
