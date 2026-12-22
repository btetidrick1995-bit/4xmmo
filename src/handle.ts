import { chooseMount, keyDown, keyUp, moveMouse, releaseKeys, say, setMuted, turnCamera, zoomBy } from './actions.ts';
import { buttonAt } from './buttons.ts';
import type { Button } from './buttons.ts';
import type { Press } from './events.ts';
import { offer } from './layers.ts';
import { step } from './outputs.ts';
import type { Step } from './outputs.ts';
import type { State } from './state.ts';
import { pointerWorld } from './view.ts';

// What the keyboard, the mouse and the buttons on screen lead to. Each function here decides
// what was meant, and returns the state that follows and the outputs that go with it.

/** What one thing the player did comes to. `buttons` is where the HUD last drew its buttons. */
export function handle(s: State, press: Press, buttons: readonly Button[]): Step {
  switch (press.on) {
    case 'key': {
      // A key held down repeats; only its first going down counts.
      const first = !s.keys.has(press.code);
      const down = keyDown(s, press.code);
      if (!first) return step(down);
      // M means the same whatever is open.
      if (press.code === 'KeyM') return step(say(setMuted(down, !s.muted), s.muted ? 'Sound on' : 'Sound off'), { mute: !s.muted });
      return offer(down, (layer) => layer.key?.(down, press.code));
    }
    case 'keyup':
      return step(keyUp(s, press.code));
    case 'mouse':
      return step(moveMouse(s, press.x, press.y));
    case 'click':
      return click(s, buttons);
    case 'wheel':
      return step(zoomBy(s, press.deltaY));
    case 'turn':
      return step(turnCamera(s, press.dx, press.dy));
    case 'blur':
      return step(releaseKeys(s));
  }
}

/** The left button went down on the canvas. */
function click(s: State, buttons: readonly Button[]): Step {
  // The refit screen gets the click first if it lands on one of its buttons, whatever else is going on.
  const pressed = s.refit ? pressButton(s, buttons) : null;
  if (pressed) return step(pressed.state, ...pressed.outputs, { play: 'click' });
  // An admin holding T has their ship put where they click.
  if (s.me.admin && s.keys.has('KeyT')) return step(s, { play: 'click' }, { send: { c: 'teleport', ...pointerWorld(s) } });
  return offer(s, (layer) => layer.click?.(s));
}

/** A click on the HUD: press the button under the mouse, if there is one. Null if the click is not the HUD's. */
function pressButton(s: State, buttons: readonly Button[]): Step | null {
  const press = buttonAt(buttons, s.mouse.x, s.mouse.y)?.press;
  if (!press) return null;
  switch (press.do) {
    case 'nothing':
      return step(s);
    case 'choose-mount':
      return step(chooseMount(s, press.mount));
    case 'fit':
      // The screen stays open, so that the next mount can be seen to.
      return step(s, { send: { c: 'fit', ship: press.ship, mount: press.mount, gun: press.gun } });
    case 'upgrade-ship':
      // The screen stays open here too, and shows her as she now is once the server has changed her.
      return step(s, { send: { c: 'upgrade-ship', ship: press.ship, to: press.to } });
    case 'fit-part':
      // The screen stays open, and shows the part as fitted once the server has fitted it.
      return step(s, { send: { c: 'fit-part', ship: press.ship, slot: press.slot, part: press.part } });
  }
}
