import type { GameEvent } from './sim/game.ts';
import type { SpotSort } from './sim/components/breakage.ts';

// Toasts: short messages that float up from the bottom of the screen, e.g. "A gun is knocked out".
// This says what each one reads; the state holds them (see actions.ts) and the HUD draws them.

export interface Toast {
  /** What it is about. A new toast about the same thing can take the place of a recent one. */
  key: string;
  text: string;
  tone: 'plain' | 'good' | 'warn' | 'bad';
  /** When it went up, on the frame clock. Stamped later than now, it stays up that much longer. */
  at: number;
}

/** How long a toast stays up, in milliseconds. */
export const TOAST_MS = 2600;
/** The most toasts on screen at once. */
export const MAX_TOASTS = 5;

/** What a player reads when something on their ship is broken. */
const LOST: Record<SpotSort, string> = {
  mast: 'A mast is down: she is slower',
  gun: 'A gun is knocked out',
  funnel: 'A funnel is gone: she is slower',
  house: 'The bridge is wrecked',
  rudder: 'The rudder is hit: she turns slowly',
};

/** A line of plain text among the messages. */
export function textToast(text: string, now: number): Toast {
  return { key: 'text', text, tone: 'plain', at: now };
}

/**
 * The toast for something that happened in the world, if it is worth one. `me` is your player id:
 * some news is only news to the one it happened to.
 */
export function toastFor(e: GameEvent, me: number, now: number): Toast | null {
  if (e.type === 'broke') return { key: `broke:${e.what}`, text: LOST[e.what], tone: 'bad', at: now };
  if (e.type === 'player-die' && e.player === me) {
    // This one stays up longer than the rest.
    return { key: 'died', text: 'You were killed. Your gold is lost.', tone: 'bad', at: now + 1500 };
  }
  return null;
}
