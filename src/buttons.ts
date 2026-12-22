import type { KindId } from './sim/kinds.ts';
import type { TopicKey } from './upgrades.ts';

// Buttons: the parts of the refit screen that take a click. render/refit.ts writes what pressing
// each one means on the button itself, events.ts reads it when it is clicked, and handle.ts
// decides what it does.

/** What pressing a button means. */
export type ButtonPress =
  /** A tab: look at a kind of ship she can be changed for, or at the player's own if it is null. */
  | { do: 'look'; kind: KindId | null }
  /** A label on the ship: open it. */
  | { do: 'open'; topic: TopicKey }
  /** A gun's dot: choose that gun by itself, or no longer. */
  | { do: 'gun'; mount: number }
  /** Buy what is offered. */
  | { do: 'buy' }
  /** Shut the label that is open. */
  | { do: 'back' }
  /** Put the refit screen away. */
  | { do: 'shut' };
