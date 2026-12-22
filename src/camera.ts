import type { Viewport } from './render/frame.ts';

// The camera, as plain numbers, and the two questions asked of it: where on the screen a place in
// the world is, and what place in the world is under a point of the screen. Heights are in metres
// above the sea.

export interface Camera {
  /** The place it looks at. */
  x: number;
  y: number;
  /** How high that place is above the sea, in metres. The flat view takes no notice of it. */
  z: number;
  /** Pixels per metre, at the place it looks at. In 3D a bigger number is a camera that is nearer. */
  zoom: number;
  /** The way it looks, in radians, as headings are: 0 is east, and a quarter turn less is north. */
  turn: number;
  /** How far down it looks, in radians: 0 is level, and a quarter turn is straight down. Null is the flat view, straight down with north at the top and nothing nearer than anything else. */
  tilt: number | null;
}

export const NORTH = -Math.PI / 2;
/** How much of the world the 3D camera takes in from top to bottom, in radians. */
export const FIELD = (50 * Math.PI) / 180;
/** The camera may not go lower than this, nor quite overhead, where it could not tell which way is up. */
export const TILT_MIN = 0.1;
export const TILT_MAX = 1.5;
/** Pointing at the sky, or nearly, is pointing this far off, in metres. */
const FURTHEST = 3000;

type Vec = [x: number, y: number, z: number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The 3D camera laid out: where its eye is, and which ways are forward, right and up for it. */
export function eyeOf(cam: Camera, view: Viewport): { eye: Vec; forward: Vec; right: Vec; up: Vec; k: number } {
  const tilt = cam.tilt ?? Math.PI / 2;
  const [fx, fy] = [Math.cos(cam.turn), Math.sin(cam.turn)];
  const [level, down] = [Math.cos(tilt), Math.sin(tilt)];
  /** Pixels to a metre, a metre from the eye. */
  const k = view.height / 2 / Math.tan(FIELD / 2);
  const off = k / cam.zoom;
  const forward: Vec = [fx * level, fy * level, -down];
  return { eye: [cam.x - forward[0] * off, cam.y - forward[1] * off, cam.z - forward[2] * off], forward, right: [-fy, fx, 0], up: [fx * down, fy * down, level], k };
}

/** Where a place in the world is on the screen, in CSS pixels, and how many pixels a metre is there. Something behind the camera is given as far below the screen. */
export function toScreen(cam: Camera, view: Viewport, x: number, y: number, z = 0): { x: number; y: number; scale: number } {
  if (cam.tilt === null) return { x: (x - cam.x) * cam.zoom + view.width / 2, y: (y - cam.y) * cam.zoom + view.height / 2, scale: cam.zoom };
  const { eye, forward, right, up, k } = eyeOf(cam, view);
  const v: Vec = [x - eye[0], y - eye[1], z - eye[2]];
  const depth = dot(v, forward);
  if (depth < 1) return { x: view.width / 2 + dot(v, right) * 100, y: view.height * 50, scale: 0 };
  const scale = k / depth;
  return { x: view.width / 2 + dot(v, right) * scale, y: view.height / 2 - dot(v, up) * scale, scale };
}

/** The line of sight through a point of the screen: from the eye, along `way`. */
export function sightThrough(cam: Camera, view: Viewport, sx: number, sy: number): { eye: Vec; way: Vec } {
  const { eye, forward, right, up, k } = eyeOf(cam, view);
  const [a, b] = [sx - view.width / 2, view.height / 2 - sy];
  const way = [0, 1, 2].map((i) => forward[i] * k + right[i] * a + up[i] * b) as Vec;
  return { eye, way };
}

/** The place in the world under a point of the screen, at a height above the sea. */
export function toWorld(cam: Camera, view: Viewport, sx: number, sy: number, z = 0): { x: number; y: number } {
  if (cam.tilt === null) return { x: cam.x + (sx - view.width / 2) / cam.zoom, y: cam.y + (sy - view.height / 2) / cam.zoom };
  const { eye, way } = sightThrough(cam, view, sx, sy);
  const level = Math.hypot(way[0], way[1]) || 1e-9;
  const far = way[2] < 0 ? Math.min(FURTHEST, ((z - eye[2]) / way[2]) * level) : FURTHEST;
  return { x: eye[0] + (way[0] / level) * far, y: eye[1] + (way[1] / level) * far };
}
