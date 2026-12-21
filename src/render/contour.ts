// Tracing: turning a question that gives a distance at any point into outlines that can be
// filled. Land is known only as "how far is the shoreline from here", so to draw it the
// answer is measured on a square grid and the line where it passes a level is found between
// the points of the grid. This is the method called marching squares. Nothing here draws.

/** A square of the world measured on a grid: `n` squares each way, so `n + 1` points each way, row by row. */
export interface Field {
  x0: number;
  y0: number;
  /** The side of one square of the grid, in metres. */
  step: number;
  n: number;
  values: Float64Array;
}

/** Measure a square of the world, `size` metres on a side with its least corner at (x0, y0), every `step` metres. */
export function measure(distance: (x: number, y: number) => number, x0: number, y0: number, size: number, step: number): Field {
  const n = Math.round(size / step);
  const values = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      // Somewhere with nothing near answers Infinity, which cannot be worked with.
      values[j * (n + 1) + i] = Math.min(distance(x0 + i * step, y0 + j * step), 1e9);
    }
  }
  return { x0, y0, step, n, values };
}

/**
 * The part of a measured square where the distance is less than `level`, as outlines to fill:
 * each a list of x, y, x, y. Together they cover it exactly once, so they can be filled as one
 * path. The edge of what they cover is true to within a small part of `step`.
 */
export function traceWithin(f: Field, level: number): number[][] {
  const { x0, y0, step, n, values } = f;
  const out: number[][] = [];
  const at = (i: number, j: number) => values[j * (n + 1) + i] - level;
  // The four corners of a square of the grid, in order round it.
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let j = 0; j < n; j++) {
    // Squares wholly within are joined along the row into one long rectangle.
    let run = -1;
    const endRun = (i: number) => {
      if (run < 0) return;
      const ax = x0 + run * step;
      const bx = x0 + i * step;
      const ay = y0 + j * step;
      out.push([ax, ay, bx, ay, bx, ay + step, ax, ay + step]);
      run = -1;
    };
    for (let i = 0; i < n; i++) {
      const v = corners.map(([di, dj]) => at(i + di, j + dj));
      const within = v.filter((d) => d < 0).length;
      if (within === 4) {
        if (run < 0) run = i;
        continue;
      }
      endRun(i);
      if (within === 0) continue;
      // The level passes through this square. Go round it, keeping each corner that is within
      // and each point on a side where the level crosses it.
      const poly: number[] = [];
      for (let k = 0; k < 4; k++) {
        const [ai, aj] = corners[k];
        const [bi, bj] = corners[(k + 1) % 4];
        const a = v[k];
        const b = v[(k + 1) % 4];
        if (a < 0) poly.push(x0 + (i + ai) * step, y0 + (j + aj) * step);
        if (a < 0 !== b < 0) {
          const t = a / (a - b);
          poly.push(x0 + (i + ai + (bi - ai) * t) * step, y0 + (j + aj + (bj - aj) * t) * step);
        }
      }
      out.push(poly);
    }
    endRun(n);
  }
  return out;
}

/**
 * The line where the measured distance is `level`, as short segments: each is x, y, x, y.
 * Segments meet end to end, so the lines can be stroked. Where the level crosses two
 * opposite corners of a square, both ways through are drawn.
 */
export function traceContour(f: Field, level: number): number[][] {
  const { x0, y0, step, n, values } = f;
  const out: number[][] = [];
  const row = n + 1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * row + i;
      const a = values[k] - level;
      const b = values[k + 1] - level;
      const c = values[k + row + 1] - level;
      const d = values[k + row] - level;
      const ax = x0 + i * step;
      const ay = y0 + j * step;
      const bx = ax + step;
      const by = ay + step;
      const pts: number[] = [];
      if (a < 0 !== b < 0) pts.push(ax + step * (a / (a - b)), ay);
      if (b < 0 !== c < 0) pts.push(bx, ay + step * (b / (b - c)));
      if (d < 0 !== c < 0) pts.push(ax + step * (d / (d - c)), by);
      if (a < 0 !== d < 0) pts.push(ax, ay + step * (a / (a - d)));
      if (pts.length === 4) out.push(pts);
      else if (pts.length === 8) {
        out.push(pts.slice(0, 4));
        out.push(pts.slice(4));
      }
    }
  }
  return out;
}
