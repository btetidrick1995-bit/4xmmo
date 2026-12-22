import { chooseFiring, lookAt, showRefit, shutTopic } from './actions.ts';
import { step } from './outputs.ts';
import type { Output, Step } from './outputs.ts';
import type { Firing, State } from './state.ts';
import { SAIL_NOTCHES } from './sim/components/sails.ts';
import { pointerWorld, tubeFitted } from './view.ts';

// What is in front of the player, the one on top first. A key or a click goes to the first that takes it.

/** One thing that can be in front of the player. A handler returns what the key or click comes to, or null if it is not its to take. */
export interface Layer {
  active(s: State): boolean;
  key?(s: State, code: string): Step | null;
  /** A left click. */
  click?(s: State): Step | null;
}

/** Offer something to each active layer, the one on top first, until one takes it. If none does, nothing happens. */
export function offer(s: State, take: (layer: Layer) => Step | null | undefined): Step {
  for (const layer of LAYERS) {
    const taken = layer.active(s) ? take(layer) : null;
    if (taken) return taken;
  }
  return step(s);
}

/** The number keys choose which of her guns a click fires. */
const FIRING_KEYS: Record<string, Firing> = { Digit1: 'gun', Digit2: 'tube' };

// With the refit screen up, Escape shuts the label that is open, then goes back to the player's own
// ship, and then puts the screen away, which R does at once. She can still be steered and her sails
// set behind it, but nothing is fired, since where it would go cannot be seen.
const refitLayer: Layer = {
  active: (s) => s.refit !== null,
  key(s, code) {
    if (code === 'Space' || FIRING_KEYS[code]) return step(s);
    if (code !== 'KeyR' && code !== 'Escape') return null;
    const { topic, looking } = s.refit!;
    const next = code === 'KeyR' || (!topic && !looking) ? showRefit(s, false) : topic ? shutTopic(s) : lookAt(s, null);
    return step(next, { play: 'click' });
  },
  click: (s) => step(s),
};

/** Order one notch more sail, or one less. The sails are heard only if there is a notch to go. */
function sail(s: State, d: 1 | -1): Step {
  const { notch } = s.me.ship.sails;
  const heard: Output[] = (d === 1 ? notch < SAIL_NOTCHES : notch > 0) ? [{ play: 'sail' }] : [];
  return step(s, ...heard, { send: { c: 'sail', d } });
}

// A click fires at the point under the mouse, from every gun of the sort chosen
// that is loaded and can bear on it: 1 is her guns and 2 her torpedo tubes.
// R opens the refit screen, where her guns and the ship herself are changed. Space launches her torpedoes at the same
// point whichever is chosen, and does nothing on a ship with no tube fitted.
const sailingLayer: Layer = {
  active: () => true,
  key(s, code) {
    const firing = FIRING_KEYS[code];
    if (firing) {
      const can = firing === 'gun' || tubeFitted(s);
      return step(can ? chooseFiring(s, firing) : s, { play: can ? 'click' : 'error' });
    }
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        return sail(s, 1);
      case 'KeyS':
      case 'ArrowDown':
        return sail(s, -1);
      case 'Space': {
        if (!tubeFitted(s)) return null;
        const { x, y } = pointerWorld(s);
        return step(s, { send: { c: 'fire', x, y, type: 'tube' } });
      }
      case 'KeyR': {
        const opened = showRefit(s, true);
        // A ship that is sinking cannot be refitted, and the sound says so.
        return step(opened, { play: opened.refit ? 'open' : 'error' });
      }
    }
    return null;
  },
  click(s) {
    const { x, y } = pointerWorld(s);
    return step(s, { send: s.firing === 'tube' ? { c: 'fire', x, y, type: 'tube' } : { c: 'fire', x, y } });
  },
};

const LAYERS = [refitLayer, sailingLayer];
