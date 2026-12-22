// Checks what the keyboard and the mouse lead to, with no browser: each check hands
// handle() or update() a state and what the player did, and looks at the state and
// the outputs that come back. Run with `npm run test:input`.
import { chooseMount, closeStale, takeWorld } from '../src/actions.ts';
import type { Button } from '../src/buttons.ts';
import { toScreen, toWorld } from '../src/camera.ts';
import type { Press } from '../src/events.ts';
import { handle } from '../src/handle.ts';
import type { Output, Step } from '../src/outputs.ts';
import type { Command } from '../src/sim/commands.ts';
import { rebuild } from '../src/sim/components/hull.ts';
import { restoreGuns } from '../src/sim/components/guns.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { def, KINDS } from '../src/sim/kinds.ts';
import type { GameEvent, World } from '../src/sim/game.ts';
import { distanceToNearestShoreline, HOME } from '../src/sim/islands.ts';
import { groundHeight } from '../src/ground.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { TOAST_MS } from '../src/toasts.ts';
import { update } from '../src/update.ts';
import { pointerWorld, readInput } from '../src/view.ts';
import { shipAt, soloGame } from './solo.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}

const VIEW = { width: 1280, height: 800, dpr: 1 };

/**
 * Freeze a state and the plain values in it, so that any step that tried to change the state
 * it was given would throw. The world is left alone: the checks set it up as they go.
 */
function frozen(s: State): State {
  for (const v of [s.viewport, s.toasts, s.cam, s.mouse, s.refit]) if (v) Object.freeze(v);
  return Object.freeze(s);
}

/** A fresh client looking at a world as the one player in it. */
const client = (g: ReturnType<typeof soloGame>): State => frozen(defaults(g, g.local.id, VIEW, 1000, false));
const atHome = (): State => client(soloGame());

// Open water: the first cell centre with no island within 450 m.
let SEA = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (distanceToNearestShoreline(p.x, p.y) >= 450) { SEA = p; break search; }
    }
const atSea = (): State => client(soloGame(1, SEA));

/** Do several things one after another, freezing the state between them, and gather the outputs. */
function play(s: State, presses: Press[], buttons: Button[] = []): Step {
  const outputs: Output[] = [];
  for (const p of presses) {
    const st = handle(frozen(s), p, buttons);
    s = st.state;
    outputs.push(...st.outputs);
  }
  return { state: frozen(s), outputs };
}
const key = (code: string): Press => ({ on: 'key', code });
const click = (): Press => ({ on: 'click' });
const sent = (st: Step): Command[] => st.outputs.flatMap((o) => ('send' in o ? [o.send] : []));
const played = (st: Step): string[] => st.outputs.flatMap((o) => ('play' in o ? [o.play] : []));
/** The same state with the mouse over a world point. */
const at = (s: State, x: number, y: number): State => frozen({ ...s, mouse: toScreen(s.cam, VIEW, x, y) });
/** One whole frame with nothing happening in the world. */
const frame = (s: State, now: number, keyPresses: Press[] = [], events: GameEvent[] = [], world: World = s.world): Step =>
  update(frozen(s), { now, world, you: s.me.id, events, keyPresses, viewport: VIEW, buttons: [] });

// --- Keys and sound ---------------------------------------------------------------------
{
  const held = play(atSea(), [key('KeyW'), key('KeyW'), key('KeyW')]);
  check('a key held down counts once', sent(held).length === 1 && sent(held)[0].c === 'sail', `three keydowns of W without a keyup: ${sent(held).length} sent`);
  const furled = atSea();
  furled.me.ship.sails.notch = 0;
  const [more, less] = [play(furled, [key('ArrowUp')]), play(furled, [key('KeyS')])];
  check('W asks for more sail and S for less, and the sails are heard only if there is a notch to go', (sent(more)[0] as { d?: number }).d === 1 && played(more).join() === 'sail' && (sent(less)[0] as { d?: number }).d === -1 && played(less).length === 0, `with none set: up sent ${JSON.stringify(sent(more))} and played "${played(more)}"; down sent ${JSON.stringify(sent(less))} and played "${played(less)}"`);
  const steering = readInput(play(furled, [key('KeyD')]).state).turn;
  check('D puts the rudder over to starboard and A to port', steering === 1 && readInput(play(furled, [key('KeyA')]).state).turn === -1, `D: ${steering}`);

  const s = atSea();
  const fired = sent(play(s, [{ on: 'mouse', x: 300, y: 200 }, click()]));
  const aimed = pointerWorld({ ...s, mouse: { x: 300, y: 200 } } as State);
  const shot = fired[0] as { c: string; x: number; y: number } | undefined;
  check('a left click fires at the point under the mouse', fired.length === 1 && shot?.c === 'fire' && Math.abs(shot.x - aimed.x) < 0.01 && Math.abs(shot.y - aimed.y) < 0.01, `sent ${JSON.stringify(shot)}; the mouse is over ${aimed.x.toFixed(1)}, ${aimed.y.toFixed(1)}`);
  const steel = play(client(soloGame(1, SEA, 'destroyer')), [{ on: 'mouse', x: 300, y: 200 }]).state;
  const [follow, under] = [readInput(steel).aimAt, pointerWorld(steel)];
  const unled = readInput(play(s, [{ on: 'mouse', x: 300, y: 200 }]).state).aimAt;
  check('turrets are sent the point under the mouse to follow, and a ship with none sends no point', follow?.x === under.x && follow.y === under.y && unled === undefined, `a destroyer: ${JSON.stringify(follow)}; a brig: ${JSON.stringify(unled)}`);
  const keys = play(s, [key('KeyQ'), key('KeyE'), key('KeyF'), key('Digit3'), key('Escape')]);
  check('keys that mean nothing do nothing', keys.outputs.length === 0, `${keys.outputs.length} outputs`);

  // Space launches torpedoes. No ship has a mount for a tube yet, so a brig's first mount is made one while this is checked, and put back after.
  const mounts = KINDS.brig.guns.mounts as Mount[];
  // A brig as she is built, asked first: she has no mount for a tube.
  const none = play(s, [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
  const refused = play(s, [key('Digit2')]);
  mounts[0].type = 'tube';
  try {
    const g = soloGame(1, SEA);
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), ['torpedo-tube']);
    const tubed = client(g);
    const launched = play(tubed, [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
    const over = pointerWorld({ ...tubed, mouse: { x: 300, y: 200 } } as State);
    const torpedo = sent(launched)[0] as { c: string; x: number; y: number; type?: string } | undefined;
    check('on a ship with a tube fitted, Space launches torpedoes at the point under the mouse', sent(launched).length === 1 && torpedo?.c === 'fire' && torpedo.type === 'tube' && Math.abs(torpedo.x - over.x) < 0.01 && Math.abs(torpedo.y - over.y) < 0.01 && played(launched).length === 0, `sent ${JSON.stringify(torpedo)}; the mouse is over ${over.x.toFixed(1)}, ${over.y.toFixed(1)}`);
    const gun = sent(play(tubed, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { c: string; type?: string } | undefined;
    check('and a left click still fires her guns, with no sort named', gun?.c === 'fire' && !('type' in gun), `sent ${JSON.stringify(gun)}`);
    const chosen = play(tubed, [key('Digit2')]);
    const fires = (st: State) => (sent(play(st, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { type?: string } | undefined)?.type ?? 'guns';
    const back = play(chosen.state, [key('Digit1')]);
    check('2 has a click launch torpedoes and 1 has it fire the guns again, and 2 is refused with no tube', fires(chosen.state) === 'tube' && fires(back.state) === 'guns' && refused.state.firing === 'gun' && played(refused)[0] === 'error', `after 2 a click fires ${fires(chosen.state)}, after 1 ${fires(back.state)}; with no tube, ${refused.state.firing} and "${played(refused)[0]}"`);
    // The tube taken off again: the mount is there and nothing stands on it.
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), [null]);
    const empty = play(client(g), [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
    const lost = closeStale({ ...client(g), firing: 'tube' });
    check('a ship that has lost her tubes goes back to firing her guns', lost.firing === 'gun', `firing ${lost.firing}`);
    check('Space does nothing at all on a ship with no tube fitted', empty.outputs.length === 0 && none.outputs.length === 0, `with an empty tube mount: ${JSON.stringify(empty.outputs)}; with no tube mount: ${JSON.stringify(none.outputs)}`);
  } finally {
    mounts[0].type = 'gun';
  }

  {
    const paid = atSea();
    const now = takeWorld(paid, { ...paid.world, players: paid.world.players.map((p) => ({ ...p, gold: p.gold + 50 })) }, paid.me.id);
    const same = takeWorld(now, now.world, now.me.id);
    check('a change in gold is said once, with what there is now', now.toasts.length === 1 && now.toasts[0].text.startsWith('+50 gold') && same.toasts.length === 1, now.toasts.map((t) => t.text).join('; '));
  }

  const off = play(atHome(), [key('KeyM')]);
  const on = play(off.state, [{ on: 'keyup', code: 'KeyM' }, key('KeyM')]);
  const mute = off.outputs.find((o) => 'mute' in o) as { mute: boolean } | undefined;
  check('M turns sound off and on, and says so', off.state.muted && mute?.mute === true && off.state.toasts.at(-1)?.text === 'Sound off' && !on.state.muted && on.state.toasts.at(-1)?.text === 'Sound on', `first M: muted ${off.state.muted}, "${off.state.toasts.at(-1)?.text}"; second: muted ${on.state.muted}, "${on.state.toasts.at(-1)?.text}"`);
}

// --- A whole frame -------------------------------------------------------------------------
// The camera: an eye that is somewhere, looking at the world.
{
  const g = soloGame(1, SEA);
  g.maxEnemies = 0; g.ships = [g.player];
  const s = client(g);
  // From the screen to the world and back is where it started, whichever way the camera looks.
  let worst = 0;
  for (const turn of [-1.57, 0.4, 2.5]) for (const tilt of [0.2, 0.7, 1.4]) for (const [x, y] of [[640, 400], [200, 700], [1100, 500]]) {
    const cam = { ...s.cam, turn, tilt };
    const on = toWorld(cam, VIEW, x, y);
    const back = toScreen(cam, VIEW, on.x, on.y);
    worst = Math.max(worst, Math.hypot(back.x - x, back.y - y));
  }
  const middle = toWorld(s.cam, VIEW, 640, 400);
  const north = toScreen(s.cam, VIEW, s.cam.x, s.cam.y - 40);
  const behind = toScreen(s.cam, VIEW, s.cam.x, s.cam.y + 5000);
  check('the screen and the world agree on where things are', worst < 0.01 && Math.hypot(middle.x - s.cam.x, middle.y - s.cam.y) < 1e-6 && Math.abs(north.x - 640) < 1e-6 && north.y < 400 && north.scale < s.cam.zoom && behind.y > VIEW.height, `there and back within ${worst.toFixed(4)} px; a place to the north is higher up and smaller; one behind the camera is off the bottom`);

  // A ship stands up out of the water: pointing at her masts is pointing at her.
  const other = shipAt(g, g.player.pos.x + 10, g.player.pos.y - 90);
  const t = client(g);
  const masts = toScreen(t.cam, VIEW, other.pos.x, other.pos.y, 10);
  const at = pointerWorld({ ...t, mouse: masts } as State);
  const beyond = toWorld(t.cam, VIEW, masts.x, masts.y);
  const own = toScreen(t.cam, VIEW, g.player.pos.x, g.player.pos.y, 6);
  const past = pointerWorld({ ...t, mouse: own } as State);
  check('pointing at a ship\'s masts is pointing at her, and your own ship is looked past', Math.hypot(at.x - other.pos.x, at.y - other.pos.y) < 14 && Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y) > 14 && Math.hypot(past.x - g.player.pos.x, past.y - g.player.pos.y) > 5, `${Math.hypot(at.x - other.pos.x, at.y - other.pos.y).toFixed(0)} m from her middle, where the sea under the mouse is ${Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y).toFixed(0)} m past it`);

  // The ground has a height, the same for whoever asks, and pointing at a hill is pointing at the place on it.
  let hill = { x: 0, y: 0, high: 0 };
  for (let x = -500; x <= 500; x += 20) for (let y = -500; y <= 500; y += 20) {
    const [hx, hy] = [HOME.middle.x + x, HOME.middle.y + y];
    if (groundHeight(hx, hy) > hill.high) hill = { x: hx, y: hy, high: groundHeight(hx, hy) };
  }
  const h = client(soloGame());
  const over = { ...h.cam, x: hill.x, y: hill.y, z: hill.high };
  const top = pointerWorld({ ...h, cam: over, mouse: toScreen(over, VIEW, hill.x, hill.y, hill.high) } as State);
  check('land is above the sea and the sea bed below it, and a hill is pointed at where it stands', hill.high > 4 && groundHeight(SEA.x, SEA.y) < 0 && Math.hypot(top.x - hill.x, top.y - hill.y) < 1.5, `the highest hill is ${hill.high.toFixed(1)} m; pointing at it misses by ${Math.hypot(top.x - hill.x, top.y - hill.y).toFixed(2)} m`);

  // Dragging turns the camera.
  const drag: Press = { on: 'turn', dx: 100, dy: -1000 };
  const turned = play(s, [drag]).state;
  check('a drag turns and tilts the camera, never under the sea', turned.cam.turn !== s.cam.turn && turned.cam.tilt > 0, `turned ${(turned.cam.turn - s.cam.turn).toFixed(2)}, tilt ${turned.cam.tilt}`);
}

{
  const slow = frame(atHome(), 6000);
  check('a long gap between frames counts as a tenth of a second', slow.state.dt === 0.1 && slow.state.now === 6000, `5 s gap: dt ${slow.state.dt}`);

  const broke = (what: 'mast' | 'gun'): GameEvent => ({ type: 'broke', what, x: 0, y: 0, to: 0 });
  const got = frame(atHome(), 1016, [], [broke('gun')]);
  const more = frame(got.state, 1500, [], [broke('mast')]);
  const later = frame(more.state, 1500 + TOAST_MS + 100);
  check('what happens in the world goes up as a message, and comes down in time', got.state.toasts.length === 1 && got.state.toasts[0].text === 'A gun is knocked out' && more.state.toasts.length === 2 && later.state.toasts.length === 0, `"${got.state.toasts[0]?.text}", then ${more.state.toasts.length} up, then ${later.state.toasts.length} left`);

  const mid = frame(atHome(), 1016, [{ on: 'mouse', x: 640, y: 400 }]).state;
  const p = pointerWorld(mid);
  const corner = pointerWorld(frame(mid, 1032, [{ on: 'mouse', x: 0, y: 0 }]).state);
  check('the mouse points at the world through the camera', Math.abs(p.x - mid.cam.x) < 1e-6 && Math.abs(p.y - mid.cam.y) < 3 && corner.x < p.x - 40 && corner.y < p.y - 25, `middle of the view: ${(p.x - mid.cam.x).toFixed(2)}, ${(p.y - mid.cam.y).toFixed(2)} from the camera; corner: ${(corner.x - p.x).toFixed(0)}, ${(corner.y - p.y).toFixed(0)} m`);

  const zoomed = frame(atHome(), 1016, [{ on: 'wheel', deltaY: -200 }]).state;
  const lost = frame(atHome(), 1016, [key('KeyD'), { on: 'blur' }]).state;
  check('the wheel zooms in, and losing the window lets every key go', zoomed.zoom > atHome().zoom && lost.keys.size === 0, `zoom ${atHome().zoom} → ${zoomed.zoom.toFixed(1)}; keys down after blur: ${lost.keys.size}`);
}

// --- The refit screen ----------------------------------------------------------------------
{
  const cutter = (): State => client(soloGame(1, SEA, 'cutter'));
  const s = cutter();
  const up: Press = { on: 'keyup', code: 'KeyR' };
  const opened = play(s, [key('KeyR')]);
  const again = play(opened.state, [up, key('KeyR')]);
  const escaped = play(opened.state, [key('Escape')]);
  check('R opens the refit screen on her first mount, and R or Escape shuts it', opened.state.refit?.mount === 0 && played(opened)[0] === 'open' && again.state.refit === null && escaped.state.refit === null, `R: ${JSON.stringify(opened.state.refit)}; R again: ${JSON.stringify(again.state.refit)}; Escape: ${JSON.stringify(escaped.state.refit)}`);

  // The buttons as the screen lays them out: its backing over the whole view, a row for a mount, and a gun.
  const ship = s.me.ship;
  const screen: Button[] = [
    { x: 0, y: 0, w: VIEW.width, h: VIEW.height, press: { do: 'nothing' } },
    { x: 30, y: 100, w: 200, h: 20, press: { do: 'choose-mount', mount: 3 } },
    { x: 300, y: 100, w: 200, h: 40, press: { do: 'fit', ship: ship.id, mount: 3, gun: 'bronze-light-cannon' } },
  ];
  const chose = play(opened.state, [{ on: 'mouse', x: 40, y: 110 }, click()], screen);
  const none = play(opened.state, [{ on: 'mouse', x: 40, y: 110 }, click()], [{ ...screen[1], press: { do: 'choose-mount', mount: 99 } }]);
  const bought = play(chose.state, [{ on: 'mouse', x: 310, y: 110 }, click()], screen);
  const fitted = sent(bought)[0] as Extract<Command, { c: 'fit' }> | undefined;
  check('a click on a mount chooses it, and a click on a gun asks for it to be fitted there', chose.state.refit?.mount === 3 && sent(chose).length === 0 && none.state.refit?.mount === 0 && sent(bought).length === 1 && fitted?.c === 'fit' && fitted.ship === ship.id && fitted.mount === 3 && fitted.gun === 'bronze-light-cannon' && bought.state.refit?.mount === 3, `mount row: ${JSON.stringify(chose.state.refit)}; a mount she has not: ${JSON.stringify(none.state.refit)}; gun: sent ${JSON.stringify(fitted)}, still open on ${bought.state.refit?.mount}`);

  // A kind of ship she can be changed for, as the screen lays it out at its foot. A click asks for her to be changed, and the screen stays open.
  const kinds: Button[] = [...screen, { x: 30, y: 300, w: 560, h: 40, press: { do: 'upgrade-ship', ship: ship.id, to: 'sloop' } }];
  const changed = play(chose.state, [{ on: 'mouse', x: 40, y: 310 }, click()], kinds);
  const asked = sent(changed)[0] as Extract<Command, { c: 'upgrade-ship' }> | undefined;
  // The server then changes her: a cutter with her sixth mount chosen becomes a sloop, which has four, and the screen goes back to her first.
  const five = chooseMount(play(cutter(), [key('KeyR')]).state, 5);
  const kept = closeStale(five).refit;
  rebuild(five.me.ship, 'sloop');
  const after = closeStale(five);
  check('a click on a kind of ship asks for her to be changed for it, and a mount she no longer has is not left chosen', sent(changed).length === 1 && asked?.c === 'upgrade-ship' && asked.ship === ship.id && asked.to === 'sloop' && played(changed).includes('click') && changed.state.refit?.mount === 3 && five.refit?.mount === 5 && kept?.mount === 5 && after.refit?.mount === 0, `sent ${JSON.stringify(asked)}, still open on ${changed.state.refit?.mount}; mount 5 of a cutter chosen: ${JSON.stringify(kept)}, and once she is a sloop: ${JSON.stringify(after.refit)}`);

  // A sailcloth and a rudder, as the screen lays them out side by side under the guns. A click on one asks for it to be fitted, and the screen stays open on the mount it was on.
  const parts: Button[] = [
    ...screen,
    { x: 30, y: 240, w: 270, h: 40, press: { do: 'fit-part', ship: ship.id, slot: 'cloth', part: 'fine' } },
    { x: 310, y: 240, w: 270, h: 40, press: { do: 'fit-part', ship: ship.id, slot: 'rudder', part: 'balanced' } },
  ];
  const cloth = play(chose.state, [{ on: 'mouse', x: 40, y: 250 }, click()], parts);
  const rudder = play(chose.state, [{ on: 'mouse', x: 320, y: 250 }, click()], parts);
  const part = (st: Step) => sent(st)[0] as Extract<Command, { c: 'fit-part' }> | undefined;
  check('a click on a sailcloth or a rudder asks for it to be fitted, and the screen stays open', sent(cloth).length === 1 && part(cloth)?.c === 'fit-part' && part(cloth)?.ship === ship.id && part(cloth)?.slot === 'cloth' && part(cloth)?.part === 'fine' && sent(rudder).length === 1 && part(rudder)?.slot === 'rudder' && part(rudder)?.part === 'balanced' && played(cloth).includes('click') && cloth.state.refit?.mount === 3 && rudder.state.refit?.mount === 3, `sent ${JSON.stringify(part(cloth))} and ${JSON.stringify(part(rudder))}, still open on ${cloth.state.refit?.mount}`);

  // A click beside the panel would fire her guns if the screen were shut.
  const stray = play(opened.state, [{ on: 'mouse', x: 900, y: 600 }, click()], screen);
  const bare = play(opened.state, [{ on: 'mouse', x: 900, y: 600 }, click()]);
  const sailed = play(opened.state, [key('KeyW')]);
  check('with the screen open a click elsewhere does not fire, and she can still be sailed', sent(stray).length === 0 && sent(bare).length === 0 && stray.state.refit !== null && bare.state.refit !== null && sent(sailed)[0]?.c === 'sail' && sailed.state.refit !== null, `a click beside the panel: ${sent(stray).length} sent; with no buttons drawn: ${sent(bare).length} sent; W: sent ${sent(sailed)[0]?.c}`);

  const sinking = cutter();
  const open = play(sinking, [key('KeyR')]).state;
  const kept2 = closeStale(open).refit;
  sinking.me.ship.hull.sinking = 1;
  const refused = play(sinking, [key('KeyR')]);
  check('the refit screen shuts itself on a sinking ship, and will not open on one', kept2?.mount === 0 && closeStale(open).refit === null && refused.state.refit === null && played(refused)[0] === 'error', `afloat: ${JSON.stringify(kept2)}; sinking: ${JSON.stringify(closeStale(open).refit)}, R heard "${played(refused)[0]}"`);
}

// --- An admin puts their ship somewhere ---------------------------------------------------
{
  const g = soloGame();
  const plain = client(g);
  const there = { x: plain.me.ship.pos.x + 40, y: plain.me.ship.pos.y + 60 };
  const refused = sent(play(at(plain, there.x, there.y), [key('KeyT'), click()]));
  g.local.admin = true;
  const admin = client(g);
  const went = sent(play(at(admin, there.x, there.y), [key('KeyT'), click()]))[0] as Extract<Command, { c: 'teleport' }> | undefined;
  const without = sent(play(at(admin, there.x, there.y), [click()]));
  const letGo = sent(play(at(admin, there.x, there.y), [key('KeyT'), { on: 'keyup', code: 'KeyT' }, click()]));
  check('an admin holding T and clicking asks for their ship to be put at the cursor, and nobody else does', !refused.some((c) => c.c === 'teleport') && went?.c === 'teleport' && Math.hypot(went.x - there.x, went.y - there.y) < 5 && !without.some((c) => c.c === 'teleport') && !letGo.some((c) => c.c === 'teleport'), `not an admin: sent ${JSON.stringify(refused)}; an admin: sent ${JSON.stringify(went)}; without T: ${JSON.stringify(without)}`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall input checks passed');
process.exit(failures ? 1 : 0);
