import { gunsToward } from '../sim/components/guns.ts';
import { isAboard, isAtHelm } from '../sim/components/place.ts';
import { SAIL_NOTCHES } from '../sim/components/sails.ts';
import { def } from '../sim/kinds.ts';
import type { Firing, State } from '../state.ts';
import { pointerWorld, tubeFitted } from '../view.ts';

// The strip along the bottom of the screen: which of her guns a click fires and how many are
// loaded, what is left of her hull, and her sails. How it looks is in hud.css.

/** Below this much of her hull, the bar is red. */
const LOW = 0.35;

const percent = (share: number) => `${Math.round(Math.max(0, Math.min(1, share)) * 50) * 2}%`;

/** One lot of guns: its key, its name, and a dot for each gun on the side the cursor is, filled if it is loaded. */
function slot(s: State, type: Firing, key: string, name: string): string {
  const { x, y } = pointerWorld(s);
  const pips = gunsToward(s.me.ship, x, y, type).map((g) => `<span class="pip${g.loaded >= 1 ? ' ready' : ''}"></span>`);
  return `<div class="slot${s.firing === type ? ' chosen' : ''}">${key}${name}<span class="pips">${pips.join('')}</span></div>`;
}

/** What the strip reads now, as HTML. Empty for a player who is not aboard their ship. */
export function stripFor(s: State): string {
  const { ship, person } = s.me;
  if (!isAboard(person) || ship.hull.sinking > 0) return '';
  // The keys are only worth showing where there is a choice.
  const guns = !isAtHelm(person) ? '' : tubeFitted(s) ? slot(s, 'gun', '1 ', 'Guns') + slot(s, 'tube', '2 ', 'Torpedoes') : slot(s, 'gun', '', 'Guns');
  const left = ship.health.hp / def(ship, 'health').max;
  const sails = Array.from({ length: SAIL_NOTCHES }, (_, i) =>
    `<span class="sail${i < ship.sails.notch ? ' ordered' : ''}"><i style="height:${percent(ship.sails.set * SAIL_NOTCHES - i)}"></i></span>`);
  return (
    `<div class="guns">${guns}</div>` +
    `<div class="ship">${ship.hull.aground ? '<span class="aground">Aground</span>' : ''}` +
    `<div class="hull${left < LOW ? ' low' : ''}"><i style="width:${percent(left)}"></i></div><div class="sails">${sails.join('')}</div></div>`
  );
}

/** What each strip is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<HTMLElement, string>();

/** Show the strip as the state has it. */
export function showStrip(strip: HTMLElement, s: State): void {
  const html = stripFor(s);
  if (shown.get(strip) === html) return;
  shown.set(strip, html);
  strip.innerHTML = html;
  strip.hidden = html === '';
}
