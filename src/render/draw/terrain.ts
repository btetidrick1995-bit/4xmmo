import { hash2, TAU } from '../../sim/math.ts';
import { distanceToNearestShoreline } from '../../sim/islands.ts';
import { measure, traceWithin } from '../contour.ts';
import { visible } from '../frame.ts';
import type { Frame } from '../frame.ts';

// The sea and the land in it. Land is drawn from one question, how far the shoreline is from
// a point, so it does not matter here what shapes the land is made of. The world is taken a
// patch at a time: the first time a patch comes into view its coast is traced and kept.

/** The open sea: what the whole view is filled with before anything is drawn on it. */
export const WATER = '#1c5878';
const WAVE_CELL = 60;

/** The side of a patch, in metres. */
const PATCH = 350;
/** How far apart the shoreline is measured when a patch is traced, in metres. */
const GRAIN = 5;

/**
 * What land is painted with, from the outside in. Each covers everywhere nearer the land than
 * `within` metres from the shoreline: more than nothing is out at sea, less is inland.
 */
const BANDS = [
  // The paler water round a shore.
  { within: 48, fill: 'rgba(70, 170, 190, 0.28)' },
  { within: 22, fill: 'rgba(110, 205, 210, 0.35)' },
  // Wet sand, dry sand, grass, and the deeper green well inland.
  { within: 4, fill: '#f3e6bd' },
  { within: 0, fill: '#e2cf9a' },
  { within: -26, fill: '#78a85a' },
  { within: -58, fill: '#5a8f4a' },
];
/** How many of the bands are water, which goes under the waves and wakes. */
const SHALLOWS = 2;

interface Decor {
  x: number;
  y: number;
  r: number;
  bush: boolean;
}
const DECOR_GRID = 9;

/** A patch of the world as it is painted: an outline to fill for each band, none where the band does not reach, and what grows and lies there. */
interface Patch {
  bands: (Path2D | null)[];
  decor: Decor[];
}

/** The patches traced so far, by where they are. One with no land or shallows in it is kept as null. */
const patches = new Map<string, Patch | null>();
/** Past this many, the patches kept are thrown away and traced again as they are seen. */
const MAX_PATCHES = 600;

function patchAt(px: number, py: number): Patch | null {
  const key = px + ',' + py;
  const kept = patches.get(key);
  if (kept !== undefined) return kept;
  if (patches.size >= MAX_PATCHES) patches.clear();
  const patch = tracePatch(px * PATCH, py * PATCH);
  patches.set(key, patch);
  return patch;
}

function tracePatch(x0: number, y0: number): Patch | null {
  // Open sea is most of the world: a patch whose middle is far from any shore is not measured.
  if (distanceToNearestShoreline(x0 + PATCH / 2, y0 + PATCH / 2) > PATCH * 2) return null;
  const field = measure(distanceToNearestShoreline, x0, y0, PATCH, GRAIN);
  const bands = BANDS.map(({ within }) => {
    const outlines = traceWithin(field, within);
    if (outlines.length === 0) return null;
    const path = new Path2D();
    for (const o of outlines) {
      path.moveTo(o[0], o[1]);
      for (let i = 2; i < o.length; i += 2) path.lineTo(o[i], o[i + 1]);
      path.closePath();
    }
    return path;
  });
  return bands.some((b) => b) ? { bands, decor: decorIn(x0, y0) } : null;
}

/** Bushes inland and rocks on the beach, so the ground has landmarks when you walk on it. */
function decorIn(x0: number, y0: number): Decor[] {
  const list: Decor[] = [];
  for (let gy = Math.ceil(y0 / DECOR_GRID); gy * DECOR_GRID < y0 + PATCH; gy++) {
    for (let gx = Math.ceil(x0 / DECOR_GRID); gx * DECOR_GRID < x0 + PATCH; gx++) {
      const x = (gx + hash2(gx, gy, 31)) * DECOR_GRID;
      const y = (gy + hash2(gx, gy, 32)) * DECOR_GRID;
      const inland = -distanceToNearestShoreline(x, y);
      const pick = hash2(gx, gy, 33);
      if (inland > 32 && pick < 0.45) list.push({ x, y, r: 1.1 + 1.5 * hash2(gx, gy, 34), bush: true });
      else if (inland > 5 && inland < 20 && pick < 0.12) list.push({ x, y, r: 0.4 + 0.7 * hash2(gx, gy, 34), bush: false });
    }
  }
  return list;
}

/** The patches in view, with the outline of each band joined across all of them. Kept until the view moves onto other patches. */
interface Joined {
  key: string;
  patches: Patch[];
  bands: Path2D[];
}
let joined: Joined = { key: '', patches: [], bands: [] };

/**
 * Everything to paint that might show in the view. Each band is joined into one outline
 * across the patches, because two patches filled one after the other show a faint line
 * where they meet.
 */
function inView(f: Frame): Joined {
  const px0 = Math.floor(f.x0 / PATCH);
  const py0 = Math.floor(f.y0 / PATCH);
  const px1 = Math.floor(f.x1 / PATCH);
  const py1 = Math.floor(f.y1 / PATCH);
  const key = [px0, py0, px1, py1].join(',');
  if (key === joined.key) return joined;
  const list: Patch[] = [];
  for (let py = py0; py <= py1; py++) {
    for (let px = px0; px <= px1; px++) {
      const patch = patchAt(px, py);
      if (patch) list.push(patch);
    }
  }
  const bands = BANDS.map((_, b) => {
    const all = new Path2D();
    for (const patch of list) {
      const path = patch.bands[b];
      if (path) all.addPath(path);
    }
    return all;
  });
  joined = { key, patches: list, bands };
  return joined;
}

/** Paint some of the bands, from the outside in. */
function fillBands(f: Frame, from: number, to: number): void {
  const { bands } = inView(f);
  for (let b = from; b < to; b++) {
    f.ctx.fillStyle = BANDS[b].fill;
    f.ctx.fill(bands[b]);
  }
}

/** The paler water round the land, which goes under the waves and wakes. */
export function drawShallows(f: Frame): void {
  fillBands(f, 0, SHALLOWS);
}

/** The land itself: beach, grass, and what grows and lies on them. */
export function drawLand(f: Frame): void {
  fillBands(f, SHALLOWS, BANDS.length);
  for (const patch of inView(f).patches) drawDecor(f, patch.decor);
}

function drawDecor(f: Frame, decor: Decor[]): void {
  const { ctx } = f;
  for (const d of decor) {
    if (!visible(f, d.x, d.y, 4)) continue;
    ctx.fillStyle = 'rgba(20, 40, 20, 0.2)';
    ctx.beginPath();
    ctx.arc(d.x + d.r * 0.25, d.y + d.r * 0.35, d.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = d.bush ? '#3f7a3a' : '#9a968c';
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = d.bush ? '#559447' : '#b8b4a8';
    ctx.beginPath();
    ctx.arc(d.x - d.r * 0.2, d.y - d.r * 0.25, d.r * 0.55, 0, TAU);
    ctx.fill();
  }
}

/** The way the swell rolls. Only for looks: nothing in the sim depends on it. */
const SWELL_DIR = -0.6;

/** Wave crests: short arcs that fade in, drift with the swell, and fade out. */
export function drawWaves(f: Frame): void {
  const { ctx, t, x0, y0, x1, y1 } = f;
  const wx = Math.cos(SWELL_DIR);
  const wy = Math.sin(SWELL_DIR);
  ctx.lineWidth = 0.7;
  ctx.lineCap = 'round';
  for (let cy = Math.floor(y0 / WAVE_CELL) - 1; cy <= Math.floor(y1 / WAVE_CELL) + 1; cy++) {
    for (let cx = Math.floor(x0 / WAVE_CELL) - 1; cx <= Math.floor(x1 / WAVE_CELL) + 1; cx++) {
      const p = (t * 0.22 + hash2(cx, cy, 3)) % 1;
      const alpha = Math.sin(Math.PI * p) * 0.28;
      if (alpha < 0.02) continue;
      const drift = (p - 0.5) * 16;
      const x = (cx + hash2(cx, cy, 1)) * WAVE_CELL + wx * drift;
      const y = (cy + hash2(cx, cy, 2)) * WAVE_CELL + wy * drift;
      const len = 3 + 5 * hash2(cx, cy, 4);
      ctx.strokeStyle = `rgba(215, 240, 250, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(x + wy * len, y - wx * len);
      ctx.quadraticCurveTo(x + wx * 3.5, y + wy * 3.5, x - wy * len, y + wx * len);
      ctx.stroke();
    }
  }
}
