import type { BuildView } from './build.ts';
import { groundHeight } from './ground.ts';
import { sightThrough, toWorld } from './camera.ts';
import { crewed } from './sim/game.ts';
import type { Player, PlayerInput, World } from './sim/game.ts';
import { hasFitted, hasTurret } from './sim/components/guns.ts';
import { pointInHull, ships } from './sim/components/hull.ts';
import { def } from './sim/kinds.ts';
import type { Ship } from './sim/components/hull.ts';
import { BLAST_RADIUS, canThrow, landing, THROW_RANGE } from './sim/components/thrower.ts';
import { inspect, pickAt } from './sim/inspect.ts';
import type { ActionDef, Info, Ref } from './sim/inspect.ts';
import { checkPlacement } from './sim/components/building.ts';
import type { KindId } from './sim/kinds.ts';
import type { HoldKey, State } from './state.ts';
import { isAboard, isAtHelm, isSwimming } from './sim/components/place.ts';

// Questions asked of the state. Nothing here changes anything.

/** What the player is doing, as far as the view and the keys are concerned. */
export function mode(me: Player): 'ship' | 'deck' | 'foot' {
  const c = me.person;
  return isAtHelm(c) ? 'ship' : isAboard(c) ? 'deck' : 'foot';
}

/** The world point under the cursor. */
export function pointerWorld(s: State): { x: number; y: number } {
  if (s.pinned) return s.pinned;
  // In 3D a ship stands up out of the water, so pointing at her side or her masts is pointing at her, and not at the sea behind.
  const at = shipInSight(s);
  if (at) return at;
  let p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  // Land stands up too, though not steeply: a few guesses at the height there come close enough.
  if (s.cam.tilt !== null) for (let i = 0; i < 4; i++) p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y, Math.max(0, groundHeight(p.x, p.y)));
  return p;
}

/** Above the height of a hull, this much of a ship's length counts as her too: her masts, or what stands on her deck. */
const STANDS = 0.35;

/** The place where the line of sight through the mouse first meets a ship in 3D, or null if it meets none. The ship the player is aboard is looked past. */
function shipInSight(s: State): { x: number; y: number } | null {
  if (s.cam.tilt === null) return null;
  const { eye, way } = sightThrough(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  if (way[2] >= 0) return null;
  let first: { x: number; y: number } | null = null;
  let nearest = Infinity;
  for (const ship of ships(s.world)) {
    if ((ship === s.me.ship && isAboard(s.me.person)) || ship.hull.sinking > 0) continue;
    const { height, length } = def(ship, 'hull');
    const top = height + length * STANDS;
    // From the height of her masts down to the water, a few steps along the line.
    for (let i = 0; i <= 8; i++) {
      const t = (top * (1 - i / 8) - eye[2]) / way[2];
      if (t < 0 || t >= nearest) continue;
      const [x, y] = [eye[0] + way[0] * t, eye[1] + way[1] * t];
      if (!pointInHull(ship, x, y, 0)) continue;
      nearest = t;
      first = { x, y };
      break;
    }
  }
  return first;
}

/** The ship the cursor is on, other than the player's own, or none. */
export function shipAimedAt(s: State): Ship | null {
  const at = pointerWorld(s);
  return ships(s.world).find((ship) => ship !== s.me.ship && ship.hull.sinking === 0 && pointInHull(ship, at.x, at.y, 4 / s.cam.zoom)) ?? null;
}

/** Whatever is under a world point. Small things get a few pixels of grace so they stay clickable zoomed out. */
export function pick(s: State, x: number, y: number): Ref | null {
  return pickAt(s.world, x, y, 4 / s.cam.zoom);
}

/** Where a piece would go if set out at a world point, and whether the rules will let it. The ghost and the click both go by this. */
export function planAt(world: World, me: Player, piece: KindId, x: number, y: number, rot = 0): BuildView {
  const placement = checkPlacement(world, piece, x, y, me.person.pos, rot);
  return { piece, x, y, placement, note: placement.reason, ok: placement.ok };
}

/** What to show of building this frame: with the hammer in hand, its piece where the cursor is. */
export function buildView(s: State): BuildView | null {
  if (s.hand !== 'hammer') return null;
  const { x, y } = pointerWorld(s);
  return planAt(s.world, s.me, s.piece, x, y, s.pieceRot);
}

/** The detail view, as the HUD needs it: what is selected, what to say about it, and what can be done to it. */
export interface DetailView {
  ref: Ref;
  info: Info;
  actions: ActionDef[];
}

/** The detail view to draw, or none if nothing is selected. */
export function drawDetailView(s: State): DetailView | null {
  const ref = s.selected;
  const found = ref && inspect(s.world, ref, s.me);
  return ref && found ? { ref, ...found } : null;
}

/** Where to ring whatever has its detail view open: around it, and never too small to see. None if nothing is selected. */
export function selectionRing(s: State): { x: number; y: number; r: number } | null {
  const found = s.selected && inspect(s.world, s.selected, s.me);
  if (!found) return null;
  return { x: found.info.x, y: found.info.y, r: Math.max(found.info.r, 10 / s.cam.zoom) };
}

/** Does the ship the player has have a torpedo tube fitted? Space launches from them, and does nothing without one. */
export function tubeFitted(s: State): boolean {
  return hasFitted(s.me.ship, 'tube');
}

/**
 * The unit a right click would give an order to: the ship of the player's own whose detail view
 * is open, unless they are aboard her. None if nothing of the kind is selected.
 */
export function orderable(s: State): Ship | null {
  if (s.selected?.kind !== 'ship') return null;
  const ship = ships(s.world).find((o) => o.id === s.selected!.id);
  if (!ship || ship.owner !== s.me.id || ship.hull.sinking > 0 || crewed(s.world, ship)) return null;
  return ship;
}

/**
 * The ship the refit screen is for: the one the player is steering, unless she is sinking. None
 * if they are not at a helm, and then the screen cannot be open.
 */
export function refitting(s: State): Ship | null {
  return isAtHelm(s.me.person) && s.me.ship.hull.sinking === 0 ? s.me.ship : null;
}

/** Are the player's hands their own? Not at the wheel, and not swimming. */
export function handsFree(s: State): boolean {
  const c = s.me.person;
  return !isAtHelm(c) && !isSwimming(c);
}

/** Could the player take a grenade in hand now? They need one, and to be somewhere they can throw from. */
export function hasGrenade(s: State): boolean {
  const c = s.me.person;
  return canThrow(c) && (c.storage.items.grenade ?? 0) > 0;
}

/** What to show while a grenade is in hand: how far it can be thrown, and where it would land and reach. */
export interface ThrowView {
  /** The thrower, and how far round them a grenade can go. */
  x: number;
  y: number;
  range: number;
  /** Where a throw at the mouse would come down, and how far the blast would reach from there. */
  at: { x: number; y: number };
  blast: number;
}

/** The marks to draw for the grenade in hand, or none if there is not one. */
export function throwView(s: State): ThrowView | null {
  if (s.hand !== 'grenade') return null;
  const c = s.me.person;
  const mouse = pointerWorld(s);
  return { x: c.pos.x, y: c.pos.y, range: THROW_RANGE, at: landing(c, mouse.x, mouse.y), blast: BLAST_RADIUS };
}

/** How long a key must be held for its hold to count, in milliseconds. */
export const HOLD_MS = 450;

/** How far through its hold a key is, 0..1, for the HUD to show filling up. 0 if it is not being held. */
export function holdFraction(s: State, key: HoldKey): number {
  const since = s.holds.get(key);
  return since === undefined ? 0 : Math.min(1, (s.now - since) / HOLD_MS);
}

/** The held keys that have now been held long enough for their hold to count. */
export function dueHolds(s: State): HoldKey[] {
  return [...s.holds].filter(([, since]) => s.now - since >= HOLD_MS).map(([key]) => key);
}

function axis(keys: ReadonlySet<string>, neg: string[], pos: string[]): number {
  return (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);
}

/** The controls as they are held right now. The same keys steer the ship at the helm and move the character off it. */
export function readInput(s: State): PlayerInput {
  const x = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const y = axis(s.keys, ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  const c = s.me.person;
  // At the helm her turrets, if she has any, follow the cursor.
  if (isAtHelm(c)) return hasTurret(s.me.ship) ? { turn: x, aimAt: pointerWorld(s) } : { turn: x };
  // Aim from the character toward the cursor, in world terms.
  const at = pointerWorld(s);
  // Up on the screen is the way the camera looks, which in the flat view is north.
  const { turn, tilt } = s.cam;
  const [moveX, moveY] = tilt === null ? [x, y] : [-y * Math.cos(turn) - x * Math.sin(turn), -y * Math.sin(turn) + x * Math.cos(turn)];
  return { turn: 0, moveX, moveY, attack: s.attacking, aim: s.attacking ? Math.atan2(at.y - c.pos.y, at.x - c.pos.x) : undefined };
}
