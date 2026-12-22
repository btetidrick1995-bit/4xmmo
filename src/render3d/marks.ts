import { toScreen } from '../camera.ts';
import { groundHeight } from '../ground.ts';
import { ships } from '../sim/components/hull.ts';
import { creatures } from '../sim/components/creature.ts';
import { orderPoint } from '../sim/components/orders.ts';
import type { Order } from '../sim/components/orders.ts';
import { def } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { selectionRing, throwView } from '../view.ts';

// Marks that are not things in the world: what is selected, what a
// ship has been told to do. They are lines on the flat sheet the HUD is drawn on,
// laid where the camera sees them, so nothing in the world hides them.

type Spot = { x: number; y: number };

const ORDER_LINE = 'rgba(110, 190, 255, 0.75)';
/** The ring that marks each kind of order: its colour, and how wide it is in metres. */
const ORDER_RING: Record<Order['do'], { colour: string; r: number }> = {
  move: { colour: ORDER_LINE, r: 3 },
  attack: { colour: 'rgba(255, 110, 90, 0.85)', r: 18 },
  gather: { colour: 'rgba(250, 215, 110, 0.85)', r: 4 },
};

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
}
