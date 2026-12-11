import type { With } from '../../sim/entities.ts';
import { def } from '../../sim/kinds.ts';
import { hash2, TAU } from '../../sim/math.ts';
import { visible } from '../frame.ts';
import type { Frame } from '../frame.ts';

// Trees and rocks. Each is drawn from where it stands and how big its kind says it is, with
// its own small differences worked out from its id so that no two look quite alike.

/** How far the leaves of a tree spread from its trunk, in metres, for the smallest and the largest. */
const CROWN_MIN = 2.6;
const CROWN_MORE = 1.4;

/** A rock: a grey lump the size of the ground it takes up, lit from the north-west. */
export function drawRock(f: Frame, e: With<'pos'>): void {
  const r = def(e, 'footprint').size[0] / 2;
  if (!visible(f, e.pos.x, e.pos.y, r + 1)) return;
  const { ctx } = f;
  const { x, y } = e.pos;
  const turn = hash2(e.id, 0, 51) * TAU;
  ctx.fillStyle = 'rgba(20, 30, 30, 0.22)';
  ctx.beginPath();
  ctx.ellipse(x + r * 0.2, y + r * 0.3, r * 1.05, r * 0.9, turn, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#8b8a84';
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.86, turn, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#aeada6';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.22, y - r * 0.26, r * 0.55, r * 0.42, turn, 0, TAU);
  ctx.fill();
}

/** The trunk of a tree, which is what is in the way. Drawn under whoever walks by. */
export function drawTrunk(f: Frame, e: With<'pos'>): void {
  const r = def(e, 'footprint').size[0] / 2;
  if (!visible(f, e.pos.x, e.pos.y, r + 1)) return;
  const { ctx } = f;
  ctx.fillStyle = '#5b4230';
  ctx.beginPath();
  ctx.arc(e.pos.x, e.pos.y, r, 0, TAU);
  ctx.fill();
}

/** The leaves of a tree, drawn over whoever walks under them, and thin enough to see them through. */
export function drawCrown(f: Frame, e: With<'pos'>): void {
  const r = CROWN_MIN + CROWN_MORE * hash2(e.id, 0, 52);
  if (!visible(f, e.pos.x, e.pos.y, r + 1)) return;
  const { ctx } = f;
  const { x, y } = e.pos;
  ctx.fillStyle = 'rgba(15, 35, 20, 0.2)';
  ctx.beginPath();
  ctx.arc(x + r * 0.18, y + r * 0.26, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(46, 104, 52, 0.86)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(74, 138, 66, 0.86)';
  ctx.beginPath();
  ctx.arc(x - r * 0.2, y - r * 0.24, r * 0.6, 0, TAU);
  ctx.fill();
}
