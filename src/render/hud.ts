import type { Action } from '../sim/components/place.ts';
import type { Person } from '../sim/components/place.ts';
import type { Button } from '../buttons.ts';
import type { State } from '../state.ts';
import { drawDetailView, holdFraction } from '../view.ts';
import type { DetailView } from '../view.ts';
import { TOAST_MS } from '../toasts.ts';
import type { Toast } from '../toasts.ts';
import { def } from '../sim/kinds.ts';
import { action as keyAction } from '../sim/game.ts';
import type { Tone } from '../sim/inspect.ts';
import { isAboard, isSwimming } from '../sim/components/place.ts';
import { drawRefit } from './refit.ts';

const PANEL = 'rgba(8, 24, 36, 0.55)';
const TEXT = '#e8f3f8';
const DIM = 'rgba(232, 243, 248, 0.6)';
const ACCENT = '#7fe0ff';
const WARN = '#ffc857';
const BAD = '#ff7a6b';
const ACTION_LABEL: Record<Action, string> = {
  'leave-helm': 'Leave the helm',
  'take-helm': 'Take the helm',
  overboard: 'Jump overboard',
  board: 'Climb aboard',
};
const FONT = 'system-ui, sans-serif';
const FOOT_PANEL_H = 126;

/** Draw the HUD as the state has it, and say where its buttons are. Reads the state; changes nothing in it. */
export function drawHud(ctx: CanvasRenderingContext2D, state: State): Button[] {
  const { world, me, toasts, now } = state;
  const { width: w, height: h, dpr } = state.viewport;
  /** 0..1 progress of the hold-to-jump-overboard gesture. */
  const hold = holdFraction(state, 'KeyF');
  /** Whatever the player clicked on, for the detail view. */
  const detail = drawDetailView(state);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ship = me.ship;
  const c = me.person;
  if (!isAboard(c)) {
    drawFootPanel(ctx, 16, h - 16 - FOOT_PANEL_H, c, Math.hypot(ship.pos.x - c.pos.x, ship.pos.y - c.pos.y));
    // Red at the screen edges for a moment after taking a hit.
    if (c.health.sinceHurt < 0.35) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, 'rgba(200, 30, 30, 0)');
      g.addColorStop(1, `rgba(200, 30, 30, ${0.45 * (1 - c.health.sinceHurt / 0.35)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }
  // Say what F will do, except at the helm, where it would be on screen all the time.
  // While F is being held, show the jump filling up instead.
  const action = keyAction(world, me);
  if (hold > 0.15 && isAboard(c)) drawPrompt(ctx, w / 2, h - 112, 'F', ACTION_LABEL.overboard, hold);
  else if (action && action !== 'leave-helm') drawPrompt(ctx, w / 2, h - 112, 'F', ACTION_LABEL[action]);

  // The panels say where their buttons are as they draw them.
  const buttons: Button[] = [];
  // The refit screen stands where the detail view does, so the detail view waits until it is shut.
  if (detail && !state.refit) drawDetail(ctx, 16, 60, detail, buttons);

  drawToasts(ctx, w / 2, h - 156, toasts, now);

  // The refit screen goes over everything else, and its buttons over every other button.
  if (state.refit) buttons.push(...drawRefit(ctx, state));
  return buttons;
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

function drawFootPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: Person,
  shipRange: number,
): void {
  const W = 190;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, W, FOOT_PANEL_H, 10);
  ctx.fill();
  const px = x + 14;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('OFF SHIP', px, y + 22);
  ctx.fillStyle = isSwimming(c) ? ACCENT : TEXT;
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText(isSwimming(c) ? 'Swimming' : 'On foot', px, y + 48);
  ctx.fillStyle = DIM;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(`${Math.hypot(c.motion.vx, c.motion.vy).toFixed(1)} m/s`, px, y + 74);
  ctx.textAlign = 'right';
  ctx.fillText(`Ship ${shipRange.toFixed(0)} m`, x + W - 14, y + 74);

  // Health.
  const maxHp = def(c, 'health').max;
  const frac = Math.max(0, c.health.hp / maxHp);
  ctx.textAlign = 'left';
  ctx.font = `600 10px ${FONT}`;
  ctx.fillStyle = DIM;
  ctx.fillText('HEALTH', px, y + 98);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.ceil(c.health.hp)} / ${maxHp}`, x + W - 14, y + 98);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(px, y + 104, W - 28, 8);
  ctx.fillStyle = frac < 0.35 ? BAD : '#8fe38a';
  ctx.fillRect(px, y + 104, (W - 28) * frac, 8);
}

// --- The detail view -------------------------------------------------------------------
// One panel for anything that can be selected. What it says and what its
// buttons are come from sim/inspect.ts as plain data; this only draws them.

const TONES: Record<Tone, string> = { good: '#8fe38a', warn: WARN, bad: BAD, dim: DIM, plan: '#6ebeff' };

function drawDetail(ctx: CanvasRenderingContext2D, x: number, y0: number, view: DetailView, buttons: Button[]): void {
  const W = 300;
  const PAD = 14;
  const lines = view.info.lines;
  const heights = { text: 20, head: 26, bar: 12 };
  const H = 52 + lines.reduce((sum, l) => sum + heights[l.t], 0) + view.actions.reduce((sum, a) => sum + 34 + (a.note ? 18 : 0), 0) + 10;
  ctx.fillStyle = 'rgba(8, 24, 36, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x, y0, W, H, 12);
  ctx.fill();
  buttons.push({ x, y: y0, w: W, h: H, press: { do: 'nothing' } });

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(view.info.title, x + PAD, y0 + 26);
  ctx.fillStyle = DIM;
  ctx.font = `600 16px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('×', x + W - 20, y0 + 25);
  buttons.push({ x: x + W - 36, y: y0 + 8, w: 32, h: 34, press: { do: 'deselect' } });

  let y = y0 + 46;
  for (const l of lines) {
    const h = heights[l.t];
    if (l.t === 'text') {
      const tone = l.tone ? TONES[l.tone] : TEXT;
      ctx.font = `13px ${FONT}`;
      ctx.textAlign = 'left';
      // A label with a value is dim, with the tone on the value; a line on its own takes the tone.
      ctx.fillStyle = l.right !== undefined ? DIM : tone;
      ctx.fillText(l.left, x + PAD, y + h / 2);
      if (l.right !== undefined) {
        ctx.textAlign = 'right';
        ctx.fillStyle = tone;
        ctx.fillText(l.right, x + W - PAD, y + h / 2);
      }
    } else if (l.t === 'head') {
      ctx.font = `600 10px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.fillText(l.text, x + PAD, y + h / 2 + 4);
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(x + PAD, y + 3, W - PAD * 2, 5);
      ctx.fillStyle = l.tone ? TONES[l.tone] : TEXT;
      ctx.fillRect(x + PAD, y + 3, (W - PAD * 2) * Math.max(0, Math.min(1, l.frac)), 5);
    }
    y += h;
  }
  for (const a of view.actions) {
    ctx.fillStyle = !a.enabled ? 'rgba(255, 255, 255, 0.08)' : a.danger ? 'rgba(170, 60, 55, 0.9)' : 'rgba(40, 110, 190, 0.9)';
    ctx.beginPath();
    ctx.roundRect(x + PAD, y + 4, W - PAD * 2, 26, 6);
    ctx.fill();
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = a.enabled ? '#ffffff' : DIM;
    ctx.fillText(a.label, x + W / 2, y + 18);
    if (a.enabled) buttons.push({ x: x + PAD, y: y + 4, w: W - PAD * 2, h: 26, press: { do: 'act', ref: view.ref, id: a.id } });
    y += 34;
    if (a.note) {
      ctx.font = `12px ${FONT}`;
      ctx.fillStyle = DIM;
      ctx.fillText(a.note, x + W / 2, y + 6);
      y += 18;
    }
  }
}

/** A key-cap hint for something the player can do right now. */
function drawPrompt(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  key: string,
  text: string,
  progress = 0,
): void {
  ctx.font = `600 14px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const W = tw + 62;
  ctx.fillStyle = 'rgba(8, 24, 36, 0.8)';
  ctx.beginPath();
  ctx.roundRect(cx - W / 2, cy - 18, W, 36, 10);
  ctx.fill();
  if (progress > 0) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(127, 224, 255, 0.35)';
    ctx.fillRect(cx - W / 2, cy - 18, W * Math.min(1, progress), 36);
    ctx.restore();
  }
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  ctx.roundRect(cx - W / 2 + 10, cy - 11, 24, 22, 5);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0c2433';
  ctx.fillText(key, cx - W / 2 + 22, cy + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.fillText(text, cx - W / 2 + 44, cy + 1);
}
