// Checks what the keyboard and the mouse lead to, with no browser: each check hands
// handle() or update() a state and what the player did, and looks at the state and
// the outputs that come back. Run with `npm run test:input`.
import { chooseMount, closeStale, pinPointer, showMarks, takeWorld } from '../src/actions.ts';
import type { Button } from '../src/buttons.ts';
import { toScreen, toWorld } from '../src/camera.ts';
import type { Press } from '../src/events.ts';
import { handle } from '../src/handle.ts';
import type { Output, Step } from '../src/outputs.ts';
import type { Command } from '../src/sim/commands.ts';
import { addShip } from '../src/sim/game.ts';
import { each } from '../src/sim/entities.ts';
import { dropItems } from '../src/sim/components/stack.ts';
import { rebuild } from '../src/sim/components/hull.ts';
import { restoreGuns } from '../src/sim/components/guns.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { def, KINDS } from '../src/sim/kinds.ts';
import type { GameEvent, World } from '../src/sim/game.ts';
import { placeGhost } from '../src/sim/components/building.ts';
import { distanceToNearestShoreline, HOME } from '../src/sim/islands.ts';
import { groundHeight, PIER_HEIGHT, standHeight } from '../src/ground.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { TOAST_MS } from '../src/toasts.ts';
import { update } from '../src/update.ts';
import { pointerWorld, readInput } from '../src/view.ts';
import { soloGame } from './solo.ts';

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
  for (const v of [s.viewport, s.toasts, s.cam, s.zoom, s.mouse, s.pinned, s.refit]) if (v) Object.freeze(v);
  return Object.freeze(s);
}

/** A fresh client looking at a world, on foot on the home beach. */
/** A fresh client looking at a world as the one player in it. */
const client = (g: ReturnType<typeof soloGame>): State => frozen(defaults(g, g.local.id, VIEW, 1000, false));
const ashore = (): State => client(soloGame());

// Open water, for a client at the helm: the first cell centre with no island within 450 m.
let SEA = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (distanceToNearestShoreline(p.x, p.y) >= 450) { SEA = p; break search; }
    }
const atHelm = (): State => client(soloGame(1, SEA));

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
const click = (button: 0 | 1 | 2 = 0, shift = false): Press => ({ on: 'click', button, shift });
const sent = (st: Step): Command[] => st.outputs.flatMap((o) => ('send' in o ? [o.send] : []));
const played = (st: Step): string[] => st.outputs.flatMap((o) => ('play' in o ? [o.play] : []));
/** The same state with the cursor held at a world point. */
const at = (s: State, x: number, y: number): State => frozen(pinPointer(s, x, y));
/** One whole frame with nothing happening in the world. */
const frame = (s: State, now: number, keyPresses: Press[] = [], events: GameEvent[] = [], world: World = s.world): Step =>
  update(frozen(s), { now, world, you: s.me.id, events, keyPresses, viewport: VIEW, buttons: [] });

// --- What is in hand ---------------------------------------------------------------
{
  const hammer = play(ashore(), [key('Digit2')]);
  const grenade = play(ashore(), [key('Digit3')]);
  const back = play(grenade.state, [key('Digit1')]);
  check('1, 2 and 3 take the weapon, the hammer and a grenade in hand', hammer.state.hand === 'hammer' && grenade.state.hand === 'grenade' && back.state.hand === 'weapon' && played(hammer)[0] === 'click', `2: ${hammer.state.hand}; 3: ${grenade.state.hand}; then 1: ${back.state.hand}`);

  const wheel = play(atHelm(), [key('Digit2')]);
  check('nothing can be taken in hand at the wheel', wheel.state.hand === 'weapon' && played(wheel)[0] === 'error', `2 at the helm: holding the ${wheel.state.hand}, heard "${played(wheel)[0]}"`);

  const none = ashore();
  none.me.person.storage.items.grenade = 0;
  const refused = play(none, [key('Digit3')]);
  const spent = grenade.state;
  spent.me.person.storage.items.grenade = 0;
  check('a grenade is only in hand while there is one', refused.state.hand === 'weapon' && played(refused)[0] === 'error' && closeStale(spent).hand === 'weapon', `3 with none: holding the ${refused.state.hand}; the last one thrown: holding the ${closeStale(spent).hand}`);
}

// --- Orders --------------------------------------------------------------------------
{
  const g = soloGame();
  const sloop = addShip(g, g.local, 'sloop');
  const enemy = g.ships.find((o) => o.owner === undefined)!;
  dropItems(g, g.player.pos.x + 40, g.player.pos.y + 300, 'timber', 3, 0);
  const goods = [...each(g, 'pos', 'stack')].at(-1)!;
  const s = client(g);
  const c = s.me.person;
  const chosen = play(at(s, sloop.pos.x, sloop.pos.y), [click()]).state;
  const there = { x: c.pos.x + 40, y: c.pos.y + 300 };
  const sentTo = play(at(chosen, there.x, there.y), [click(2)]);
  const added = play(at(chosen, there.x, there.y), [click(2, true)]);
  const order = sent(sentTo)[0] as Extract<Command, { c: 'order' }> | undefined;
  const nothing = play(at(s, there.x, there.y), [click(2)]);
  const theirs = play(at(play(at(s, enemy.pos.x, enemy.pos.y), [click()]).state, there.x, there.y), [click(2)]);
  const hammer = play(at(play(chosen, [key('Digit2')]).state, there.x, there.y), [click(2)]);
  check('a right click with a ship of yours selected sends her to the cursor', chosen.selected?.id === sloop.id && order?.c === 'order' && order.unit === sloop.id && order.order.x === there.x && order.order.y === there.y && !order.queue && (sent(added)[0] as { queue?: boolean }).queue === true && played(sentTo)[0] === 'click' && sent(nothing).length === 0 && sent(theirs).length === 0 && sent(hammer).length === 0 && hammer.state.menu, `sent ${JSON.stringify(order)}; with shift, queue: ${(sent(added)[0] as { queue?: boolean })?.queue}; nothing selected: ${sent(nothing).length} sent; an enemy selected: ${sent(theirs).length} sent; hammer in hand: list open ${hammer.state.menu}`);
  const against = sent(play(at(chosen, enemy.pos.x, enemy.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  const own = sent(play(at(chosen, g.player.pos.x, g.player.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  check('a right click on another ship sends her against it, and on one of your own sends her there', against?.order.do === 'attack' && against.order.target === enemy.id && against.unit === sloop.id && own?.order.do === 'move', `on an enemy: ${JSON.stringify(against?.order)}; on your other ship: ${JSON.stringify(own?.order)}`);
  const afloat = sent(play(at(chosen, goods.pos.x, goods.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  check('a right click on goods afloat sends her to gather them', afloat?.order.do === 'gather' && afloat.order.from === goods.id && afloat.unit === sloop.id, `on loose timber: ${JSON.stringify(afloat?.order)}`);
}

// --- The hammer ----------------------------------------------------------------------
{
  const s = play(ashore(), [key('Digit2')]).state;
  const c = s.me.person;
  const near = play(at(s, c.pos.x - 3, c.pos.y - 3), [click()]);
  const far = play(at(s, c.pos.x - 3, c.pos.y - 12), [click()]);
  const place = sent(near)[0];
  check('a click with the hammer sets out its piece at the cursor', place?.c === 'place' && place.kind === 'chest' && place.x === c.pos.x - 3 && played(near)[0] === 'place' && played(far)[0] === 'error', `in reach: sent ${JSON.stringify(place)}, heard "${played(near)[0]}"; out of reach: heard "${played(far)[0]}"`);

  const open = play(s, [click(2)]);
  const beside = play(open.state, [click()]);
  const list: Button[] = [{ x: 0, y: 0, w: 100, h: 100, press: { do: 'pick-piece', piece: 'storehouse' } }];
  const picked = play(open.state, [{ on: 'mouse', x: 10, y: 10 }, click()], list);
  check('a right click opens the list of pieces; a click on one chooses it, and a click beside it only closes it', open.state.menu && !beside.state.menu && sent(beside).length === 0 && picked.state.piece === 'storehouse' && !picked.state.menu && sent(picked).length === 0, `open: ${open.state.menu}; click beside: open ${beside.state.menu}, ${sent(beside).length} sent; click on Storehouse: building the ${picked.state.piece}`);

  const ghost = placeGhost(s.world, 'chest', c.pos.x - 3, c.pos.y - 3)!;
  const removed = play(at(s, ghost.pos.x, ghost.pos.y), [click(1)]);
  const nothing = play(at(s, c.pos.x + 4, c.pos.y), [click(1)]);
  const weapon = play(at(play(s, [key('Digit1')]).state, ghost.pos.x, ghost.pos.y), [click(1)]);
  check('a middle click with the hammer takes down what is under the cursor', sent(removed)[0]?.c === 'demolish' && (sent(removed)[0] as { id: number }).id === ghost.id && sent(nothing).length === 0 && sent(weapon).length === 0, `on a plan: sent ${JSON.stringify(sent(removed)[0])}; on bare ground: ${sent(nothing).length} sent; without the hammer: ${sent(weapon).length} sent`);
}

// --- Grenades ------------------------------------------------------------------------
{
  const s = play(ashore(), [key('Digit3')]).state;
  const c = s.me.person;
  const thrown = play(at(s, c.pos.x + 5, c.pos.y), [click()]);
  const t = sent(thrown)[0];
  c.thrower.cooldown = 1;
  const tooSoon = play(at(s, c.pos.x + 5, c.pos.y), [click()]);
  check('a click with a grenade in hand throws it to the cursor, and keeps them in hand', t?.c === 'throw' && t.x === c.pos.x + 5 && thrown.state.hand === 'grenade' && sent(tooSoon).length === 0 && played(tooSoon)[0] === 'error', `sent ${JSON.stringify(t)}, still holding the ${thrown.state.hand}; straight after a throw: ${sent(tooSoon).length} sent, heard "${played(tooSoon)[0]}"`);
}

// --- What is in front takes Escape first ------------------------------------------------
{
  const s = ashore();
  const ghost = placeGhost(s.world, 'chest', s.me.person.pos.x - 3, s.me.person.pos.y - 3)!;
  const all: State = frozen({ ...s, container: ghost, selected: { kind: 'building', id: ghost.id }, hand: 'hammer', menu: true });
  const seen: string[] = [];
  let st = all;
  for (let i = 0; i < 4; i++) {
    // Each Escape is a fresh press: the key comes up in between.
    st = play(st, [key('Escape'), { on: 'keyup', code: 'Escape' }]).state;
    seen.push(`${st.container ? 'container ' : ''}${st.selected ? 'details ' : ''}${st.menu ? 'list ' : ''}${st.hand}`);
  }
  check('Escape puts away one thing at a time, the one in front first', seen.join(' | ') === 'details list hammer | list hammer | hammer | weapon', seen.join(' | '));

  const held = play(atHelm(), [key('KeyW'), key('KeyW'), key('KeyW')]);
  check('a key held down counts once', sent(held).length === 1 && sent(held)[0].c === 'sail', `three keydowns of W without a keyup: ${sent(held).length} sent`);
}

// --- The world and the panels ---------------------------------------------------------
{
  const s = ashore();
  const c = s.me.person;
  const swing = play(at(s, c.pos.x + 2, c.pos.y), [click()]);
  const input = readInput(swing.state);
  const let_go = play(swing.state, [{ on: 'release' }]);
  check('a click on bare ground swings toward the cursor until the button comes up', swing.state.attacking && input.attack === true && Math.abs(input.aim ?? 9) < 1e-9 && !let_go.state.attacking && readInput(let_go.state).attack === false, `attacking: ${swing.state.attacking}, aim ${input.aim}; after release: ${let_go.state.attacking}`);

  const ghost = placeGhost(s.world, 'chest', c.pos.x - 3, c.pos.y - 3)!;
  const looked = play(at(s, ghost.pos.x, ghost.pos.y), [click()]);
  check('a click on a building opens its details and does not swing', looked.state.selected?.kind === 'building' && looked.state.selected.id === ghost.id && !looked.state.attacking && played(looked)[0] === 'click', `selected ${JSON.stringify(looked.state.selected)}; attacking: ${looked.state.attacking}`);

  const panel: Button[] = [
    { x: 0, y: 0, w: 300, h: 300, press: { do: 'nothing' } },
    { x: 10, y: 10, w: 50, h: 20, press: { do: 'act', ref: { kind: 'building', id: ghost.id }, id: 'cancel' } },
    { x: 200, y: 10, w: 20, h: 20, press: { do: 'deselect' } },
  ];
  const acted = play(looked.state, [{ on: 'mouse', x: 20, y: 20 }, click()], panel);
  const closed = play(looked.state, [{ on: 'mouse', x: 210, y: 20 }, click()], panel);
  const backing = play(looked.state, [{ on: 'mouse', x: 150, y: 150 }, click()], panel);
  const a = sent(acted)[0];
  check('a click on a panel presses its button, and its backing keeps the click from the world', a?.c === 'act' && a.id === 'cancel' && closed.state.selected === null && backing.state.selected !== null && !backing.state.attacking && sent(backing).length === 0, `button: sent ${JSON.stringify(a)}; close: selected ${closed.state.selected}; backing: still selected, attacking ${backing.state.attacking}`);

  const rows: Button[] = [{ x: 0, y: 0, w: 50, h: 20, press: { do: 'move', building: 7, dir: 'in', item: 'timber', qty: 12 } }];
  const withBox: State = frozen({ ...s, container: ghost });
  const one = sent(play(withBox, [{ on: 'mouse', x: 5, y: 5 }, click()], rows))[0] as { qty: number };
  const stack = sent(play(withBox, [{ on: 'mouse', x: 5, y: 5 }, click(0, true)], rows))[0] as { qty: number };
  check('a row in a container moves one on a click and the whole stack on a shift-click', one.qty === 1 && stack.qty === 12, `click: ${one.qty}; shift-click: ${stack.qty}`);
}

// --- Keys at the helm, and sound --------------------------------------------------------
{
  const s = atHelm();
  const fired = sent(play(s, [{ on: 'mouse', x: 300, y: 200 }, click()]));
  const aimed = pointerWorld({ ...s, mouse: { x: 300, y: 200 } } as State);
  const shot = fired[0] as { c: string; x: number; y: number } | undefined;
  check('at the helm a left click fires at the point under the mouse', fired.length === 1 && shot?.c === 'fire' && Math.abs(shot.x - aimed.x) < 0.01 && Math.abs(shot.y - aimed.y) < 0.01, `sent ${JSON.stringify(shot)}; the mouse is over ${aimed.x.toFixed(1)}, ${aimed.y.toFixed(1)}`);
  const steel = play(client(soloGame(1, SEA, 'destroyer')), [{ on: 'mouse', x: 300, y: 200 }]).state;
  const [follow, under] = [readInput(steel).aimAt, pointerWorld(steel)];
  const unled = readInput(play(s, [{ on: 'mouse', x: 300, y: 200 }]).state).aimAt;
  check('at the helm of a ship with turrets they are sent the point under the mouse to follow, and a ship with none sends no point', follow?.x === under.x && follow.y === under.y && unled === undefined, `a destroyer: ${JSON.stringify(follow)}; a brig: ${JSON.stringify(unled)}`);
  const shifted = sent(play(s, [{ on: 'mouse', x: 300, y: 200 }, click(0, true)]));
  const keys = sent(play(s, [key('KeyQ'), key('KeyE'), key('Space')]));
  check('with Shift the click does not fire, and Q, E and Space no longer do', shifted.every((c) => c.c !== 'fire') && keys.length === 0, `shift-click sent ${JSON.stringify(shifted)}; the keys sent ${keys.length}`);
  const beach = sent(play(ashore(), [{ on: 'mouse', x: 300, y: 200 }, click()]));
  check('ashore a left click does not fire the guns', beach.every((c) => c.c !== 'fire'), `sent ${JSON.stringify(beach)}`);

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
    check('at the helm of a ship with a tube fitted, Space launches torpedoes at the point under the mouse', sent(launched).length === 1 && torpedo?.c === 'fire' && torpedo.type === 'tube' && Math.abs(torpedo.x - over.x) < 0.01 && Math.abs(torpedo.y - over.y) < 0.01 && played(launched).length === 0, `sent ${JSON.stringify(torpedo)}; the mouse is over ${over.x.toFixed(1)}, ${over.y.toFixed(1)}`);
    const gun = sent(play(tubed, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { c: string; type?: string } | undefined;
    check('and a left click still fires her guns, with no sort named', gun?.c === 'fire' && !('type' in gun), `sent ${JSON.stringify(gun)}`);
    const chosen = play(tubed, [key('Digit2')]);
    const fires = (st: State) => (sent(play(st, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { type?: string } | undefined)?.type ?? 'guns';
    const back = play(chosen.state, [key('Digit1')]);
    check('at the helm 2 has a click launch torpedoes and 1 has it fire the guns again, and 2 is refused with no tube', fires(chosen.state) === 'tube' && fires(back.state) === 'guns' && refused.state.firing === 'gun' && played(refused)[0] === 'error', `after 2 a click fires ${fires(chosen.state)}, after 1 ${fires(back.state)}; with no tube, ${refused.state.firing} and "${played(refused)[0]}"`);
    // The tube taken off again: the mount is there and nothing stands on it.
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), [null]);
    const empty = play(client(g), [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
    const lost = closeStale({ ...client(g), firing: 'tube' });
    check('a ship that has lost her tubes goes back to firing her guns', lost.firing === 'gun', `firing ${lost.firing}`);
    check('Space does nothing at all at the helm of a ship with no tube fitted', empty.outputs.length === 0 && none.outputs.length === 0, `with an empty tube mount: ${JSON.stringify(empty.outputs)}; with no tube mount: ${JSON.stringify(none.outputs)}`);
  } finally {
    mounts[0].type = 'gun';
  }

  {
    const paid = atHelm();
    const now = takeWorld(paid, { ...paid.world, players: paid.world.players.map((p) => ({ ...p, gold: p.gold + 50 })) }, paid.me.id);
    const same = takeWorld(now, now.world, now.me.id);
    check('a change in gold is said once, with what there is now', now.toasts.length === 1 && now.toasts[0].text.startsWith('+50 gold') && same.toasts.length === 1, now.toasts.map((t) => t.text).join('; '));
  }

  check('the marks over each ship are off until asked for, and asking changes nothing else', !s.marks && showMarks(s).marks && showMarks(s).hand === s.hand && showMarks(s).selected === s.selected, `off: ${s.marks}; asked for: ${showMarks(s).marks}`);

  const off = play(ashore(), [key('KeyM')]);
  const on = play(off.state, [{ on: 'keyup', code: 'KeyM' }, key('KeyM')]);
  const mute = off.outputs.find((o) => 'mute' in o) as { mute: boolean } | undefined;
  check('M turns sound off and on, and says so', off.state.muted && mute?.mute === true && off.state.toasts.at(-1)?.text === 'Sound off' && !on.state.muted && on.state.toasts.at(-1)?.text === 'Sound on', `first M: muted ${off.state.muted}, "${off.state.toasts.at(-1)?.text}"; second: muted ${on.state.muted}, "${on.state.toasts.at(-1)?.text}"`);
}

// --- A whole frame -------------------------------------------------------------------------
// The 3D view: the same state, looked at from an eye that is somewhere.
{
  const deep = (g: ReturnType<typeof soloGame>): State => frozen(defaults(g, g.local.id, VIEW, 1000, false, true));
  const g = soloGame(1, SEA);
  g.maxEnemies = 0; g.ships = [g.player];
  const s = deep(g);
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
  check('in 3D the screen and the world agree on where things are', worst < 0.01 && Math.hypot(middle.x - s.cam.x, middle.y - s.cam.y) < 1e-6 && Math.abs(north.x - 640) < 1e-6 && north.y < 400 && north.scale < s.cam.zoom && behind.y > VIEW.height, `there and back within ${worst.toFixed(4)} px; a place to the north is higher up and smaller; one behind the camera is off the bottom`);

  // A ship stands up out of the water: pointing at her masts is pointing at her.
  const other = addShip(g, g.local, 'brig');
  other.mooring = undefined;
  other.pos.x = g.player.pos.x + 10; other.pos.y = g.player.pos.y - 90;
  const t = deep(g);
  const masts = toScreen(t.cam, VIEW, other.pos.x, other.pos.y, 10);
  const at = pointerWorld({ ...t, mouse: masts } as State);
  const beyond = toWorld(t.cam, VIEW, masts.x, masts.y);
  const own = toScreen(t.cam, VIEW, g.player.pos.x, g.player.pos.y, 6);
  const past = pointerWorld({ ...t, mouse: own } as State);
  check('in 3D pointing at a ship\'s masts is pointing at her, and the ship you are aboard is looked past', Math.hypot(at.x - other.pos.x, at.y - other.pos.y) < 14 && Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y) > 14 && Math.hypot(past.x - g.player.pos.x, past.y - g.player.pos.y) > 5, `${Math.hypot(at.x - other.pos.x, at.y - other.pos.y).toFixed(0)} m from her middle, where the sea under the mouse is ${Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y).toFixed(0)} m past it`);

  // The ground has a height, the same for whoever asks, and pointing at a hill is pointing at the place on it.
  let hill = { x: 0, y: 0, high: 0 };
  for (let x = -500; x <= 500; x += 20) for (let y = -500; y <= 500; y += 20) {
    const [hx, hy] = [HOME.middle.x + x, HOME.middle.y + y];
    if (groundHeight(hx, hy) > hill.high) hill = { x: hx, y: hy, high: groundHeight(hx, hy) };
  }
  const h = deep(soloGame());
  const over = { ...h.cam, x: hill.x, y: hill.y, z: hill.high };
  const top = pointerWorld({ ...h, cam: over, mouse: toScreen(over, VIEW, hill.x, hill.y, hill.high) } as State);
  const { pier } = HOME;
  const planks = standHeight(h.world, (pier.x0 + pier.x1) / 2, (pier.y0 + pier.y1) / 2);
  check('land is above the sea and the sea bed below it, a pier is walked on over the water, and in 3D a hill is pointed at where it stands', hill.high > 4 && groundHeight(SEA.x, SEA.y) < 0 && planks === PIER_HEIGHT && Math.hypot(top.x - hill.x, top.y - hill.y) < 1.5, `the highest hill is ${hill.high.toFixed(1)} m; pointing at it misses by ${Math.hypot(top.x - hill.x, top.y - hill.y).toFixed(2)} m`);

  // Dragging turns the camera, and W then walks the way it looks. The flat view does neither.
  const drag: Press = { on: 'turn', dx: 100, dy: -1000 };
  const turned = play(s, [drag]).state;
  const flat = play(atHelm(), [drag]).state;
  const walker = play({ ...deep(soloGame()), cam: { ...s.cam, turn: 0 } } as State, [key('KeyW')]).state;
  const walk = readInput(walker);
  const walkFlat = readInput(play(ashore(), [key('KeyW')]).state);
  check('in 3D a drag turns and tilts the camera, never under the sea, and W walks the way it looks', turned.cam.turn !== s.cam.turn && turned.cam.tilt! > 0 && flat.cam.turn === s.cam.turn && flat.cam.tilt === null && Math.abs(walk.moveX! - 1) < 1e-9 && Math.abs(walk.moveY!) < 1e-9 && walkFlat.moveX === 0 && walkFlat.moveY === -1, `turned ${(turned.cam.turn - s.cam.turn).toFixed(2)}, tilt ${turned.cam.tilt}; looking east, W walks (${walk.moveX!.toFixed(1)}, ${walk.moveY!.toFixed(1)})`);
}

{
  // F aboard: a tap is the usual action, a hold is the other one, and never both.
  const s = atHelm();
  const down = frame(s, 1016, [key('KeyF')]);
  const tap = frame(down.state, 1116, [{ on: 'keyup', code: 'KeyF' }]);
  const hold = frame(down.state, 1516);
  const after = frame(hold.state, 1600, [{ on: 'keyup', code: 'KeyF' }]);
  check('aboard, a tap of F and a hold of F are different commands', sent(down).length === 0 && sent(tap).map((c) => c.c).join() === 'interact' && sent(hold).map((c) => c.c).join() === 'hold' && sent(after).length === 0, `down: ${sent(down).length} sent; up after 100 ms: ${sent(tap).map((c) => c.c)}; still down after 500 ms: ${sent(hold).map((c) => c.c)}; then up: ${sent(after).length} sent`);

  const slow = frame(ashore(), 6000);
  check('a long gap between frames counts as a tenth of a second', slow.state.dt === 0.1 && slow.state.now === 6000, `5 s gap: dt ${slow.state.dt}`);

  const pickup: GameEvent = { type: 'pickup', item: 'timber', qty: 3, into: 'pack' };
  const got = frame(ashore(), 1016, [], [pickup]);
  const more = frame(got.state, 1500, [], [pickup]);
  const later = frame(more.state, 1500 + TOAST_MS + 100);
  check('what happens in the world goes up as a message, adds up, and comes down in time', got.state.toasts.length === 1 && got.state.toasts[0].text.startsWith('+3 Timber') && more.state.toasts.length === 1 && more.state.toasts[0].text.startsWith('+6 Timber') && later.state.toasts.length === 0, `"${got.state.toasts[0]?.text}", then "${more.state.toasts[0]?.text}", then ${later.state.toasts.length} left`);

  const mid = frame(ashore(), 1016, [{ on: 'mouse', x: 640, y: 400 }]).state;
  const p = pointerWorld(mid);
  const corner = pointerWorld(frame(mid, 1032, [{ on: 'mouse', x: 0, y: 0 }]).state);
  check('the mouse points at the world through the camera', Math.abs(p.x - mid.cam.x) < 1e-9 && Math.abs(p.y - mid.cam.y) < 1e-9 && corner.x < p.x - 40 && corner.y < p.y - 25, `middle of the view: ${(p.x - mid.cam.x).toFixed(2)}, ${(p.y - mid.cam.y).toFixed(2)} from the camera; corner: ${(corner.x - p.x).toFixed(0)}, ${(corner.y - p.y).toFixed(0)} m`);

  const zoomed = frame(ashore(), 1016, [{ on: 'wheel', deltaY: -200 }]).state;
  const lost = frame(ashore(), 1016, [key('KeyD'), { on: 'blur' }]).state;
  check('the wheel zooms for what you are doing, and losing the window lets every key go', zoomed.zoom.foot > 14 && zoomed.zoom.ship === 2.6 && lost.keys.size === 0, `foot zoom ${zoomed.zoom.foot.toFixed(1)}, ship zoom ${zoomed.zoom.ship}; keys down after blur: ${lost.keys.size}`);
}

// --- Turning a wall ------------------------------------------------------------------------
{
  const hammer = play(ashore(), [key('Digit2')]).state;
  const wall = frozen({ ...hammer, piece: 'wall' as const });
  const c = wall.me.person;
  const there = { x: c.pos.x - 2.4, y: c.pos.y - 3.7 };
  const straight = sent(play(at(wall, there.x, there.y), [click()]))[0] as Extract<Command, { c: 'place' }> | undefined;
  const twice = play(wall, [key('KeyR'), { on: 'keyup', code: 'KeyR' }, key('KeyR')]).state;
  const turned = sent(play(at(twice, there.x, there.y), [click()]))[0] as Extract<Command, { c: 'place' }> | undefined;
  const round = play(wall, Array.from({ length: 12 }, () => [key('KeyR'), { on: 'keyup' as const, code: 'KeyR' }]).flat()).state;
  const unarmed = play(ashore(), [key('KeyR')]).state;
  check('R turns the piece in the hammer a step at a time, and a click sets it out facing that way', straight?.kind === 'wall' && straight.rot === 0 && straight.x === there.x && Math.abs((turned?.rot ?? 0) - Math.PI / 6) < 1e-9 && Math.abs(round.pieceRot) < 1e-9 && unarmed.pieceRot === 0, `unturned: rot ${straight?.rot}; after two presses: ${((turned?.rot ?? 0) * 180 / Math.PI).toFixed(0)} degrees; after twelve: ${(round.pieceRot * 180 / Math.PI).toFixed(0)}; without the hammer R does nothing: ${unarmed.pieceRot === 0}`);
}

// --- The refit screen ----------------------------------------------------------------------
{
  const cutter = (): State => client(soloGame(1, SEA, 'cutter'));
  const s = cutter();
  const up: Press = { on: 'keyup', code: 'KeyR' };
  const opened = play(s, [key('KeyR')]);
  const again = play(opened.state, [up, key('KeyR')]);
  const escaped = play(opened.state, [key('Escape')]);
  const beach = play(ashore(), [key('KeyR')]);
  check('R at the helm opens the refit screen on her first mount, R or Escape shuts it, and R does nothing ashore', opened.state.refit?.mount === 0 && played(opened)[0] === 'open' && again.state.refit === null && escaped.state.refit === null && beach.state.refit === null && beach.outputs.length === 0, `R: ${JSON.stringify(opened.state.refit)}; R again: ${JSON.stringify(again.state.refit)}; Escape: ${JSON.stringify(escaped.state.refit)}; R ashore: ${JSON.stringify(beach.state.refit)}, ${beach.outputs.length} outputs`);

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

  // A click beside the panel, on the ship herself, which would fire her guns or, with Shift, select her.
  const beside = at(opened.state, ship.pos.x, ship.pos.y);
  const stray = play(beside, [{ on: 'mouse', x: 900, y: 600 }, click(), click(0, true)], screen);
  const bare = play(beside, [{ on: 'mouse', x: 900, y: 600 }, click(), click(0, true)]);
  const clear = (st: Step): boolean => sent(st).length === 0 && st.state.selected === null && !st.state.attacking && st.state.refit !== null;
  const sailed = play(opened.state, [key('KeyW')]);
  check('with the screen open a click elsewhere neither fires nor selects, and she can still be sailed', clear(stray) && clear(bare) && sent(sailed)[0]?.c === 'sail' && sailed.state.refit !== null, `click and shift-click beside the panel: ${sent(stray).length} sent, selected ${JSON.stringify(stray.state.selected)}; with no buttons drawn: ${sent(bare).length} sent, selected ${JSON.stringify(bare.state.selected)}; W: sent ${sent(sailed)[0]?.c}`);

  const both = play(frozen({ ...opened.state, selected: { kind: 'ship', id: ship.id } }), [key('Escape')]);
  const left = closeStale(frozen({ ...ashore(), refit: { mount: 0 } }));
  const sinking = cutter();
  const open = play(sinking, [key('KeyR')]).state;
  sinking.me.ship.hull.sinking = 1;
  const refused = play(sinking, [key('KeyR')]);
  check('Escape shuts the refit screen before the detail view, and it shuts itself off the helm or on a sinking ship', both.state.refit === null && both.state.selected !== null && left.refit === null && closeStale(s).refit === null && closeStale(opened.state).refit?.mount === 0 && closeStale(open).refit === null && refused.state.refit === null && played(refused)[0] === 'error', `Escape with both open: refit ${JSON.stringify(both.state.refit)}, details ${both.state.selected ? 'open' : 'shut'}; off the helm: ${JSON.stringify(left.refit)}; at the helm: ${JSON.stringify(closeStale(opened.state).refit)}; sinking: ${JSON.stringify(closeStale(open).refit)}, R heard "${played(refused)[0]}"`);
}

// --- An admin puts themselves somewhere ---------------------------------------------------
{
  const g = soloGame();
  const plain = client(g);
  const there = { x: plain.me.person.pos.x + 40, y: plain.me.person.pos.y - 60 };
  const refused = sent(play(at(plain, there.x, there.y), [key('KeyT'), click()]));
  g.local.admin = true;
  const admin = client(g);
  const went = sent(play(at(admin, there.x, there.y), [key('KeyT'), click()]))[0] as Extract<Command, { c: 'teleport' }> | undefined;
  const without = sent(play(at(admin, there.x, there.y), [click()]));
  const letGo = sent(play(at(admin, there.x, there.y), [key('KeyT'), { on: 'keyup', code: 'KeyT' }, click()]));
  check('an admin holding T and clicking asks to be put at the cursor, and nobody else does', !refused.some((c) => c.c === 'teleport') && went?.c === 'teleport' && went.x === there.x && went.y === there.y && !without.some((c) => c.c === 'teleport') && !letGo.some((c) => c.c === 'teleport'), `not an admin: sent ${JSON.stringify(refused)}; an admin: sent ${JSON.stringify(went)}; without T: ${JSON.stringify(without)}`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall input checks passed');
process.exit(failures ? 1 : 0);
