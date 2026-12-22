import type { Sound } from './audio/sound.ts';

// What the keyboard and the mouse did, as data. The listeners here decide nothing: they
// note each key and click in a queue, and the frame hands the queue to handle.ts.

/** One thing the player did with the keyboard or the mouse. */
export type Press =
  | { on: 'key'; code: string }
  | { on: 'keyup'; code: string }
  /** The mouse is somewhere new, in CSS pixels from the canvas corner. */
  | { on: 'mouse'; x: number; y: number }
  /** The left button went down on the canvas. */
  | { on: 'click' }
  | { on: 'wheel'; deltaY: number }
  /** The mouse was dragged with the right button down, by this many pixels. */
  | { on: 'turn'; dx: number; dy: number }
  /** The window lost the keyboard: keys may never be seen to come back up. */
  | { on: 'blur' };

/**
 * Start listening to the window, adding to `queue` whatever the player does. Two things cannot
 * wait for the frame, because browsers only allow them while the key or button is still going
 * down: waking the sound, and stopping the browser's own answer to a key or click.
 * The right button turns the camera while it is dragged, and does nothing else.
 */
export function listen(canvas: HTMLCanvasElement, queue: Press[], sound: Sound): void {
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
  /** The right button is down. */
  let turning = false;
  window.addEventListener('mousemove', (e) => {
    queue.push(mouse(e));
    if (turning) queue.push({ on: 'turn', dx: e.movementX, dy: e.movementY });
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    if (e.button === 2) turning = true;
    if (e.button !== 0) return;
    queue.push(mouse(e), { on: 'click' });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) turning = false;
  });
  window.addEventListener('blur', () => {
    turning = false;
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
