import * as THREE from 'three';
import type { Ship } from '../sim/components/hull.ts';
import { SINK_TIME } from '../sim/components/hull.ts';
import { def } from '../sim/kinds.ts';
import type { GunId } from '../sim/kinds/guns.ts';
import { colour } from './batches.ts';
import { matrix, near } from './brush.ts';
import type { Brush } from './brush.ts';
import { Faces, join, meshesIn } from './parts.ts';
import { buildGun, buildShip, deckHeight, gunHeight } from './ships.ts';
import type { Sail, ShipId } from './ships.ts';

// A ship as she is drawn: her hull and all that stands on it as one shape, and over that the
// things that move: her guns, her sails and her flag. Each of those is one shape for every ship
// that has one, so a fleet is drawn in a few goes.

interface Model {
  body: THREE.BufferGeometry;
  /** Her sails, each on its mast: where the foot of the mast is. */
  sails: (Sail & { mast: [x: number, high: number] })[];
}

const models = new Map<ShipId, Model>();
const guns = new Map<GunId, THREE.BufferGeometry>();

/** The shapes of a kind of ship, made when the first of her is seen. */
function model(id: ShipId): Model {
  let m = models.get(id);
  if (m) return m;
  const g = buildShip(id);
  const cloths = meshesIn(g).filter((p) => p.userData.sail);
  m = {
    body: join(meshesIn(g, (o) => o.userData.sail || o.userData.mount), g),
    sails: cloths.map((c) => ({ ...(c.userData.sail as Sail), mast: [c.parent!.position.x, c.parent!.position.y] })),
  };
  models.set(id, m);
  return m;
}

function gunShape(id: GunId): THREE.BufferGeometry {
  let s = guns.get(id);
  if (!s) {
    const g = buildGun(id);
    guns.set(id, (s = join(meshesIn(g), g)));
  }
  return s;
}

/** A sail one metre wide and one deep, hanging down from its yard and bellying forward: sewn from pieces in two shades. */
const CLOTH = (() => {
  const f = new Faces();
  const at = (u: number, v: number): [number, number, number] => [Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.88)) * 0.2 * (1 - (2 * u - 1) ** 2 * 0.6), v - 1, (u - 0.5) * (1 - v * 0.14)];
  const [light, dim] = [new THREE.Color('#ffffff'), new THREE.Color('#dedede')];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) f.quad(at(i / 6, j / 4), at((i + 1) / 6, j / 4), at((i + 1) / 6, (j + 1) / 4), at(i / 6, (j + 1) / 4), ((i >> 1) + (j >> 1)) % 2 ? light : dim);
  const m = f.mesh();
  return join([m], m);
})();
const FLAG = (() => {
  const f = new Faces();
  const white = new THREE.Color('#ffffff');
  f.tri([0, 0, 0], [0, -0.5, 0], [-1.6, -0.2, 0.25], white);
  const m = f.mesh();
  return join([m], m);
})();

const FLAGS = { mine: '#2f6fd6', other: '#3fa860', enemy: '#d6392e' };
/** Beyond this, in metres, her guns are too small to be worth drawing. */
const GUNS_SEEN = 700;

/** Where a ship is and how she lies: she lifts and rolls a little, a small ship more than a big one, and goes down as she sinks. It is only for show. */
export function shipMatrix(ship: Ship, t: number): THREE.Matrix4 {
  const { length } = def(ship, 'hull');
  const lively = 14 / length;
  const p = ship.id * 1.7;
  const down = Math.min(1, ship.hull.sinking / SINK_TIME);
  const lean = Math.sin(t * 0.75 + p) * 0.03 * lively + down * 0.5 * (ship.id % 2 ? 1 : -1);
  return matrix(ship.pos.x, ship.pos.y, Math.sin(t * 0.9 + p) * 0.18 - down * down * length * 0.32, ship.heading, 1, Math.sin(t * 0.6 + p * 2) * 0.018 * lively - down * 0.3, lean).clone();
}

const at = new THREE.Matrix4();

export function paintShip(b: Brush, ship: Ship, whose: keyof typeof FLAGS): void {
  const id = ship.kind as ShipId;
  const m = model(id);
  const base = shipMatrix(ship, b.t);
  b.batches.put(m.body, base);
  // Furled, a sail is a roll along its yard.
  const set = Math.max(0.09, ship.sails.set);
  for (const s of m.sails) b.batches.put(CLOTH, at.multiplyMatrices(base, matrix(s.mast[0] + s.x, 0, s.mast[1] + s.foot + s.high, 0, [s.high * (0.4 + 0.6 * set), s.high * set, s.wide])), colour(s.colour));
  const top = m.sails.length ? Math.max(...m.sails.map((s) => s.mast[1] + s.foot + s.high)) + 2 : 14;
  const staff = m.sails.reduce((a, s) => (s.wide > a.wide ? s : a), m.sails[0]);
  b.batches.put(FLAG, at.multiplyMatrices(base, matrix(staff ? staff.mast[0] : 6.6, 0, top, 0, 2.2)), colour(FLAGS[whose]));
  if (!near(b, ship.pos, GUNS_SEEN)) return;
  def(ship, 'guns').mounts.forEach((mount, i) => {
    const g = ship.guns.mounts[i];
    if (g.gun === null) return;
    // It jumps back as it fires and creeps out again.
    b.batches.put(gunShape(g.gun), at.multiplyMatrices(base, matrix(mount.x, mount.y, gunHeight(id, mount), mount.face + g.train)));
  });
}

/** How high the deck is under someone aboard, for painting them on it. */
export const deckUnder = (ship: Ship, x: number) => deckHeight(ship.kind as ShipId, x);
