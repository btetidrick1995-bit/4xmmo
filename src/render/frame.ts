/** The size of the view in CSS pixels, and how many device pixels each of them is. */
export interface Viewport {
  width: number;
  height: number;
  dpr: number;
}

/** Make a canvas fill the window, and say how big that is. */
export function fitCanvas(canvas: HTMLCanvasElement): Viewport {
  const dpr = window.devicePixelRatio || 1;
  const width = window.innerWidth;
  const height = window.innerHeight;
  // Setting a canvas's size clears it, so only when it has changed.
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
  return { width, height, dpr };
}
