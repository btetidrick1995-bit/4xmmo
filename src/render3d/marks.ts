import { toScreen } from '../camera.ts';
import { groundHeight } from '../ground.ts';
import { ORDER_LINE, ORDER_RING } from '../render/draw/overlay.ts';
import { bears, firedWith, gunReady, muzzle, takesOrder } from '../sim/components/guns.ts';
import { ships } from '../sim/components/hull.ts';
import type { Ship } from '../sim/components/hull.ts';
import { creatures } from '../sim/components/creature.ts';
import { orderPoint } from '../sim/components/orders.ts';
import { isAboard, isAtHelm } from '../sim/components/place.ts';
import { SUPPLY_RANGE, supplier } from '../sim/components/supply.ts';
import { buildings } from '../sim/components/building.ts';
import { def, kindDef } from '../sim/kinds.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import type { State } from '../state.ts';
import { buildView, pointerWorld, selectionRing, throwView } from '../view.ts';

// Marks that are not things in the world: where a click would land, what is selected, what a
// ship has been told to do, who is who. They are lines on the flat sheet the HUD is drawn on,
// laid where the camera sees them, so nothing in the world hides them.

type Spot = { x: number; y: number };

/** Draw the marks over the 3D view, before the HUD. */
export function drawMarks3D(ctx: CanvasRenderingContext2D, s: State): void {
  const { cam, viewport, world, me } = s;
  ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
  ctx.lineJoin = 'round';

  /** A line through places in the world, lying on the ground or the sea. It breaks where it goes behind the camera. */
  const trace = (spots: Spot[], style: string, width: number, dash: number[] = [], fill?: string) => {
    ctx.beginPath();
    let down = false;
    for (const p of spots) {
      const at = toScreen(cam, viewport, p.x, p.y, Math.max(0, groundHeight(p.x, p.y)) + 0.1);
      if (at.scale === 0) down = false;
      else if (down) ctx.lineTo(at.x, at.y);
      else { ctx.moveTo(at.x, at.y); down = true; }
    }
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.setLineDash(dash);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const arc = (x: number, y: number, r: number, from = 0, to = Math.PI * 2, n = 48): Spot[] => Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
  });
  const words = (text: string, x: number, y: number, tint: string) => {
    ctx.font = '600 12px -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(8, 24, 36, 0.7)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = tint;
    ctx.fillText(text, x, y);
  };

  // Free berths, once near enough to steer for one.
  for (const h of world.harbors) for (const b of h.berths) {
    if (Math.hypot(b.x - cam.x, b.y - cam.y) > 160 || !isAtHelm(me.person)) continue;
    const [ax, ay] = [Math.cos(b.heading) * b.maxLength / 2, Math.sin(b.heading) * b.maxLength / 2];
    const out = 9;
    trace([{ x: b.x - ax, y: b.y - ay }, { x: b.x - ax + b.nx * out, y: b.y - ay + b.ny * out }, { x: b.x + ax + b.nx * out, y: b.y + ay + b.ny * out }, { x: b.x + ax, y: b.y + ay }], 'rgba(235, 248, 252, 0.5)', 1.5, [6, 5]);
  }

  for (const ship of ships(world)) {
    if (ship.owner !== me.id || !ship.orders?.length) continue;
    const marks = ship.orders.flatMap((order) => {
      const at = orderPoint(world, ship, order);
      return at ? [{ at, ring: ORDER_RING[order.do] }] : [];
    });
    trace([ship.pos, ...marks.map((m) => m.at)], ORDER_LINE, 1.5, [8, 6]);
    for (const { at, ring } of marks) trace(arc(at.x, at.y, ring.r), ring.colour, 2);
  }

  const selected = selectionRing(s);
  if (selected) trace(arc(selected.x, selected.y, selected.r), 'rgba(255, 255, 255, 0.9)', 2, [6, 4]);
  const thrown = throwView(s);
  if (thrown) {
    trace(arc(thrown.x, thrown.y, thrown.range), 'rgba(255, 255, 255, 0.35)', 1.5, [8, 6]);
    trace(arc(thrown.at.x, thrown.at.y, thrown.blast), 'rgba(255, 170, 80, 0.9)', 2, [], 'rgba(255, 150, 60, 0.18)');
  }
  const build = s.menu ? null : buildView(s);
  if (build) {
    if (supplier(world, me.ship.pos)) trace(arc(me.ship.pos.x, me.ship.pos.y, SUPPLY_RANGE), 'rgba(110, 190, 255, 0.55)', 1.5, [8, 6]);
    for (const e of buildings(world)) {
      const supply = kindDef(e.kind).supply;
      if (supply) trace(arc(e.pos.x, e.pos.y, supply.range), 'rgba(216, 169, 58, 0.6)', 1.5, [8, 6]);
    }
  }

  if (isAtHelm(me.person) && me.ship.hull.sinking === 0) aim(me.ship);

  /** What her loaded guns can reach, and where a click would send their shot: red where none of them bears. */
  function aim(ship: Ship): void {
    const at = pointerWorld(s);
    const { mounts } = def(ship, 'guns');
    const fans = new Map<string, { face: number; arc: number; reach: number }>();
    let bearing = 0;
    mounts.forEach((m, i) => {
      const g = ship.guns.mounts[i];
      if (g.gun === null || g.wrecked) return;
      const reach = GUNS[g.gun].range;
      if (gunReady(g)) fans.set(`${m.face} ${reach}`, { face: m.face, arc: m.arc, reach });
      if (!firedWith(m.type, 'gun') || !takesOrder(g) || !bears(ship, m, at.x, at.y)) return;
      bearing++;
      const from = muzzle(ship, m, g);
      const k = Math.min(1, reach / (Math.hypot(at.x - from.x, at.y - from.y) || 1));
      trace([from, { x: from.x + (at.x - from.x) * k, y: from.y + (at.y - from.y) * k }], 'rgba(255, 255, 255, 0.22)', 1);
    });
    for (const f of fans.values()) trace(arc(ship.pos.x, ship.pos.y, f.reach, ship.heading + f.face - f.arc, ship.heading + f.face + f.arc), 'rgba(255, 255, 255, 0.28)', 1);
    // A ring on the water, so that how flat it looks says how far off it is, and the range in figures.
    const tint = bearing ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 120, 110, 0.85)';
    const size = Math.max(3, 9 / (toScreen(cam, viewport, at.x, at.y).scale || 1));
    trace(arc(at.x, at.y, size), tint, 1.5);
    const top = toScreen(cam, viewport, at.x, at.y);
    if (top.scale) words(`${Math.hypot(at.x - ship.pos.x, at.y - ship.pos.y).toFixed(0)} m`, top.x, top.y + 30, tint);
  }

  // Health over a creature once it has been hurt.
  for (const e of creatures(world)) {
    const { max } = def(e, 'health');
    if (e.health.hp >= max) continue;
    const at = toScreen(cam, viewport, e.pos.x, e.pos.y, Math.max(0, groundHeight(e.pos.x, e.pos.y)) + 2);
    if (at.scale < 4) continue;
    ctx.fillStyle = 'rgba(8, 24, 36, 0.7)';
    ctx.fillRect(at.x - 19, at.y - 1, 38, 6);
    ctx.fillStyle = '#e0564a';
    ctx.fillRect(at.x - 18, at.y, (36 * e.health.hp) / max, 4);
  }

  // The other players' names: over the ship while they are aboard her, over their head otherwise.
  for (const p of world.players) {
    if (p === me) continue;
    const on = isAboard(p.person) ? p.ship : p.person;
    const high = isAboard(p.person) ? def(p.ship, 'hull').height + def(p.ship, 'hull').length * 0.7 : Math.max(0, groundHeight(on.pos.x, on.pos.y)) + 2.4;
    const at = toScreen(cam, viewport, on.pos.x, on.pos.y, high);
    if (at.scale > 0.5) words(p.name, at.x, at.y, '#d8f5df');
  }
}
