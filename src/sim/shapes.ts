// Shapes: regions of the flat world that can say how far any point is from their edge.
// Land is made of them, and so in time is the ground taken up by anything that blocks the
// way. A shape is plain data, so it can be written out by hand, saved, or sent.
//
// The one question asked of a shape is the distance from a point to its edge: more than
// nothing outside it, less than nothing inside. The formulas are Inigo Quilez's
// (iquilezles.org/articles/distfunctions2d). A new kind of shape is a new row in `Shape`
// and a new case in `distanceToShape`.

/** A round shape. */
export interface Circle {
  shape: 'circle';
  x: number;
  y: number;
  r: number;
}

/** A straight line with round ends, `r` thick on each side of it: a spit, a wall. */
export interface Capsule {
  shape: 'capsule';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
}

/** A rectangle about its middle, turned to any angle, with its corners rounded off. */
export interface Box {
  shape: 'box';
  x: number;
  y: number;
  /** How long it is along the way it is turned, and how wide across it. */
  length: number;
  width: number;
  /** The way its length runs, in radians. */
  rot: number;
  /** The radius of its corners. Nothing for square ones. */
  round: number;
}

/** Any outline of straight edges, given as its corners in order, either way round. */
export interface Polygon {
  shape: 'polygon';
  points: [number, number][];
}

/** One ripple in the edge of a blob: `k` waves round it, each `amp` of its radius high. */
export interface Ripple {
  k: number;
  amp: number;
  phase: number;
}

/** A circle whose radius ripples as you go round it: the shape every island has had so far. */
export interface Blob {
  shape: 'blob';
  x: number;
  y: number;
  r: number;
  ripples: Ripple[];
}

/**
 * Several shapes taken as one: everywhere inside any of `add` that is not inside any of `cut`.
 * An island with a bay is a blob added and a circle cut.
 *
 * A shape that is cut should cross the edge of what it is cut from squarely, and go well past
 * it. Where the edge of a cut runs along just outside the land, the open water between the
 * two measures as nearer a shore than it is.
 */
export interface Compound {
  shape: 'compound';
  add: Shape[];
  cut: Shape[];
  /**
   * How far from where two of its shapes meet the corner between them is rounded off, in
   * metres. Nothing leaves the corners sharp.
   */
  blend: number;
}

export type Shape = Circle | Capsule | Box | Polygon | Blob | Compound;

/** How far from its middle the edge of a blob lies, in a given direction. */
export function blobRadius(b: Blob, angle: number): number {
  let f = 1;
  for (const h of b.ripples) f += h.amp * Math.sin(h.k * angle + h.phase);
  return b.r * f;
}

/** The lesser of two distances, eased from one to the other where they are within `blend` of each other. */
function lesser(a: number, b: number, blend: number): number {
  if (blend <= 0) return Math.min(a, b);
  const h = Math.max(blend - Math.abs(a - b), 0) / blend;
  return Math.min(a, b) - (h * h * blend) / 4;
}

/** How far a point is from the nearest point of a line from (x0, y0) to (x1, y1). */
function distanceToLine(x0: number, y0: number, x1: number, y1: number, x: number, y: number): number {
  const ax = x1 - x0;
  const ay = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * ax + (y - y0) * ay) / (ax * ax + ay * ay || 1)));
  return Math.hypot(x - x0 - ax * t, y - y0 - ay * t);
}

/**
 * How far a point is from the edge of a shape, in metres: more than nothing outside it, less
 * than nothing inside. For a blob this is measured along the line to its middle, which is
 * right at the edge and a little long far from it. For a compound it is right at the edge and
 * a little short near where its shapes meet.
 */
export function distanceToShape(s: Shape, x: number, y: number): number {
  switch (s.shape) {
    case 'circle':
      return Math.hypot(x - s.x, y - s.y) - s.r;
    case 'capsule':
      return distanceToLine(s.x0, s.y0, s.x1, s.y1, x, y) - s.r;
    case 'box': {
      // The point as the box sees it, with the box lying along x, folded into one quarter.
      const c = Math.cos(s.rot);
      const n = Math.sin(s.rot);
      const dx = x - s.x;
      const dy = y - s.y;
      const qx = Math.abs(dx * c + dy * n) - (s.length / 2 - s.round);
      const qy = Math.abs(-dx * n + dy * c) - (s.width / 2 - s.round);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - s.round;
    }
    case 'polygon': {
      // The nearest edge gives the distance. A line from the point out to the right crosses
      // the outline an odd number of times if the point is inside.
      let least = Infinity;
      let inside = false;
      const p = s.points;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [xi, yi] = p[i];
        const [xj, yj] = p[j];
        least = Math.min(least, distanceToLine(xi, yi, xj, yj, x, y));
        if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
      }
      return inside ? -least : least;
    }
    case 'compound': {
      // Inside what is added is whichever of them is nearest. Cutting a shape out turns its
      // distance about: inside it counts as outside.
      let d = Infinity;
      for (const a of s.add) d = lesser(d, distanceToShape(a, x, y), s.blend);
      for (const c of s.cut) d = -lesser(-d, distanceToShape(c, x, y), s.blend);
      return d;
    }
    case 'blob': {
      const dx = x - s.x;
      const dy = y - s.y;
      return Math.hypot(dx, dy) - blobRadius(s, Math.atan2(dy, dx));
    }
  }
}

/** How far apart the two points are that `directionAwayFromShape` measures between, in metres. */
const NUDGE = 0.01;

/**
 * Which way to go from a point to get further from a shape, or further out of it: a vector
 * one metre long, along which `distanceToShape` grows fastest. On the edge it points straight
 * out. (0, 0) at a point that is as far from the edge as it can be, such as the middle of a circle.
 */
export function directionAwayFromShape(s: Shape, x: number, y: number): { x: number; y: number } {
  let dx: number;
  let dy: number;
  if (s.shape === 'circle' || s.shape === 'blob') {
    // Straight out from the middle. For a blob that is not quite square to its edge.
    dx = x - s.x;
    dy = y - s.y;
  } else {
    // For the rest, measured: how the distance changes a step to either side.
    dx = distanceToShape(s, x + NUDGE, y) - distanceToShape(s, x - NUDGE, y);
    dy = distanceToShape(s, x, y + NUDGE) - distanceToShape(s, x, y - NUDGE);
  }
  const d = Math.hypot(dx, dy);
  return d < 1e-9 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d };
}
