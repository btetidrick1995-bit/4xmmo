import type { Sound } from './audio/sound.ts';

// What the keyboard and the mouse did, as data. The listeners here decide nothing: they
// note each key and click in a queue, and the frame hands the queue to handle.ts.

/** One thing the player did with the keyboard or the mouse. */
export type Press =
  | { on: 'key'; code: string }
  | { on: 'keyup'; code: string }
  /** The mouse is somewhere new, in CSS pixels from the canvas corner. */
  | { on: 'mouse'; x: number; y: number }
  /** A mouse button went down on the canvas: 0 left, 1 middle, 2 right. */
  | { on: 'click'; button: 0 | 1 | 2; shift: boolean }
  /** The left button came up. */
  | { on: 'release' }
  | { on: 'wheel'; deltaY: number }
  /** The mouse was dragged with the right button down, by this many pixels. Only in 3D. */
  | { on: 'turn'; dx: number; dy: number }
  /** The window lost the keyboard: keys and buttons may never be seen to come back up. */
  | { on: 'blur' };

/**
 * Start listening to the window, adding to `queue` whatever the player does. Two things cannot
 * wait for the frame, because browsers only allow them while the key or button is still going
 * down: waking the sound, and stopping the browser's own answer to a key or click.
 * With `drags`, the right button turns the camera when it is dragged, and is a click only if it is let go where it went down.
 */
export function listen(canvas: HTMLCanvasElement, queue: Press[], sound: Sound, drags = false): void {
  const mouse = (e: MouseEvent): Press => {
    const rect = canvas.getBoundingClientRect();
    return { on: 'mouse', x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    sound.unlock();
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    queue.push({ on: 'key', code: e.code });
  });
  window.addEventListener('keyup', (e) => queue.push({ on: 'keyup', code: e.code }));
  /** How far the mouse has gone since the right button went down, in pixels, or null if it is up. */
  let dragged: number | null = null;
  window.addEventListener('mousemove', (e) => {
    queue.push(mouse(e));
    if (dragged === null) return;
    dragged += Math.hypot(e.movementX, e.movementY);
    if (dragged > 4) queue.push({ on: 'turn', dx: e.movementX, dy: e.movementY });
  });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!drags) queue.push(mouse(e), { on: 'click', button: 2, shift: e.shiftKey });
  });
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    if (e.button === 2 && drags) dragged = 0;
    // The right button is heard as a context menu, above.
    if (e.button !== 0 && e.button !== 1) return;
    // The middle button would otherwise start the browser scrolling.
    if (e.button === 1) e.preventDefault();
    queue.push(mouse(e), { on: 'click', button: e.button, shift: e.shiftKey });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) queue.push({ on: 'release' });
    if (e.button === 2 && dragged !== null) {
      if (dragged <= 4) queue.push(mouse(e), { on: 'click', button: 2, shift: e.shiftKey });
      dragged = null;
    }
  });
  window.addEventListener('blur', () => {
    dragged = null;
    queue.push({ on: 'blur' });
  });
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      queue.push({ on: 'wheel', deltaY: e.deltaY });
    },
    { passive: false },
  );
}
