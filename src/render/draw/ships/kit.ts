import type { Mount } from '../../../sim/components/guns.ts';
import type { Ship } from '../../../sim/components/hull.ts';
import type { GunSize } from '../../../sim/kinds/guns.ts';
import { TAU } from '../../../sim/math.ts';

// The kit: the parts a ship's own drawing is put together from. Outlines from a few points,
// a planked deck, and what stands on one: a gun, a hatch, a capstan, a wheel. Everything here
// draws in the ship's own frame, in metres: x forward of midships, y to starboard.

type Ctx = CanvasRenderingContext2D;

/**
 * A ship's own drawing: what she looks like from above, apart from what moves and what can be
 * changed. Her guns, her sails, her rudder and her pennant are drawn over it by `drawShip`, the
 * same for every ship. Where her guns and her masts stand is read from her row, so that the
 * drawing cannot disagree with it.
 */
export interface ShipDrawing {
  /** Her outline, for the shadow she throws on the water. */
  outline(ship: Ship): Path2D;
  /** Her hull, her deck and what stands on it. `fine` is whether she is seen close enough for small things to show. */
  paint(c: CanvasRenderingContext2D, ship: Ship, fine: boolean): void;
  /** The colour of her sails, where they are not the usual canvas. */
  sail?: string;
  /** A mount of hers with no gun on it, where the plain `gunport` does not suit her. It is drawn as a gun is: from the mount, with +x the way the mount faces. */
  port?(c: CanvasRenderingContext2D, m: Mount): void;
}

/** Points down one side of a hull, bow first: [metres forward of midships, half her breadth there]. */
export type Stations = [number, number][];

/** Numbers that look random and come out the same every time, so a deck is planked the same from frame to frame. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A hull whose sides run straight from each station to the next, for an outline with corners in it. The other side is the mirror of the one given. */
export function cornered(st: Stations): Path2D {
  const p = new Path2D();
  p.moveTo(st[0][0], st[0][1]);
  for (const [x, w] of st) p.lineTo(x, w);
  for (const [x, w] of st.slice().reverse()) p.lineTo(x, -w);
  p.closePath();
  return p;
}

/** A hull whose sides curve through its stations. A last station with breadth is a flat stern; `sharp` brings the bow to a point. */
export function curved(st: Stations, sharp = false): Path2D {
  const p = new Path2D();
  const n = st.length;
  const mirror = st.slice().reverse().map(([x, w]) => [x, -w] as [number, number]);
  const tip = st[0];
  const through = (pts: Stations, before: [number, number], after: [number, number]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = i ? pts[i - 1] : before;
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = i + 2 < pts.length ? pts[i + 2] : after;
      p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
    }
  };
  p.moveTo(tip[0], tip[1]);
  through(st, sharp ? tip : [st[1][0], -st[1][1]], st[n - 1]);
  p.lineTo(mirror[0][0], mirror[0][1]);
  through(mirror, mirror[0], sharp ? tip : [st[1][0], st[1][1]]);
  p.closePath();
  return p;
}

/** The same stations drawn in toward her middle line and along her length, for a deck inside a hull. */
export function inset(st: Stations, alongBy: number, acrossBy: number, shift = 0): Stations {
  return st.map(([x, w]) => [x * alongBy + shift, w * acrossBy]);
}

/** Half her breadth at a point along her, from her stations. */
export function widthAt(st: Stations, x: number): number {
  for (let i = 0; i < st.length - 1; i++) {
    const [x0, w0] = st[i];
    const [x1, w1] = st[i + 1];
    if (x <= x0 && x >= x1) return w0 + ((w1 - w0) * (x0 - x)) / (x0 - x1 || 1);
  }
  return 0;
}

/** Fill a hull so that it looks rounded: darker at her sides than along her middle. */
export function fillHull(c: Ctx, path: Path2D, halfBeam: number, dark: string, mid: string): void {
  const g = c.createLinearGradient(0, -halfBeam, 0, halfBeam);
  g.addColorStop(0, dark);
  g.addColorStop(0.5, mid);
  g.addColorStop(1, dark);
  c.fillStyle = g;
  c.fill(path);
  c.strokeStyle = '#1c120a';
  c.lineWidth = 0.28;
  c.stroke(path);
}

/** A planked deck inside a path, from `aft` to `fore`. `fine` draws the seams and the butts of the planks, which only show close to. */
export function planks(c: Ctx, path: Path2D, fore: number, aft: number, halfBeam: number, base: string, fine: boolean, rnd: () => number): void {
  c.save();
  c.clip(path);
  c.fillStyle = base;
  c.fillRect(aft, -halfBeam, fore - aft, halfBeam * 2);
  if (fine) {
    const plank = 0.34;
    for (let y = -halfBeam; y < halfBeam; y += plank) {
      c.fillStyle = `rgba(60, 35, 10, ${rnd() * 0.07})`;
      c.fillRect(aft, y, fore - aft, plank);
    }
    c.strokeStyle = 'rgba(84, 54, 26, 0.38)';
    c.lineWidth = 0.05;
    c.beginPath();
    for (let y = -halfBeam; y < halfBeam; y += plank) {
      c.moveTo(aft, y);
      c.lineTo(fore, y);
      for (let k = 0; k < (fore - aft) / 5; k++) {
        const x = aft + rnd() * (fore - aft);
        c.moveTo(x, y);
        c.lineTo(x, y + plank);
      }
    }
    c.stroke();
  }
  // The rail throws a little shade on the deck beside it.
  c.strokeStyle = 'rgba(40, 22, 8, 0.28)';
  c.lineWidth = 0.7;
  c.stroke(path);
  c.restore();
  c.strokeStyle = '#2a1a0e';
  c.lineWidth = 0.16;
  c.stroke(path);
}

/** A step up to a higher deck at x, across the deck, with its shade on the lower side: `low` is 1 if that is forward of it, -1 if aft. */
export function step(c: Ctx, path: Path2D, x: number, halfBeam: number, low: 1 | -1): void {
  c.save();
  c.clip(path);
  c.fillStyle = 'rgba(30, 16, 6, 0.3)';
  c.fillRect(low > 0 ? x : x - 0.7, -halfBeam, 0.7, halfBeam * 2);
  c.strokeStyle = '#3a2413';
  c.lineWidth = 0.22;
  c.beginPath();
  c.moveTo(x, -halfBeam);
  c.lineTo(x, halfBeam);
  c.stroke();
  c.restore();
}

/** A short ladder down from a step at x, on the side of it that is lower. */
export function ladder(c: Ctx, x: number, y: number, low: 1 | -1): void {
  const from = low > 0 ? x : x - 1.1;
  c.fillStyle = '#7d5a36';
  c.fillRect(from, y - 0.45, 1.1, 0.9);
  c.strokeStyle = '#3a2413';
  c.lineWidth = 0.06;
  c.beginPath();
  for (let i = 1; i < 4; i++) {
    c.moveTo(from + i * 0.275, y - 0.45);
    c.lineTo(from + i * 0.275, y + 0.45);
  }
  c.stroke();
}

/** The colours of a gun's barrel and of the bands round it, by the metal it is cast in. */
const GUN_METAL = {
  iron: { barrel: '#1b1c20', band: '#2f3138' },
  bronze: { barrel: '#96692a', band: '#d9ac55' },
};

/**
 * A gun on its carriage, drawn about the place it turns: it points along +x, with its muzzle
 * at (length, 0). The caller moves to the mount and turns to the way the gun points first.
 * It is drawn as long as `length` says, so the muzzle is where the rules have it, and as broad
 * as its `size`: the medium gun, two metres long, is the one the numbers below are written for.
 */
export function gun(c: Ctx, length: number, size: GunSize, metal: keyof typeof GUN_METAL): void {
  const { barrel, band } = GUN_METAL[metal];
  c.save();
  // From here x is metres back from the muzzle, for a gun two metres long, and y is across it.
  c.translate(length, 0);
  c.scale(length / 2, (size + 1) / 3);
  c.fillStyle = 'rgba(20, 10, 4, 0.25)';
  c.fillRect(-1.95, -0.6, 1.35, 1.1);
  c.fillStyle = '#7a2e22';
  c.fillRect(-2, -0.48, 1.25, 0.96);
  c.fillStyle = '#3c1711';
  for (const [wx, wy] of [[-1.85, -0.58], [-1.85, 0.44], [-1.25, -0.58], [-1.25, 0.44]]) c.fillRect(wx, wy, 0.34, 0.14);
  c.fillStyle = barrel;
  c.fillRect(-2.15, -0.2, 2.15, 0.4);
  c.fillStyle = band;
  c.fillRect(-0.18, -0.24, 0.16, 0.48);
  c.fillRect(-1.6, -0.24, 0.12, 0.48);
  c.restore();
}

/**
 * An empty mount, where a gun could stand and none does: the bare bed a carriage would sit on,
 * with a ring bolt at each corner for its tackles, and the dark port in the rail that its
 * muzzle would look out of. Drawn as a gun is, about the mount with +x the way it faces, and
 * as big as the biggest gun the mount takes, so that the port is where that gun's muzzle
 * would be.
 */
export function gunport(c: Ctx, size: GunSize): void {
  c.save();
  // The same frame as `gun` for a gun of this size: x is metres back from the muzzle of the medium gun, y across it.
  const length = 1 + size / 2;
  c.translate(length, 0);
  c.scale(length / 2, (size + 1) / 3);
  // The bed, a little lighter than a deck and edged, so it reads as a place kept clear.
  c.fillStyle = 'rgba(232, 210, 170, 0.28)';
  c.fillRect(-2, -0.48, 1.25, 0.96);
  c.strokeStyle = 'rgba(40, 22, 8, 0.6)';
  c.lineWidth = 0.09;
  c.setLineDash([0.22, 0.16]);
  c.strokeRect(-2, -0.48, 1.25, 0.96);
  c.setLineDash([]);
  // The port: a dark gap in the rail, with its lid's frame round it.
  c.fillStyle = '#120b06';
  c.fillRect(-0.42, -0.34, 0.42, 0.68);
  c.strokeStyle = '#6b4a2a';
  c.lineWidth = 0.08;
  c.strokeRect(-0.42, -0.34, 0.42, 0.68);
  // Ring bolts for the tackles.
  c.fillStyle = '#1b1c20';
  for (const [bx, by] of [[-0.62, -0.5], [-0.62, 0.5]]) {
    c.beginPath();
    c.arc(bx, by, 0.09, 0, TAU);
    c.fill();
  }
  c.restore();
}

/** The colours of what a steel ship's guns are made of: the plate of a gunhouse or a mounting, its edges and its shade, and a barrel. */
const STEEL = { plate: '#8d969c', light: '#aeb6bb', edge: '#262b30', barrel: '#33383d' };

/** How far apart the barrels of a turret with more than one are drawn, in metres from the middle of one to the middle of the next. It is what the rules part their shots by. */
const BARREL_GAP = 0.6;

/**
 * A gun turret: a gunhouse with slanted cheeks that turns about the mount, and its barrels
 * reaching out of the front of it side by side. Drawn as `gun` is, about the place it turns,
 * pointing along +x, with its muzzles at (length, ...). The gunhouse is as big as the `size` of
 * the gun, and broad enough for all its barrels.
 */
export function turret(c: Ctx, length: number, size: GunSize, barrels: number): void {
  const k = (size + 1) / 3;
  // Half the breadth of the gunhouse, and how far its back and its front are from the pivot.
  const half = Math.max(1.45 * k, (barrels * BARREL_GAP) / 2 + 0.75);
  const back = -1.7 * k;
  const front = 1.35 * k;
  const house = new Path2D();
  house.moveTo(back, -half * 0.8);
  for (const [x, y] of [[back + 0.5, -half], [front - 0.75, -half], [front, -half * 0.55], [front, half * 0.55], [front - 0.75, half], [back + 0.5, half], [back, half * 0.8]]) house.lineTo(x, y);
  house.closePath();
  // The ring it turns on, a little of which shows round it.
  c.fillStyle = 'rgba(10, 14, 18, 0.35)';
  c.beginPath();
  c.arc(0, 0, half + 0.25, 0, TAU);
  c.fill();
  // The barrels, under the roof of the gunhouse.
  for (let b = 0; b < barrels; b++) {
    const y = (b - (barrels - 1) / 2) * BARREL_GAP;
    c.fillStyle = STEEL.barrel;
    c.fillRect(front - 0.3, y - 0.19, length - front + 0.3, 0.38);
    // The thicker part of the barrel where it leaves the gunhouse.
    c.fillRect(front - 0.3, y - 0.26, 0.8, 0.52);
    c.fillStyle = '#0c0e10';
    c.fillRect(length - 0.14, y - 0.19, 0.14, 0.38);
  }
  c.fillStyle = STEEL.plate;
  c.fill(house);
  c.strokeStyle = STEEL.edge;
  c.lineWidth = 0.14;
  c.stroke(house);
  // The roof, lighter, and the sighting hood on it.
  c.fillStyle = STEEL.light;
  c.fillRect(back + 0.5, -half * 0.62, front - back - 1.2, half * 1.24);
  c.fillStyle = STEEL.edge;
  c.fillRect(back + 0.8, -0.25, 0.5, 0.5);
}

/**
 * A torpedo tube mounting: a pair of long tubes side by side on a turntable. Drawn as `gun` is,
 * about the place it turns, pointing along +x, with the mouths of the tubes at (length, ...).
 * Nothing of it is behind the pivot, so that two can stand back to back across a narrow deck.
 */
export function tube(c: Ctx, length: number, size: GunSize): void {
  const k = (size + 1) / 3;
  // The turntable under the tubes.
  c.fillStyle = 'rgba(10, 14, 18, 0.35)';
  c.beginPath();
  c.arc(1.1 * k, 0, 1.2 * k, 0, TAU);
  c.fill();
  c.fillStyle = STEEL.plate;
  c.beginPath();
  c.arc(1.1 * k, 0, 1.0 * k, 0, TAU);
  c.fill();
  for (const s of [-1, 1]) {
    const y = s * 0.4 * k;
    const w = 0.62 * k;
    c.fillStyle = '#5b646b';
    c.beginPath();
    c.roundRect(0, y - w / 2, length, w, w / 2);
    c.fill();
    c.strokeStyle = STEEL.edge;
    c.lineWidth = 0.07;
    c.stroke();
    // A light line along the top of the tube, the bands round it, and its dark mouth.
    c.fillStyle = STEEL.light;
    c.fillRect(0.3, y - w * 0.14, length - 0.7, w * 0.22);
    c.fillStyle = STEEL.edge;
    for (const x of [length * 0.3, length * 0.62]) c.fillRect(x, y - w / 2, 0.1, w);
    c.fillStyle = '#0c0e10';
    c.beginPath();
    c.arc(length - w * 0.3, y, w * 0.3, 0, TAU);
    c.fill();
  }
  // The seat of the man who trains it, between the tubes at their inboard end.
  c.fillStyle = STEEL.edge;
  c.fillRect(0.1, -0.09 * k, 0.5, 0.18 * k);
}

/** A hatch with a grating over it, across her middle line from `aft` to `fore`. */
export function hatch(c: Ctx, fore: number, aft: number, width: number, fine: boolean): void {
  c.fillStyle = 'rgba(20, 10, 4, 0.25)';
  c.fillRect(aft + 0.12, -width / 2 + 0.15, fore - aft, width);
  c.fillStyle = '#3b2a1b';
  c.fillRect(aft, -width / 2, fore - aft, width);
  if (fine) {
    c.strokeStyle = '#9a744a';
    c.lineWidth = 0.06;
    c.beginPath();
    for (let x = aft + 0.3; x < fore - 0.01; x += 0.3) {
      c.moveTo(x, -width / 2);
      c.lineTo(x, width / 2);
    }
    for (let y = -width / 2 + 0.3; y < width / 2 - 0.01; y += 0.3) {
      c.moveTo(aft, y);
      c.lineTo(fore, y);
    }
    c.stroke();
  }
  c.strokeStyle = '#4a2f1b';
  c.lineWidth = 0.2;
  c.strokeRect(aft, -width / 2, fore - aft, width);
}

/** A capstan: a drum with its bars. */
export function capstan(c: Ctx, x: number, y: number, r = 0.75): void {
  c.fillStyle = 'rgba(20, 10, 4, 0.25)';
  c.beginPath();
  c.arc(x + 0.12, y + 0.15, r, 0, TAU);
  c.fill();
  c.strokeStyle = '#5a3b20';
  c.lineWidth = 0.14;
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.9);
  }
  c.stroke();
  c.fillStyle = '#6e4a29';
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.fillStyle = '#8f6639';
  c.beginPath();
  c.arc(x, y, r * 0.55, 0, TAU);
  c.fill();
}

/** A ship's wheel, seen from above: a bar across her with its spokes' ends. */
export function wheel(c: Ctx, x: number): void {
  c.fillStyle = '#4a2f1b';
  c.fillRect(x - 0.5, -0.22, 0.34, 0.44);
  c.strokeStyle = '#3a2413';
  c.lineWidth = 0.13;
  c.beginPath();
  c.moveTo(x, -1.0);
  c.lineTo(x, 1.0);
  c.stroke();
  c.strokeStyle = '#8f6639';
  c.lineWidth = 0.1;
  c.beginPath();
  c.moveTo(x, -0.72);
  c.lineTo(x, 0.72);
  c.stroke();
  c.fillStyle = '#b98f5e';
  for (const y of [-0.95, -0.48, 0, 0.48, 0.95]) c.fillRect(x - 0.09, y - 0.07, 0.18, 0.14);
}

/** Something that glows: a lantern or a fire, in a colour given as "r, g, b". */
export function glow(c: Ctx, x: number, y: number, rgb: string, r = 0.9): void {
  c.fillStyle = `rgba(${rgb}, 0.28)`;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  c.fillStyle = `rgba(${rgb}, 0.9)`;
  c.beginPath();
  c.arc(x, y, r * 0.3, 0, TAU);
  c.fill();
}
