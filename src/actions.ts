import { eyeOf, TILT_MAX, TILT_MIN } from './camera.ts';
import { groundHeight } from './ground.ts';
import type { Viewport } from './render/frame.ts';
import { playerById } from './sim/game.ts';
import type { GameEvent, World } from './sim/game.ts';
import { clamp, wrapAngle } from './sim/math.ts';
import { def } from './sim/kinds.ts';
import type { Firing, State } from './state.ts';
import { MAX_TOASTS, TOAST_MS, textToast, toastFor } from './toasts.ts';
import type { Toast } from './toasts.ts';
import { refitting, tubeFitted } from './view.ts';

// Every change to the client's state is one of these. Each takes a state and returns the
// next one; none changes the state it is given, and none sends, plays or draws anything.
// Whatever handles a key, a click or a frame decides which to call.

// --- The world ------------------------------------------------------------------

/** A new frame: note the time and the size of the view. A long gap (the tab was hidden, say) counts as a tenth of a second, so nothing leaps. */
export function tick(s: State, now: number, viewport: Viewport): State {
  return { ...s, now, dt: Math.min(0.1, (now - s.now) / 1000), viewport };
}

/** Take the server's picture of the world for this moment, and find this client's player in it. If their gold has changed, a message says so. */
export function takeWorld(s: State, world: World, you: number): State {
  const me = playerById(world, you)!;
  const more = me.gold - s.me.gold;
  const next = { ...s, world, me };
  return more ? say(next, `${more > 0 ? '+' : '−'}${Math.abs(more)} gold: you have ${me.gold}`) : next;
}

/**
 * What is open has to still make sense: a ship with no torpedo tube goes back to firing her guns.
 * The refit screen shuts when the ship begins to sink, and if she has been changed for a kind of
 * ship that has no such mount as the one chosen, it goes back to her first.
 */
export function closeStale(s: State): State {
  const ship = refitting(s);
  const mounts = ship ? def(ship, 'guns').mounts : [];
  const refit = !s.refit || !ship ? null : s.refit.mount !== null && mounts[s.refit.mount] ? s.refit : { mount: mounts.length ? 0 : null };
  return { ...s, firing: tubeFitted(s) ? s.firing : 'gun', refit };
}

/** Put up a message for each thing that has just happened and is worth one, and take down those that have had their time. */
export function news(s: State, events: GameEvent[]): State {
  let toasts = s.toasts;
  for (const e of events) {
    const toast = toastFor(e, s.now);
    if (toast) toasts = shown(toasts, toast);
  }
  // They leave in the order they went up.
  let gone = 0;
  while (gone < toasts.length && s.now - toasts[gone].at > TOAST_MS) gone++;
  return { ...s, toasts: gone ? toasts.slice(gone) : toasts };
}

/** The messages with one more, and the oldest dropped if that is too many. */
function shown(toasts: readonly Toast[], toast: Toast): readonly Toast[] {
  return [...toasts, toast].slice(-MAX_TOASTS);
}

/** Put a line of plain text among the messages on screen. */
export function say(s: State, text: string): State {
  return { ...s, toasts: shown(s.toasts, textToast(text, s.now)) };
}

/** Turn sound off, or back on. */
export function setMuted(s: State, muted: boolean): State {
  return { ...s, muted };
}

// --- What is open ---------------------------------------------------------------

/**
 * Open the refit screen, or put it away. It only opens for a ship that is not
 * sinking, and it opens on her first mount, so that there is always a list of guns to look at.
 */
export function showRefit(s: State, open: boolean): State {
  const ship = open ? refitting(s) : null;
  if (!ship) return { ...s, refit: null };
  return { ...s, refit: { mount: def(ship, 'guns').mounts.length ? 0 : null } };
}

/** Choose the mount whose guns the refit screen lists. Nothing happens if the screen is shut or she has no such mount. */
export function chooseMount(s: State, i: number): State {
  const ship = refitting(s);
  if (!s.refit || !ship || !def(ship, 'guns').mounts[i]) return s;
  return { ...s, refit: { mount: i } };
}

// --- Keys and buttons -----------------------------------------------------------

/** A key has gone down. */
export function keyDown(s: State, code: string): State {
  return { ...s, keys: new Set(s.keys).add(code) };
}

export function keyUp(s: State, code: string): State {
  const keys = new Set(s.keys);
  keys.delete(code);
  return { ...s, keys };
}

/** Choose which of her guns a click fires. */
export function chooseFiring(s: State, firing: Firing): State {
  return { ...s, firing };
}

/** Take every key as let go, for when they can no longer be trusted to be seen coming back up. */
export function releaseKeys(s: State): State {
  return { ...s, keys: new Set() };
}

// --- The mouse and the view -------------------------------------------------------

/** The mouse is somewhere new, in CSS pixels from the canvas corner. */
export function moveMouse(s: State, x: number, y: number): State {
  return { ...s, mouse: { x, y } };
}

/** Ease the view toward where it should be. It leads the ship slightly so you can see where you're going. */
export function updateCamera(s: State): State {
  const { ship } = s.me;
  const { cam } = s;
  const lead = 0.6;
  const k = 1 - Math.exp(-3 * s.dt);
  // It looks at the height of her deck, and is kept from sinking into a hill.
  const { eye } = eyeOf(cam, s.viewport);
  const buried = eye[2] < groundHeight(eye[0], eye[1]) + 1.5;
  return {
    ...s,
    cam: {
      ...cam,
      z: cam.z + (def(ship, 'hull').height - cam.z) * k,
      tilt: buried ? Math.min(TILT_MAX, cam.tilt + s.dt) : cam.tilt,
      x: cam.x + (ship.pos.x + ship.motion.vx * lead - cam.x) * k,
      y: cam.y + (ship.pos.y + ship.motion.vy * lead - cam.y) * k,
      zoom: cam.zoom * Math.pow(s.zoom / cam.zoom, 1 - Math.exp(-4 * s.dt)),
    },
  };
}

/** The scroll wheel: zoom in or out. */
export function zoomBy(s: State, deltaY: number): State {
  return { ...s, zoom: clamp(s.zoom * Math.exp(-deltaY * 0.0015), 1.2, 60) };
}

/** Swing the camera round what it looks at, by how far the mouse was dragged. */
export function turnCamera(s: State, dx: number, dy: number): State {
  const { cam } = s;
  return { ...s, cam: { ...cam, turn: wrapAngle(cam.turn + dx * 0.006), tilt: clamp(cam.tilt + dy * 0.005, TILT_MIN, TILT_MAX) } };
}

/** This zoom, at once (debug). */
export function fixZoom(s: State, z: number): State {
  const zoom = clamp(z || s.zoom, 0.5, 60);
  return { ...s, cam: { ...s.cam, zoom }, zoom };
}
