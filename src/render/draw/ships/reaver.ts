import type { Ship } from '../../../sim/components/hull.ts';
import { muzzleOn } from '../../../sim/components/guns.ts';
import { def } from '../../../sim/kinds.ts';
import { TAU } from '../../../sim/math.ts';
import { capstan, cornered, curved, fillHull, glow, gun, hatch, inset, ladder, planks, seeded, step, wheel, widthAt } from './kit.ts';
import type { ShipDrawing, Stations } from './kit.ts';

// The Reaver: a corsair of no period. A round gun bastion swells from her side at every gun,
// she has a barbed iron ram forward, and her stern ends in two swept horns. Charcoal and
// crimson, with brass studs along her rail and a brazier burning fore and aft.

/** Her hull without its bastions: lean, with a flat stern. */
const BODY: Stations = [[15, 0], [14.4, 1.0], [13.4, 2.0], [12, 2.8], [10, 3.3], [6, 3.6], [0, 3.7], [-6, 3.6], [-10, 3.4], [-13, 3.1], [-14.6, 2.8]];
/** How big round each bastion is, in metres. */
const BASTION = 1.3;

const CHARCOAL = '#141112';
const CRIMSON = '#a3261d';
const BRASS = '#c9983a';
const IRON = '#4b4f57';

/** Where her bastions stand along her: one for each gun on her starboard side, as her row has them. */
function bastions(ship: Ship): number[] {
  return def(ship, 'guns').mounts.filter((m) => m.y > 0).map((m) => m.x);
}

/** Her outline is the same for every Reaver, so it is worked out once. */
let outline: Path2D | null = null;

export const reaver: ShipDrawing = {
  sail: '#b8372c',

  outline(ship) {
    if (outline) return outline;
    const at = bastions(ship);
    // Half her breadth at a point along her: her body, and the swell of any bastion that stands there.
    const half = (x: number) => widthAt(BODY, x) + Math.max(0, ...at.map((b) => (Math.abs(x - b) < BASTION ? Math.sqrt(BASTION * BASTION - (x - b) ** 2) * 0.9 : 0)));
    const st: Stations = [];
    for (let x = 15; x > -14.6; x -= 0.1) st.push([x, half(x)]);
    st.push([-14.6, 2.8]);
    return (outline = cornered(st));
  },

  paint(c, ship, fine) {
    const rnd = seeded(31);
    const hull = reaver.outline(ship);
    const deck = curved(inset(BODY, 0.97, 0.84, -0.1));
    const at = bastions(ship);

    // Stern horns.
    for (const s of [-1, 1]) {
      const horn = new Path2D();
      horn.moveTo(-13.2, s * 3.05);
      horn.quadraticCurveTo(-16.2, s * 3.3, -19.2, s * 5.0);
      horn.quadraticCurveTo(-17, s * 2.4, -14.6, s * 1.5);
      horn.closePath();
      c.fillStyle = '#2a2628';
      c.fill(horn);
      c.strokeStyle = CRIMSON;
      c.lineWidth = 0.16;
      c.stroke(horn);
    }

    // The ram: a barbed iron beak.
    const ram = new Path2D();
    ram.moveTo(13.4, -1.2);
    for (const [x, y] of [[16.8, -0.75], [16.2, -1.75], [22, 0], [16.2, 1.75], [16.8, 0.75], [13.4, 1.2]]) ram.lineTo(x, y);
    ram.closePath();
    c.fillStyle = IRON;
    c.fill(ram);
    c.strokeStyle = '#1b1c20';
    c.lineWidth = 0.16;
    c.stroke(ram);
    c.strokeStyle = '#8b919c';
    c.lineWidth = 0.12;
    c.beginPath();
    c.moveTo(14, 0);
    c.lineTo(21.5, 0);
    c.stroke();

    // Her hull, with a crimson strake along the inside of its edge.
    fillHull(c, hull, 5, CHARCOAL, '#3a3134');
    c.save();
    c.clip(hull);
    c.strokeStyle = CRIMSON;
    c.lineWidth = 0.7;
    c.stroke(hull);
    c.restore();

    // The floor of each bastion.
    for (const x of at) {
      for (const s of [-1, 1]) {
        const y = s * (widthAt(BODY, x) + 0.1);
        c.fillStyle = '#b2905f';
        c.beginPath();
        c.arc(x, y, BASTION * 0.78, 0, TAU);
        c.fill();
        c.strokeStyle = BRASS;
        c.lineWidth = 0.14;
        c.stroke();
      }
    }

    planks(c, deck, 14.6, -14.6, 3.3, '#a98660', fine, rnd);
    // Brass studs along her rail.
    if (fine) {
      c.fillStyle = BRASS;
      for (let x = -13.5; x < 13; x += 0.9) {
        for (const s of [-1, 1]) {
          c.beginPath();
          c.arc(x, s * (widthAt(BODY, x) * 0.84 + 0.05), 0.09, 0, TAU);
          c.fill();
        }
      }
    }

    // A raised stern deck, hatches, the capstan and the wheel, and a brazier fore and aft.
    c.save();
    c.beginPath();
    c.rect(-15, -4, 4, 8);
    c.clip();
    planks(c, deck, -11, -14.6, 3.3, '#bb986c', fine, rnd);
    c.restore();
    step(c, deck, -11, 4, 1);
    ladder(c, -11, 2.2, 1);
    hatch(c, 11.6, 10.2, 1.4, fine);
    capstan(c, 2.3, 0, 0.7);
    hatch(c, -0.8, -2.6, 2.0, fine);
    wheel(c, -9);
    for (const x of [12.6, -13.4]) {
      c.fillStyle = '#2b2622';
      c.beginPath();
      c.arc(x, 0, 0.5, 0, TAU);
      c.fill();
      glow(c, x, 0, '255, 150, 60', 1.0);
    }

    // A gun in each bastion, its muzzle as far out from its mount as the gun there is long.
    def(ship, 'guns').mounts.forEach((m, i) => {
      const at = muzzleOn(m, ship.guns.mounts[i]);
      gun(c, at.x, at.y, m.y > 0 ? 1 : -1);
    });
  },
};
