import type { State } from '../state.ts';
import { buildings } from '../sim/components/building.ts';
import { creatures } from '../sim/components/creature.ts';
import { each } from '../sim/entities.ts';
import { onLand } from '../sim/components/footprint.ts';
import { eachOf } from '../sim/kinds.ts';
import { buildView, pointerWorld, selectionRing, throwView } from '../view.ts';
import { drawPerson } from './draw/person.ts';
import { drawBerths, drawHarborPlan, drawPier, drawBuilding } from './draw/construction.ts';
import { drawDrop } from './draw/drop.ts';
import { drawCreature } from './draw/creature.ts';
import { drawBuildCursor, drawNames, drawOrders, drawSelection, drawSupplyRanges, drawThrow } from './draw/overlay.ts';
import { drawBalls, drawGrenades, drawShells, drawShots, drawTorpedoes } from './draw/projectiles.ts';
import { drawAim, drawFiringArcs, drawMarks, drawShip } from './draw/ship.ts';
import { drawCrown, drawRock, drawTrunk } from './draw/nature.ts';
import { drawLand, drawShallows, drawWaves, WATER } from './draw/terrain.ts';
import { visible } from './frame.ts';
import type { Frame } from './frame.ts';
import type { Scenery } from './scenery.ts';
import { ships } from '../sim/components/hull.ts';
import { isAtHelm } from '../sim/components/place.ts';

// The scene: sets up the view of the world, then paints everything in it in
// order. What each thing looks like is in ./draw; what goes over what is here.

/** Paint the world as the state has it, with its scenery. Reads both; changes nothing in either. */
export function drawScene(ctx: CanvasRenderingContext2D, s: State, scenery: Scenery): void {
  const { cam, world, me } = s;
  const { wakes, effects } = scenery;
  const { width: w, height: h, dpr } = s.viewport;
  // No ghost under the hammer's open list of pieces.
  const build = s.menu ? null : buildView(s);
  const selected = selectionRing(s);
  const thrown = throwView(s);
  const aim = pointerWorld(s);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = WATER;
  ctx.fillRect(0, 0, w, h);

  // World space from here on.
  const z = cam.zoom * dpr;
  ctx.setTransform(z, 0, 0, z, (w / 2) * dpr - cam.x * z, (h / 2) * dpr - cam.y * z);
  const halfW = w / 2 / cam.zoom;
  const halfH = h / 2 / cam.zoom;
  const f: Frame = { ctx, t: world.time, zoom: cam.zoom, x0: cam.x - halfW, y0: cam.y - halfH, x1: cam.x + halfW, y1: cam.y + halfH };

  // The painter's order: each line is drawn over the ones before it.
  drawShallows(f);
  drawWaves(f);
  for (const wake of wakes.values()) wake.draw(ctx);
  drawLand(f);
  for (const e of eachOf(world, 'rock', 'pos')) drawRock(f, e);
  for (const e of eachOf(world, 'tree', 'pos')) drawTrunk(f, e);
  for (const s of buildings(world)) drawHarborPlan(f, s);
  for (const harbor of world.harbors) drawBerths(f, harbor, world);
  for (const harbor of world.harbors) drawPier(f, harbor.pier);
  for (const s of buildings(world)) drawBuilding(f, s);
  if (build) drawBuildCursor(f, build);
  drawOrders(f, world, ships(world).filter((ship) => ship.owner === me.id));
  if (selected) drawSelection(f, selected);
  if (thrown) drawThrow(f, thrown);
  if (build) drawSupplyRanges(f, world, me.ship, build);
  for (const e of each(world, 'pos', 'stack')) if (visible(f, e.pos.x, e.pos.y, 5)) drawDrop(f, e, !onLand(world, e.pos.x, e.pos.y));
  drawTorpedoes(f, eachOf(world, 'torpedo', 'pos', 'motion', 'flight'));
  if (isAtHelm(me.person)) drawFiringArcs(f, me.ship);
  if (isAtHelm(me.person)) drawAim(f, me.ship, aim.x, aim.y);
  for (const ship of ships(world)) drawShip(f, ship, ship.owner === me.id ? 'mine' : ship.owner !== undefined ? 'other' : 'enemy');
  if (s.marks) for (const ship of ships(world)) drawMarks(f, ship);
  for (const m of creatures(world)) if (visible(f, m.pos.x, m.pos.y, 3)) drawCreature(f, m);
  // Other players, then you on top, then their names.
  for (const p of world.players) if (p !== me) drawPerson(f, p.person);
  drawPerson(f, me.person);
  for (const e of eachOf(world, 'tree', 'pos')) drawCrown(f, e);
  drawNames(f, world, me);
  drawBalls(f, eachOf(world, 'cannonball', 'pos', 'motion', 'flight'));
  drawShells(f, eachOf(world, 'shell', 'pos', 'motion', 'flight'));
  drawGrenades(f, eachOf(world, 'grenade', 'pos', 'flight'));
  drawShots(f, eachOf(world, 'shot', 'pos', 'motion', 'flight', 'bullet'));
  effects.draw(ctx);
}
