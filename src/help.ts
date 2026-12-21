import type { State } from './state.ts';
import { mode, orderable, tubeFitted } from './view.ts';

// The bar of key hints along the bottom of the screen.

const HELP = {
  ship:
    '<b>W / S</b> raise / lower sails · <b>A / D</b> rudder · <b>Left click</b> fire at the cursor · ' +
    '<b>Shift + click</b> select · <b>R</b> refit · <b>F</b> leave the helm · <b>Hold F</b> dock / cast off / jump overboard · <b>Scroll</b> zoom',
  deck: '<b>W A S D</b> walk the deck · <b>F</b> take the helm (at the wheel) · <b>Hold F</b> jump overboard · <b>Scroll</b> zoom',
  foot: '<b>W A S D</b> walk / swim · <b>Left click</b> attack toward the cursor · <b>F</b> climb aboard (when beside your ship) · <b>Scroll</b> zoom',
};
const HAMMER_HELP = '<b>Left click</b> build the piece at the cursor · <b>Right click</b> choose a piece · <b>Middle click</b> remove · <b>R</b> turn a wall · <b>1</b> or <b>Esc</b> put the hammer away · <b>W A S D</b> still move';
/** Added to the hints at the helm of a ship that has a torpedo tube fitted. */
const TUBE_HELP = ' · <b>Space</b> torpedoes';
const ORDER_HELP = ' · <b>Right click</b> send the selected ship there, against a ship, or to gather floating goods (<b>Shift</b> to add to her orders)';
const ADMIN_HELP = ' · <b>T + click</b> put yourself, or the ship you steer, there';
const GRENADE_HELP = '<b>Left click</b> throw a grenade to the cursor · <b>1</b> or <b>Esc</b> put them away · <b>W A S D</b> still move';

/** Show the hints for what the player is doing now. The server decides when you have boarded or taken the helm, so they follow what it says. */
export function showHelp(bar: HTMLElement, s: State): void {
  const hands = mode(s.me) === 'ship' ? '' : ' · <b>1 2 3</b> weapon / hammer / grenade';
  const text = s.hand === 'grenade' ? GRENADE_HELP : s.hand === 'hammer' ? HAMMER_HELP : HELP[mode(s.me)] + (mode(s.me) === 'ship' && tubeFitted(s) ? TUBE_HELP : '') + hands + (orderable(s) ? ORDER_HELP : '') + ' · <b>M</b> sound' + (s.me.admin ? ADMIN_HELP : '');
  // The bar remembers what it is showing, so it is only rewritten when that changes.
  if (bar.dataset.shown === text) return;
  bar.dataset.shown = text;
  bar.innerHTML = text.replaceAll(' · ', ' &nbsp;·&nbsp; ');
  bar.hidden = false;
}
