import { NORTH } from './camera.ts';
import type { Camera } from './camera.ts';
import type { Viewport } from './render/frame.ts';
import { playerById } from './sim/game.ts';
import type { Player, World } from './sim/game.ts';
import type { Ref } from './sim/inspect.ts';
import type { Container } from './sim/components/storage.ts';
import type { KindId } from './sim/kinds.ts';
import type { Toast } from './toasts.ts';
import { mode } from './view.ts';

// Everything the client holds, as one plain value. It is made when the world first arrives (see main.ts).
// It is never changed: each step of a frame returns a new one (see update.ts), built by actions.ts.
// It holds no connection, sound or canvas; those belong to main.ts.

/** What the player has in hand, which decides what a click on the world does: fight, build, or throw. */
export type Hand = 'weapon' | 'hammer' | 'grenade';

/** Which of a ship's guns a click at the helm fires: her guns, her turrets among them, or her torpedo tubes. */
export type Firing = 'gun' | 'tube';

/** The keys that do one thing on a tap and another when held. */
export type HoldKey = 'KeyF';

export interface State {
  /** The size of the view in CSS pixels, and how many device pixels each of them is. */
  readonly viewport: Readonly<Viewport>;

  /** When this frame is, in milliseconds on the page's clock, and how many seconds it is since the last one. */
  readonly now: number;
  readonly dt: number;

  /** The server's latest picture of the world. The client only reads it. */
  readonly world: World;
  /** Who this client is in that world: their ship, their body, their name. Found afresh in each picture. */
  readonly me: Player;

  /** The messages on screen, oldest first. */
  readonly toasts: readonly Toast[];
  /** Sound is off. */
  readonly muted: boolean;

  readonly cam: Readonly<Camera>;
  /** Sailing, walking the deck and walking ashore want different scales, so each remembers its own zoom. */
  readonly zoom: Readonly<{ ship: number; deck: number; foot: number }>;
  /** The mouse, in CSS pixels from the canvas corner. */
  readonly mouse: Readonly<{ x: number; y: number }>;
  /** A world point the cursor is held at whatever the mouse does (debug). */
  readonly pinned: Readonly<{ x: number; y: number }> | null;
  /** Whether what the rules take each ship for is drawn over her (debug): her hull, her guns and her wheel. */
  readonly marks: boolean;

  // What the player has open. None of it is in the world: the server never hears of it except through the commands it leads to.
  /** The chest or storehouse whose contents are on screen. */
  readonly container: Container | null;
  /** The thing whose detail view is open. */
  readonly selected: Ref | null;
  /** The refit screen is open, and `mount` is the mount whose guns it lists, counted as the ship's kind lists them. Null while it is shut. */
  readonly refit: Readonly<{ mount: number | null }> | null;

  /** Which of her guns a click fires at the helm. */
  readonly firing: Firing;
  /** What is in hand. */
  readonly hand: Hand;
  /** What the hammer builds: the piece last chosen for it. */
  readonly piece: KindId;
  /** The way a piece that turns will face when set out, in radians. */
  readonly pieceRot: number;
  /** The hammer's list of pieces is open, to choose one from. */
  readonly menu: boolean;

  // What the player is in the middle of doing.
  /** When each held key went down. */
  readonly holds: ReadonlyMap<HoldKey, number>;
  /** The left button is down on the world: keep swinging. */
  readonly attacking: boolean;
  /** Every key that is down. */
  readonly keys: ReadonlySet<string>;
}

/** The client's state at its first sight of the world: looking straight at the character, with nothing open. */
/** `you` is this client's player id, as the server gave it. `deep` is whether the world is seen in 3D. */
export function defaults(world: World, you: number, viewport: Viewport, now: number, muted: boolean, deep = false): State {
  const me = playerById(world, you)!;
  const zoom = deep ? { ship: 7, deck: 20, foot: 26 } : { ship: 2.6, deck: 9, foot: 14 };
  return {
    viewport,
    now,
    dt: 0,
    world,
    me,
    toasts: [],
    muted,
    cam: { x: me.person.pos.x, y: me.person.pos.y, z: 0, zoom: zoom[mode(me)], turn: NORTH, tilt: deep ? 0.5 : null },
    zoom,
    mouse: { x: 0, y: 0 },
    pinned: null,
    marks: false,
    container: null,
    selected: null,
    refit: null,
    holds: new Map(),
    firing: 'gun',
    hand: 'weapon',
    piece: 'chest',
    pieceRot: 0,
    menu: false,
    attacking: false,
    keys: new Set(),
  };
}
