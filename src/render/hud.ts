import type { Button } from '../buttons.ts';
import type { State } from '../state.ts';
import { TOAST_MS } from '../toasts.ts';
import type { Toast } from '../toasts.ts';
import { drawRefit } from './refit.ts';

const TEXT = '#e8f3f8';
const WARN = '#ffc857';
const BAD = '#ff7a6b';
const FONT = 'system-ui, sans-serif';

/** Draw the HUD as the state has it, and say where its buttons are. Reads the state; changes nothing in it. */
export function drawHud(ctx: CanvasRenderingContext2D, state: State): Button[] {
  const { width: w, height: h, dpr } = state.viewport;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawToasts(ctx, w / 2, h - 156, state.toasts, state.now);
  // The refit screen goes over everything else.
  return state.refit ? drawRefit(ctx, state) : [];
}

// --- Toasts ----------------------------------------------------------------------
// Short messages that float up from the bottom of the screen, e.g. "A gun is knocked out".

const TOAST_TONES: Record<Toast['tone'], string> = { plain: TEXT, good: '#8fe38a', warn: WARN, bad: BAD };

function drawToasts(ctx: CanvasRenderingContext2D, cx: number, bottom: number, toasts: readonly Toast[], now: number): void {
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let y = bottom;
  for (let i = toasts.length - 1; i >= 0; i--) {
    const t = toasts[i];
    const age = (now - t.at) / TOAST_MS;
    if (age > 1) continue;
    const alpha = Math.min(1, (1 - age) * 3);
    const tw = ctx.measureText(t.text).width;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(8, 24, 36, 0.75)';
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2 - 12, y - 13, tw + 24, 26, 8);
    ctx.fill();
    ctx.fillStyle = TOAST_TONES[t.tone];
    ctx.fillText(t.text, cx, y + 1);
    y -= 30;
  }
  ctx.globalAlpha = 1;
}
