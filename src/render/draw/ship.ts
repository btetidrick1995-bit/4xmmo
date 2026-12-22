import { helmPosition } from '../../sim/components/place.ts';
import { isBroken } from '../../sim/components/breakage.ts';
import { bears, firedWith, muzzle, muzzleOn, gunReady, takesOrder } from '../../sim/components/guns.ts';
import { GUNS } from '../../sim/kinds/guns.ts';
import type { GunDef, GunId } from '../../sim/kinds/guns.ts';
import { hullShape, SINK_TIME } from '../../sim/components/hull.ts';
import { TAU } from '../../sim/math.ts';
import type { Ship } from '../../sim/components/hull.ts';
import type { Frame } from '../frame.ts';
import { def } from '../../sim/kinds.ts';
import type { KindId } from '../../sim/kinds.ts';
import { gun, gunport, tube, turret } from './ships/kit.ts';
import type { ShipDrawing } from './ships/kit.ts';
import { destroyer } from './ships/destroyer.ts';
import { reaver } from './ships/reaver.ts';

interface Palette {
  hull: string;
  deck: string;
  sail: string;
  pennant: string;
}
const PALETTES = {
  mine: { hull: '#5b3a21', deck: '#b98f5e', sail: '#f4ecd8', pennant: '#2f6fd6' },
  /** Another player. */
  other: { hull: '#4a3524', deck: '#a8835a', sail: '#efe6d0', pennant: '#3fa860' },
  enemy: { hull: '#33241f', deck: '#8f7358', sail: '#cdb99a', pennant: '#d6392e' },
} satisfies Record<string, Palette>;

function hullPath(ctx: CanvasRenderingContext2D, L: number, B: number): void {
  const hl = L / 2;
  const hb = B / 2;
  ctx.beginPath();
  ctx.moveTo(hl, 0);
  ctx.bezierCurveTo(hl * 0.7, hb * 0.75, hl * 0.35, hb, 0, hb);
  ctx.lineTo(-hl * 0.75, hb * 0.9);
  ctx.quadraticCurveTo(-hl, hb * 0.8, -hl, 0);
  ctx.quadraticCurveTo(-hl, -hb * 0.8, -hl * 0.75, -hb * 0.9);
  ctx.lineTo(0, -hb);
  ctx.bezierCurveTo(hl * 0.35, -hb, hl * 0.7, -hb * 0.75, hl, 0);
  ctx.closePath();
}

/**
 * The ships that have a drawing of their own, by kind. One that is not here is drawn as a
 * plain hull of her length and beam. A new drawing is a file in ./ships and a line here.
 */
const DRAWINGS: Partial<Record<KindId, ShipDrawing>> = { reaver, destroyer };

/** The cannon that are cast in bronze, which is the colour their barrels are drawn. Every other cannon is of iron. */
const BRONZE: GunId[] = ['bronze-light-cannon', 'bronze-cannon', 'bronze-heavy-cannon'];

/** A gun as it stands on its mount, by the sort it is: a cannon on its carriage, a turret with its barrels, or a torpedo tube. Drawn about the mount, pointing along +x. */
function drawGun(ctx: CanvasRenderingContext2D, id: GunId): void {
  const row: GunDef = GUNS[id];
  if (row.type === 'turret') turret(ctx, row.length, row.size, row.barrels ?? 1);
  else if (row.type === 'tube') tube(ctx, row.length, row.size);
  else gun(ctx, row.length, row.size, BRONZE.includes(id) ? 'bronze' : 'iron');
}

/** How far forward of her stern the staff stands that a ship with no mast flies her pennant from, in metres. */
const STAFF = 1.2;

/** From this many pixels to the metre, the small things on a deck are drawn: planks, gratings, studs. */
const FINE = 5;

/** A ship from above. `whose` picks her colours: your own, another player's, or an enemy's. A ship with a drawing of her own keeps her own colours, and shows whose she is by her pennant. */
export function drawShip(f: Frame, ship: Ship, whose: keyof typeof PALETTES): void {
  const { ctx, t } = f;
  const pal = PALETTES[whose];
  const L = def(ship, 'hull').length;
  const B = def(ship, 'hull').beam;
  const masts = def(ship, 'sails').masts;
  const art = DRAWINGS[ship.kind];
  // A sinking ship settles and fades beneath the surface.
  const sunk = Math.min(1, ship.hull.sinking / SINK_TIME);
  ctx.save();
  ctx.globalAlpha = 1 - sunk;

  // Shadow on the water.
  ctx.save();
  ctx.translate(ship.pos.x + 1.6, ship.pos.y + 2);
  ctx.rotate(ship.heading);
  ctx.fillStyle = 'rgba(0, 20, 35, 0.25)';
  if (art) ctx.fill(art.outline(ship));
  else {
    hullPath(ctx, L, B);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(ship.pos.x, ship.pos.y);
  ctx.rotate(ship.heading + sunk * 0.4);
  ctx.scale(1 - sunk * 0.2, 1 - sunk * 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rudder.
  ctx.save();
  ctx.translate(-L / 2, 0);
  ctx.rotate(-ship.sails.rudder * 0.6);
  ctx.strokeStyle = '#2e1c0f';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-2.6, 0);
  ctx.stroke();
  ctx.restore();

  if (art) art.paint(ctx, ship, f.zoom >= FINE);
  else {
    // Bowsprit.
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(L / 2 - 1, 0);
    ctx.lineTo(L / 2 + L * 0.18, 0);
    ctx.stroke();

    // Hull and deck.
    hullPath(ctx, L, B);
    ctx.fillStyle = pal.hull;
    ctx.fill();
    ctx.strokeStyle = '#2e1c0f';
    ctx.lineWidth = 0.5;
    ctx.stroke();
    hullPath(ctx, L * 0.9, B * 0.74);
    ctx.fillStyle = pal.deck;
    ctx.fill();
    ctx.strokeStyle = 'rgba(70, 45, 20, 0.35)';
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    for (const y of [-B * 0.18, 0, B * 0.18]) {
      ctx.moveTo(-L * 0.4, y);
      ctx.lineTo(L * 0.36, y);
    }
    ctx.stroke();

    // The wheel, so there is something to walk back to.
    const helm = helmPosition(ship);
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.arc(helm.x, helm.y, 0.7, 0, TAU);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      ctx.moveTo(helm.x - Math.cos(a) * 0.95, helm.y - Math.sin(a) * 0.95);
      ctx.lineTo(helm.x + Math.cos(a) * 0.95, helm.y + Math.sin(a) * 0.95);
    }
    ctx.stroke();
  }

  // Her guns, over her deck and under her sails: on each mount the gun that stands there now, swung about the mount to point the way it is trained. An empty mount is drawn as a gunport, her own if her drawing has one, facing the way the mount does.
  def(ship, 'guns').mounts.forEach((m, i) => {
    const g = ship.guns.mounts[i];
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.face);
    if (g.gun !== null && !g.wrecked) {
      ctx.rotate(g.train);
      drawGun(ctx, g.gun);
    } else if (art?.port) art.port(ctx, m);
    else gunport(ctx, m.takes);
    ctx.restore();
  });

  // Masts, yards and sails.
  for (let i = 0; i < masts.length; i++) {
    if (isBroken(ship, 'mast', i)) continue;
    const m = masts[i];
    ctx.save();
    ctx.translate(m.x, 0);
    if (ship.sails.set > 0.02) {
      // Seen from above a square sail is a crescent bellying forward of its yard.
      const half = m.yard * 0.94;
      const belly = ship.sails.set * 4 + Math.sin(t * 2.3 + i) * 0.15;
      ctx.beginPath();
      ctx.moveTo(0, -half);
      ctx.quadraticCurveTo(belly * 2, 0, 0, half);
      ctx.quadraticCurveTo(belly * 0.5, 0, 0, -half);
      ctx.closePath();
      ctx.fillStyle = art?.sail ?? pal.sail;
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 100, 70, 0.7)';
      ctx.lineWidth = 0.2;
      ctx.stroke();
    }
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, -m.yard);
    ctx.lineTo(0, m.yard);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#2e1c0f';
    ctx.beginPath();
    ctx.arc(m.x, 0, 0.75, 0, TAU);
    ctx.fill();
  }

  // Pennant on the mainmast streams aft, swinging out a little in a turn. A ship with no mast flies it from a staff at her stern.
  const rel = Math.PI + ship.sails.turning * 0.9;
  ctx.save();
  const flown = masts.length ? masts.reduce((a, b) => (b.yard > a.yard ? b : a)).x : -L / 2 + STAFF;
  ctx.translate(flown, 0);
  ctx.rotate(rel);
  ctx.strokeStyle = pal.pennant;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let i = 1; i <= 6; i++) {
    ctx.lineTo(i * 0.9, Math.sin(t * 7 - i * 0.9) * 0.1 * i);
  }
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

/** Faint fans showing what her loaded guns can reach: one for each lot of guns of a sort that face the same way and throw as far, once all of that lot are loaded. Her torpedo tubes have fans of their own, as far as a torpedo runs. */
export function drawFiringArcs(f: Frame, ship: Ship): void {
  const { ctx } = f;
  if (ship.hull.sinking > 0) return;
  const { mounts } = def(ship, 'guns');
  // The reach is that of the gun standing on the mount now, which need not be the one she carries as standard. An empty mount reaches nowhere and is in no lot.
  const reachOf = (i: number) => {
    const fitted = ship.guns.mounts[i].gun;
    return fitted === null ? 0 : GUNS[fitted].range;
  };
  const lots = new Map<string, number[]>();
  mounts.forEach((m, i) => {
    if (ship.guns.mounts[i].gun === null || ship.guns.mounts[i].wrecked) return;
    const lot = `${m.type} ${m.face} ${reachOf(i)}`;
    lots.set(lot, [...(lots.get(lot) ?? []), i]);
  });
  ctx.save();
  ctx.translate(ship.pos.x, ship.pos.y);
  ctx.rotate(ship.heading);
  for (const lot of lots.values()) {
    if (!lot.every((i) => gunReady(ship.guns.mounts[i]))) continue;
    // From the middle of the lot's muzzles, as far as the gun throws and as wide as it swings. The muzzles are taken where they are with the guns not swung, so that a fan stays where it is whichever way its guns last fired.
    const atRest = (i: number) => muzzleOn(mounts[i], { ...ship.guns.mounts[i], train: 0 });
    const x = lot.reduce((sum, i) => sum + atRest(i).x, 0) / lot.length;
    const y = lot.reduce((sum, i) => sum + atRest(i).y, 0) / lot.length;
    const first = mounts[lot[0]];
    const { face } = first;
    const reach = reachOf(lot[0]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, reach, face - first.arc, face + first.arc);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(x, y, reach, face - first.arc, face + first.arc);
    ctx.stroke();
  }
  ctx.restore();
}

const AIM_READY = 'rgba(255, 255, 255, 0.85)';
const AIM_NOT = 'rgba(255, 120, 110, 0.7)';

/**
 * Where the player is aiming: a mark at the point, and a line to it from each gun that would fire there.
 * The mark is red where no loaded gun bears. It speaks for her guns and her turrets only, which a click fires. Her torpedo
 * tubes are fired by another key and are left out: what they can reach is shown by their fans in `drawFiringArcs`.
 */
export function drawAim(f: Frame, ship: Ship, x: number, y: number): void {
  const { ctx, zoom } = f;
  if (ship.hull.sinking > 0) return;
  const { mounts } = def(ship, 'guns');
  const firing = mounts.flatMap((m, i) => {
    const g = ship.guns.mounts[i];
    return firedWith(m.type, 'gun') && g.gun !== null && takesOrder(g) && bears(ship, m, x, y) ? [{ m, g, reach: GUNS[g.gun].range }] : [];
  });
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  for (const { m, g, reach } of firing) {
    // Each line stops where its gun's shot would come down.
    const from = muzzle(ship, m, g);
    const far = Math.hypot(x - from.x, y - from.y) || 1;
    const k = Math.min(1, reach / far);
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(from.x + (x - from.x) * k, from.y + (y - from.y) * k);
  }
  ctx.stroke();
  // The mark is the same size on screen at any zoom.
  const r = 7 / zoom;
  ctx.strokeStyle = firing.length ? AIM_READY : AIM_NOT;
  ctx.lineWidth = 1.5 / zoom;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.moveTo(x - r * 1.6, y);
  ctx.lineTo(x - r * 0.5, y);
  ctx.moveTo(x + r * 0.5, y);
  ctx.lineTo(x + r * 1.6, y);
  ctx.moveTo(x, y - r * 1.6);
  ctx.lineTo(x, y - r * 0.5);
  ctx.moveTo(x, y + r * 0.5);
  ctx.lineTo(x, y + r * 1.6);
  ctx.stroke();
  ctx.restore();
}

const MARK_HULL = 'rgba(255, 225, 90, 0.95)';
const MARK_REACH = 'rgba(255, 225, 90, 0.35)';
const MARK_GUN = 'rgba(110, 235, 255, 0.95)';
const MARK_HELM = 'rgba(255, 120, 220, 0.95)';

/**
 * What the rules take a ship for, drawn over her (debug): the circles of her hull and how far
 * they reach, each mount with the gun on it, the way it faces and how far it swings, and where
 * her wheel is.
 * For seeing whether her row agrees with her drawing.
 */
export function drawMarks(f: Frame, ship: Ship): void {
  const { ctx, zoom } = f;
  const { circles, reach } = hullShape(def(ship, 'hull'));
  ctx.save();
  ctx.translate(ship.pos.x, ship.pos.y);
  ctx.rotate(ship.heading);
  ctx.lineWidth = 1.2 / zoom;
  ctx.strokeStyle = MARK_REACH;
  ctx.beginPath();
  ctx.arc(0, 0, reach, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = MARK_HULL;
  for (const [x, y, r] of circles) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }
  // Each mount: a dot where its gun turns, a line out to the muzzle with a ring there, and a short fan for the way it faces and how far it swings. An empty mount has no muzzle, so its ring is round the dot.
  ctx.strokeStyle = MARK_GUN;
  ctx.fillStyle = MARK_GUN;
  def(ship, 'guns').mounts.forEach((m, i) => {
    const at = muzzleOn(m, ship.guns.mounts[i]);
    ctx.beginPath();
    ctx.arc(m.x, m.y, 2.5 / zoom, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(at.x, at.y);
    ctx.moveTo(at.x + 2.5 / zoom, at.y);
    ctx.arc(at.x, at.y, 2.5 / zoom, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.arc(m.x, m.y, 5, m.face - m.arc, m.face + m.arc);
    ctx.closePath();
    ctx.stroke();
  });
  const helm = helmPosition(ship);
  const k = 5 / zoom;
  ctx.strokeStyle = MARK_HELM;
  ctx.beginPath();
  ctx.moveTo(helm.x - k, helm.y - k);
  ctx.lineTo(helm.x + k, helm.y + k);
  ctx.moveTo(helm.x - k, helm.y + k);
  ctx.lineTo(helm.x + k, helm.y - k);
  ctx.stroke();
  ctx.restore();
}
