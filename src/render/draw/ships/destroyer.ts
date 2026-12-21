import type { Mount } from '../../../sim/components/guns.ts';
import { TAU } from '../../../sim/math.ts';
import { curved, fillHull, inset, wheel } from './kit.ts';
import type { ShipDrawing, Stations } from './kit.ts';

// The destroyer: a steel ship of the 1900s. Long and narrow with a sharp bow, a raised forecastle,
// an open bridge with a wheelhouse forward of amidships, two funnels, and a boat on each side
// aft. All grey. Her turrets and her torpedo tubes are drawn over her by `drawShip`, in the
// clear deck forward of her bridge, between her funnels and on her quarterdeck.

/** Her hull, bow first: a fine bow, straight sides and a narrow rounded stern. */
const BODY: Stations = [[28, 0], [26.5, 0.55], [24, 1.25], [21, 1.95], [17.5, 2.6], [13.5, 3.1], [9, 3.4], [4, 3.5], [-8, 3.5], [-15, 3.35], [-21, 3.0], [-25, 2.5], [-27.2, 1.9], [-28, 1.0]];

/** How far forward of midships her forecastle ends and the lower deck begins. */
const BREAK = 13.6;
/** Where her two funnels stand, in metres forward of midships. */
const FUNNELS = [3.6, -7.6];

const SIDE = '#4a535b';
const SIDE_LIT = '#6d767d';
const DECK = '#8b9399';
const FORECASTLE = '#979fa4';
const HOUSE = '#b3babe';
const ROOF = '#cdd2d4';
const EDGE = '#23282d';
const SHADE = 'rgba(10, 14, 18, 0.3)';

/** A box standing on her deck, across her middle line from `aft` to `fore`, with the shade it throws. */
function house(c: CanvasRenderingContext2D, fore: number, aft: number, half: number, colour: string): void {
  c.fillStyle = SHADE;
  c.fillRect(aft + 0.25, -half + 0.3, fore - aft, half * 2);
  c.fillStyle = colour;
  c.fillRect(aft, -half, fore - aft, half * 2);
  c.strokeStyle = EDGE;
  c.lineWidth = 0.12;
  c.strokeRect(aft, -half, fore - aft, half * 2);
}

/** A funnel from above: its casing on the deck, its rim, and the dark of its mouth. */
function funnel(c: CanvasRenderingContext2D, x: number): void {
  house(c, x + 2.1, x - 2.1, 1.25, DECK);
  c.fillStyle = SHADE;
  c.beginPath();
  c.ellipse(x + 0.5, 0.55, 1.7, 1.1, 0, 0, TAU);
  c.fill();
  c.fillStyle = '#596168';
  c.beginPath();
  c.ellipse(x, 0, 1.7, 1.1, 0, 0, TAU);
  c.fill();
  c.strokeStyle = EDGE;
  c.lineWidth = 0.12;
  c.stroke();
  // A band of lighter paint round it, and its mouth.
  c.strokeStyle = '#c9ced1';
  c.lineWidth = 0.16;
  c.beginPath();
  c.ellipse(x, 0, 1.42, 0.86, 0, 0, TAU);
  c.stroke();
  c.fillStyle = '#0b0d0f';
  c.beginPath();
  c.ellipse(x, 0, 1.2, 0.66, 0, 0, TAU);
  c.fill();
}

/** One of her boats, lying fore and aft in its chocks at (x, y). */
function boat(c: CanvasRenderingContext2D, x: number, y: number): void {
  const p = new Path2D();
  p.moveTo(x + 2, y);
  p.quadraticCurveTo(x + 0.9, y - 0.62, x - 1.7, y - 0.5);
  p.lineTo(x - 1.7, y + 0.5);
  p.quadraticCurveTo(x + 0.9, y + 0.62, x + 2, y);
  c.fillStyle = '#e4e0d2';
  c.fill(p);
  c.strokeStyle = EDGE;
  c.lineWidth = 0.1;
  c.stroke(p);
  c.strokeStyle = '#8a6a44';
  c.lineWidth = 0.12;
  c.beginPath();
  for (const t of [-0.9, 0, 0.9]) {
    c.moveTo(x + t, y - 0.42);
    c.lineTo(x + t, y + 0.42);
  }
  c.stroke();
}

/** Her outline and her deck are the same for every destroyer, so they are worked out once. */
let outline: Path2D | null = null;
let deck: Path2D | null = null;

export const destroyer: ShipDrawing = {
  outline() {
    return (outline ??= curved(BODY, true));
  },

  paint(c, ship, fine) {
    const hull = destroyer.outline(ship);
    deck ??= curved(inset(BODY, 0.975, 0.84, -0.15), true);
    fillHull(c, hull, 3.5, SIDE, SIDE_LIT);

    // Her deck: steel, a shade lighter on the forecastle, which stands higher and throws a shade aft of its break.
    c.save();
    c.clip(deck);
    c.fillStyle = DECK;
    c.fillRect(-28, -4, 56, 8);
    c.fillStyle = FORECASTLE;
    c.fillRect(BREAK, -4, 15, 8);
    c.fillStyle = SHADE;
    c.fillRect(BREAK - 0.6, -4, 0.6, 8);
    if (fine) {
      // The seams of her deck plates.
      c.strokeStyle = 'rgba(30, 36, 42, 0.22)';
      c.lineWidth = 0.05;
      c.beginPath();
      for (let x = -26; x < 27; x += 2.4) {
        c.moveTo(x, -4);
        c.lineTo(x, 4);
      }
      c.moveTo(-28, 0);
      c.lineTo(28, 0);
      c.stroke();
    }
    c.strokeStyle = 'rgba(10, 14, 18, 0.3)';
    c.lineWidth = 0.5;
    c.stroke(deck);
    c.restore();
    c.strokeStyle = EDGE;
    c.lineWidth = 0.12;
    c.stroke(deck);
    c.beginPath();
    c.moveTo(BREAK, -3.1 * 0.84);
    c.lineTo(BREAK, 3.1 * 0.84);
    c.stroke();

    // On the forecastle: the capstan, the cables running forward to her anchors, and a breakwater ahead of the forward turret.
    c.strokeStyle = EDGE;
    c.lineWidth = 0.1;
    c.beginPath();
    for (const s of [-1, 1]) {
      c.moveTo(24, s * 0.2);
      c.lineTo(26.2, s * 0.45);
    }
    c.stroke();
    c.fillStyle = '#4c545b';
    c.beginPath();
    c.arc(23.8, 0, 0.42, 0, TAU);
    c.fill();
    c.strokeStyle = HOUSE;
    c.lineWidth = 0.22;
    c.beginPath();
    c.moveTo(21.3, -1.55);
    c.lineTo(22.3, 0);
    c.lineTo(21.3, 1.55);
    c.stroke();

    // The bridge: a deckhouse with an open platform on it where the wheel is, wings out to her sides, and a wheelhouse at the fore end of it.
    house(c, 12.6, 6.4, 2.35, HOUSE);
    house(c, 10.2, 9.2, 3.25, HOUSE);
    wheel(c, 9);
    house(c, 12.4, 10.3, 1.7, ROOF);
    c.fillStyle = '#1b2228';
    c.fillRect(12.1, -1.5, 0.22, 3);
    // Her mast, a pole abaft the bridge, with its yard.
    c.strokeStyle = EDGE;
    c.lineWidth = 0.12;
    c.beginPath();
    c.moveTo(7.1, -1.6);
    c.lineTo(7.1, 1.6);
    c.stroke();
    c.fillStyle = EDGE;
    c.beginPath();
    c.arc(7.1, 0, 0.32, 0, TAU);
    c.fill();

    for (const x of FUNNELS) funnel(c, x);
    if (fine) {
      // Ventilator cowls beside her funnels.
      for (const x of FUNNELS) {
        for (const s of [-1, 1]) {
          c.fillStyle = HOUSE;
          c.beginPath();
          c.arc(x - 2.6, s * 1.7, 0.36, 0, TAU);
          c.fill();
          c.fillStyle = '#0b0d0f';
          c.beginPath();
          c.arc(x - 2.5, s * 1.7, 0.2, 0, TAU);
          c.fill();
        }
      }
    }

    // Aft: a low deckhouse with a searchlight on it, and a boat on each side.
    house(c, -11.2, -13.6, 1.3, HOUSE);
    c.fillStyle = '#dfe9ee';
    c.beginPath();
    c.arc(-12.4, 0, 0.5, 0, TAU);
    c.fill();
    c.strokeStyle = EDGE;
    c.lineWidth = 0.1;
    c.stroke();
    for (const s of [-1, 1]) boat(c, -12.2, s * 2.25);

    // The staff at her stern.
    c.fillStyle = EDGE;
    c.beginPath();
    c.arc(-26.8, 0, 0.2, 0, TAU);
    c.fill();
  },

  /** A mount of hers with nothing on it: the bare ring a turret turns on, or the turntable of a tube with nothing on it. */
  port(c, m: Mount) {
    c.strokeStyle = EDGE;
    c.lineWidth = 0.12;
    if (m.type === 'tube') {
      c.fillStyle = '#737c83';
      c.beginPath();
      c.arc(1.1, 0, 1, 0, TAU);
      c.fill();
      c.stroke();
      c.setLineDash([0.25, 0.18]);
      c.strokeRect(0, -0.72, 3, 1.44);
      c.setLineDash([]);
      return;
    }
    c.fillStyle = '#737c83';
    c.beginPath();
    c.arc(0, 0, 1.6, 0, TAU);
    c.fill();
    c.stroke();
    c.fillStyle = '#2f353b';
    c.beginPath();
    c.arc(0, 0, 1.1, 0, TAU);
    c.fill();
    // The bolts of the ring.
    c.fillStyle = EDGE;
    for (let i = 0; i < 8; i++) {
      c.beginPath();
      c.arc(Math.cos((i * TAU) / 8) * 1.35, Math.sin((i * TAU) / 8) * 1.35, 0.08, 0, TAU);
      c.fill();
    }
  },
};
