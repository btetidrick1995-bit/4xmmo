import { fixZoom, pinPointer, select, showRefit, takeInHand } from './actions.ts';
import { soundCheck } from './audio/sound.ts';
import type { State } from './state.ts';
import { pick } from './view.ts';

// Switches in the page's address for looking at one thing without playing up to it.

/** A world point from a parameter, written x,y. */
function point(param: string | null): number[] {
  return (param || '').split(',').map(Number);
}

/** What needs no world. */
export function debugStart(params: URLSearchParams): void {
  // ?soundcheck renders every sound silently and prints how loud each is.
  if (params.has('soundcheck')) {
    void soundCheck().then((report) => {
      const pre = document.createElement('pre');
      pre.id = 'soundcheck';
      pre.textContent = report;
      document.body.append(pre);
      // &report=url also posts it there, for a machine to read.
      if (params.get('report')) void fetch(params.get('report')!, { method: 'POST', mode: 'no-cors', body: report });
    });
  }
}

/** The client's state as the switches would have it at the start, once there is a world to look at. */
export function debugJoin(s: State, params: URLSearchParams): State {
  // &zoom=1 sets the starting zoom.
  if (params.has('zoom')) s = fixZoom(s, Number(params.get('zoom')));
  // &select=x,y opens the detail view on whatever is at that world point.
  if (params.has('select')) {
    const [x, y] = point(params.get('select'));
    s = select(s, pick(s, x, y));
  }
  // &refit=1 opens the refit screen, if the player starts at the helm of a ship. It opens as R opens it, on her first mount.
  if (params.has('refit')) s = showRefit(s, true);
  // &grenade=1 starts with a grenade in hand. With it, &cursor=x,y puts the cursor at a world point.
  if (params.has('grenade')) s = takeInHand(s, 'grenade');
  if (params.has('cursor') && params.has('grenade')) {
    const [x, y] = point(params.get('cursor'));
    s = pinPointer(s, x, y);
  }
  return s;
}
