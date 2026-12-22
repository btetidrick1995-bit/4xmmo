import { attack, chooseFiring, select, showRefit, startHold, takeInHand } from './actions.ts';
import { step } from './outputs.ts';
import type { Output, Step } from './outputs.ts';
import type { Firing, Hand, State } from './state.ts';
import { handsFree, hasGrenade, pick, pointerWorld, tubeFitted } from './view.ts';
import { isAboard, isAtHelm } from './sim/components/place.ts';

// What is in front of the player, the one on top first. A key or a click goes to the first that takes it.

/** One thing that can be in front of the player. A handler returns what the key or click comes to, or null if it is not its to take. */
export interface Layer {
  active(s: State): boolean;
  key?(s: State, code: string): Step | null;
  /** A left click. `shift` is whether Shift was held. */
  click?(s: State, shift: boolean): Step | null;
}

/** Offer something to each active layer, the one on top first, until one takes it. If none does, nothing happens. */
export function offer(s: State, take: (layer: Layer) => Step | null | undefined): Step {
  for (const layer of LAYERS) {
    const taken = layer.active(s) ? take(layer) : null;
    if (taken) return taken;
  }
  return step(s);
}

// With the refit screen open, R or Escape puts it away, and the mouse works the screen: a click
// that lands on none of its buttons (see handle.ts) does nothing. Every other key goes on to the
// layers beneath, so she can still be steered and her sails set while it is open.
const refitLayer: Layer = {
  active: (s) => s.refit !== null,
  key: (s, code) => (code === 'Escape' || code === 'KeyR' ? step(showRefit(s, false), { play: 'click' }) : null),
  click: (s) => step(s),
};

const detailLayer: Layer = {
  active: (s) => s.selected !== null,
  key: (s, code) => (code === 'Escape' ? step(select(s, null)) : null),
};

// With a grenade in hand, a click throws it to where the mouse is, and the next one is in hand
// until they run out. Escape puts it away.
const grenadeLayer: Layer = {
  active: (s) => s.hand === 'grenade',
  key: (s, code) => (code === 'Escape' ? step(takeInHand(s, 'weapon'), { play: 'click' }) : null),
  click(s) {
    // The arm is still recovering from the last one.
    if (s.me.person.thrower.cooldown > 0) return step(s, { play: 'error' });
    const { x, y } = pointerWorld(s);
    return step(s, { send: { c: 'throw', x, y } });
  },
};

/** The number keys at the helm choose which of her guns a click fires. */
const FIRING_KEYS: Record<string, Firing> = { Digit1: 'gun', Digit2: 'tube' };

// At the helm, a click fires at the point under the mouse, from every gun of the sort chosen
// that is loaded and can bear on it: 1 is her guns and 2 her torpedo tubes. With Shift held it selects, as it does anywhere else.
// R opens the refit screen, where her guns are changed. Space launches her torpedoes at the same
// point whichever is chosen. A ship with no tube fitted has no use
// for Space, and it is passed on as any other key is.
const helmLayer: Layer = {
  active: (s) => isAtHelm(s.me.person),
  key(s, code) {
    const firing = FIRING_KEYS[code];
    if (firing) {
      const can = firing === 'gun' || tubeFitted(s);
      return step(can ? chooseFiring(s, firing) : s, { play: can ? 'click' : 'error' });
    }
    if (code === 'Space') {
      if (!tubeFitted(s)) return null;
      const { x, y } = pointerWorld(s);
      return step(s, { send: { c: 'fire', x, y, type: 'tube' } });
    }
    if (code !== 'KeyR') return null;
    const opened = showRefit(s, true);
    // A ship that is sinking cannot be refitted, and the sound says so.
    return step(opened, { play: opened.refit ? 'open' : 'error' });
  },
  click(s, shift) {
    if (shift) return null;
    const { x, y } = pointerWorld(s);
    return step(s, { send: s.firing === 'tube' ? { c: 'fire', x, y, type: 'tube' } : { c: 'fire', x, y } });
  },
};

/** The number keys choose what is in hand. */
const HAND_KEYS: Record<string, Hand> = { Digit1: 'weapon', Digit3: 'grenade' };

// Tap F for the context action. Hold it to jump overboard from anywhere aboard.
const worldLayer: Layer = {
  active: () => true,
  key(s, code) {
    const { me } = s;
    const hand = HAND_KEYS[code];
    if (hand) {
      // Only with hands free, and a grenade only if there is one.
      const can = handsFree(s) && (hand !== 'grenade' || hasGrenade(s));
      return step(can ? takeInHand(s, hand) : s, { play: can ? 'click' : 'error' });
    }
    const sail: Output[] = [];
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        if (isAtHelm(me.person) && me.ship.sails.notch < 3) sail.push({ play: 'sail' });
        return step(s, ...sail, { send: { c: 'sail', d: 1 } });
      case 'KeyS':
      case 'ArrowDown':
        if (isAtHelm(me.person) && me.ship.sails.notch > 0) sail.push({ play: 'sail' });
        return step(s, ...sail, { send: { c: 'sail', d: -1 } });
      case 'KeyF':
        // Aboard, F waits to see if it is a tap or a hold. In the water there is
        // nothing to hold for, so it acts at once.
        if (isAboard(me.person)) return step(startHold(s, 'KeyF'));
        return step(s, { send: { c: 'interact' } });
    }
    return step(s);
  },
  // A click on something selects it. On empty ground it is a punch (and puts the details away),
  // and on a creature it is both: you swing at it and see how it is doing.
  click(s) {
    const { x, y } = pointerWorld(s);
    const ref = pick(s, x, y);
    const selected = select(s, ref);
    return step(!ref || ref.kind === 'creature' ? attack(selected) : selected, ...(ref ? [{ play: 'click' } as const] : []));
  },
};

const LAYERS = [refitLayer, detailLayer, grenadeLayer, helmLayer, worldLayer];
