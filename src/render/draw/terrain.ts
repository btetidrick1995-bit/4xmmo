import { hash2, TAU } from '../../sim/math.ts';
import { distanceToNearestShoreline } from '../../sim/islands.ts';
import { measure, traceContour, traceWithin } from '../contour.ts';
import { visible } from '../frame.ts';
import type { Frame } from '../frame.ts';

// The sea and the land in it. Land is drawn from one question, how far the shoreline is from
// a point, so it does not matter here what shapes the land is made of. The world is taken a
// patch at a time: the first time a patch comes into view its coast is traced and kept.

/** The open sea: what the whole view is filled with before anything is drawn on it. */
export const WATER = '#1c5878';
const WAVE_CELL = 46;

/** The side of a patch, in metres. */
const PATCH = 350;
/** How far apart the shoreline is measured when a patch is traced, in metres. */
const GRAIN = 5;

/**
 * What land is painted with, from the outside in. Each covers everywhere nearer the land than
 * `within` metres from the shoreline: more than nothing is out at sea, less is inland.
 */
const BANDS = [
  // The water shelves from the deep sea to the shore, each band paler than the last.
  { within: 150, fill: 'rgba(44, 132, 158, 0.34)' },
  { within: 95, fill: 'rgba(62, 156, 178, 0.36)' },
  { within: 55, fill: 'rgba(86, 180, 194, 0.38)' },
  { within: 30, fill: 'rgba(114, 202, 208, 0.40)' },
  { within: 14, fill: 'rgba(136, 216, 212, 0.40)' },
  // Wet sand, dry sand, grass, and the deeper green well inland.
  { within: 4, fill: '#f3e6bd' },
  { within: 0, fill: '#e2cf9a' },
  { within: -26, fill: '#78a85a' },
  { within: -58, fill: '#5a8f4a' },
];
/** How many of the bands are water, which goes under the waves and wakes. */
const SHALLOWS = 5;

/**
 * How far offshore the lines of surf are, in metres, from the water's edge out to open
 * water. A crest lights each line in turn as it rolls in, so the foam moves shoreward.
 */
const SURF = [5.5, 8, 11, 14.5, 18.5, 23, 28, 33.5, 39.5, 46, 53, 61];
/** Seconds for one crest to roll in from the outermost line to the shore. */
const TIDE_PERIOD = 7;
/** How much of that roll one line stays lit for, as a fraction of it, either side of the crest. */
const TIDE_SPREAD = 0.07;

interface Decor {
  x: number;
  y: number;
  r: number;
}
const DECOR_GRID = 9;

/** A patch of the world as it is painted: an outline to fill for each band, none where the band does not reach, the lines of surf, and what grows and lies there. */
interface Patch {
  bands: (Path2D | null)[];
  surf: (Path2D | null)[];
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
  if (!bands.some((b) => b)) return null;
  const surf = SURF.map((d, line) => {
    const segments = traceContour(field, d);
    if (segments.length === 0) return null;
    const path = new Path2D();
    // The outer crests show in broken streaks, and gather into a more whole line near shore.
    const gap = 0.12 + 0.22 * (line / (SURF.length - 1));
    for (const [ax, ay, bx, by] of segments) {
      const blockX = Math.floor((ax + bx) / 2 / 15);
      const blockY = Math.floor((ay + by) / 2 / 15);
      if (hash2(blockX, blockY, 40 + line) < gap) continue;
      path.moveTo(ax, ay);
      path.lineTo(bx, by);
    }
    return path;
  });
  return { bands, surf, decor: decorIn(x0, y0) };
}

/** Pebbles on the beach, too small to be taken for a rock. They are only paint: the trees and rocks that are in the way are entities, drawn in nature.ts. */
function decorIn(x0: number, y0: number): Decor[] {
  const list: Decor[] = [];
  for (let gy = Math.ceil(y0 / DECOR_GRID); gy * DECOR_GRID < y0 + PATCH; gy++) {
    for (let gx = Math.ceil(x0 / DECOR_GRID); gx * DECOR_GRID < x0 + PATCH; gx++) {
      const x = (gx + hash2(gx, gy, 31)) * DECOR_GRID;
      const y = (gy + hash2(gx, gy, 32)) * DECOR_GRID;
      const inland = -distanceToNearestShoreline(x, y);
      const pick = hash2(gx, gy, 33);
      if (inland > 5 && inland < 20 && pick < 0.12) list.push({ x, y, r: 0.12 + 0.2 * hash2(gx, gy, 34) });
    }
  }
  return list;
}

/** The patches in view, with the outline of each band joined across all of them. Kept until the view moves onto other patches. */
interface Joined {
  key: string;
  patches: Patch[];
  bands: Path2D[];
  surf: Path2D[];
}
let joined: Joined = { key: '', patches: [], bands: [], surf: [] };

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
  const surf = SURF.map((_, s) => {
    const all = new Path2D();
    for (const patch of list) {
      const path = patch.surf[s];
      if (path) all.addPath(path);
    }
    return all;
  });
  joined = { key, patches: list, bands, surf };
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

/** Lines of surf that light in turn as a crest rolls in from open water to the shore. */
export function drawSurf(f: Frame): void {
  const { ctx, t } = f;
  const { bands, surf } = inView(f);
  const phase = (t / TIDE_PERIOD) % 1;
  const reach = SURF[SURF.length - 1];
  const crestAt = (i: number) => {
    let diff = phase - (1 - SURF[i] / reach);
    if (diff > 0.5) diff -= 1;
    if (diff < -0.5) diff += 1;
    return Math.exp(-(diff * diff) / (TIDE_SPREAD * TIDE_SPREAD));
  };
  // The shallow water brightens a little as the crest comes up to the beach.
  ctx.fillStyle = `rgba(196, 242, 240, ${0.025 + 0.08 * crestAt(0)})`;
  ctx.fill(bands[SHALLOWS - 1]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < SURF.length; i++) {
    const d = SURF[i];
    const crest = crestAt(i);
    const breath = 0.5 + 0.5 * Math.sin(t * 1.3 - d * 0.18);
    const shore = i === 0 ? 0.18 + 0.1 * breath : i === 1 ? 0.06 + 0.06 * breath : 0;
    const alpha = Math.max(shore, crest * 0.36);
    if (alpha < 0.02) continue;
    // A wide pale wash under a narrow bright crest.
    ctx.strokeStyle = `rgba(206, 240, 244, ${alpha * 0.5})`;
    ctx.lineWidth = 2.2 + 3.6 * crest;
    ctx.stroke(surf[i]);
    ctx.strokeStyle = `rgba(232, 250, 250, ${alpha})`;
    ctx.lineWidth = 0.5 + 1 * crest;
    ctx.stroke(surf[i]);
  }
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
    ctx.fillStyle = '#9a968c';
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b8b4a8';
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
      const alpha = Math.sin(Math.PI * p) * 0.34;
      if (alpha < 0.02) continue;
      const drift = (p - 0.5) * 18;
      const x = (cx + hash2(cx, cy, 1)) * WAVE_CELL + wx * drift;
      const y = (cy + hash2(cx, cy, 2)) * WAVE_CELL + wy * drift;
      const len = 3.2 + 6 * hash2(cx, cy, 4);
      ctx.lineWidth = 0.6 + 0.4 * hash2(cx, cy, 5);
      ctx.strokeStyle = `rgba(215, 240, 250, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(x + wy * len, y - wx * len);
      ctx.quadraticCurveTo(x + wx * 3.5, y + wy * 3.5, x - wy * len, y + wx * len);
      ctx.stroke();
    }
  }
}
