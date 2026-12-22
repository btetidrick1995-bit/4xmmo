import { Sound } from './audio/sound.ts';
import type { Button } from './buttons.ts';
import { debugJoin, debugStart } from './debug.ts';
import { listen } from './events.ts';
import type { Press } from './events.ts';
import type { Output } from './outputs.ts';
import { fitCanvas } from './render/frame.ts';
import { drawHud } from './render/hud.ts';
import { drawScene } from './render/scene.ts';
import { createScenery, updateScenery } from './render/scenery.ts';
import type { World3D } from './render3d/world.ts';
import { showStrip } from './render/strip.ts';
import { drawWaiting } from './render/waiting.ts';
import { connect } from './session.ts';
import type { GameEvent, Player } from './sim/game.ts';
import { defaults } from './state.ts';
import type { State } from './state.ts';
import { update } from './update.ts';
import type { FrameInput } from './update.ts';
import { readInput } from './view.ts';
import { isAboard } from './sim/components/place.ts';

// The client's shell: the only code that reads the clock, the server and the page, and the only
// code that sends, plays or draws. Each frame it gathers what came in, has update.ts work out
// the next state, and carries out what that asked for.
//

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const strip = document.getElementById('strip')!;
const connection = connect(params);
const sound = new Sound();
const scenery = createScenery();
/** What the player has done since the last frame. */
const queue: Press[] = [];
debugStart(params);
/** With ?3d the world is drawn in 3D, and the canvas holds only the HUD and the marks over it. &hour=19 sets the time of day. */
const is3D = params.has('3d');
/** The 3D view, once its code has been fetched. The flat game never fetches it. */
let deep: World3D | null = null;
if (is3D) void import('./render3d/world.ts').then((m) => { deep = new m.World3D(canvas, Number(params.get('hour') ?? 10)); });
listen(canvas, queue, sound, is3D);

/** The client's state. There is none until the server sends its first picture of the world. */
let state: State | null = null;
/** Where the HUD drew its buttons last frame. */
let buttons: Button[] = [];

/** Carry out one output. */
function run(output: Output): void {
  if ('send' in output) connection.command(output.send);
  else if ('play' in output) sound.play(output.play);
  else if (sound.muted !== output.mute) sound.toggleMute();
}

/** Play what has just happened in the world, and the sea. You hear from your ship while aboard her, and from yourself otherwise. */
function playSounds(me: Player, events: GameEvent[]): void {
  const ears = isAboard(me.person) ? me.ship.pos : me.person.pos;
  for (const e of events) sound.event(e, ears);
  sound.ambient(me);
}

function frame(now: number): void {
  requestAnimationFrame(frame);

  // In: everything from outside, read once. Until the server has sent a picture of the world, or once it has gone, wait.
  const viewport = fitCanvas(canvas);
  const world = connection.status === 'playing' && (deep || !is3D) ? connection.view(now) : null;
  if (!world) {
    queue.length = 0;
    return drawWaiting(ctx, viewport.width, viewport.height, viewport.dpr, connection.status === 'closed' ? connection.reason : null);
  }
  const input: FrameInput = { now, world, you: connection.you, events: connection.events.splice(0), keyPresses: queue.splice(0), viewport, buttons };

  // Pure: the next state, and what should be done about it.
  state ??= debugJoin(defaults(world, connection.you, viewport, now, sound.muted, is3D), params);
  const { state: next, outputs } = update(state, input);
  state = next;

  // Out: the only place anything is sent, played or drawn.
  for (const output of outputs) run(output);
  connection.input(readInput(state), now);
  playSounds(state.me, input.events);
  if (deep) deep.draw(ctx, state, input.events);
  else {
    updateScenery(scenery, world, input.events, state.dt);
    drawScene(ctx, state, scenery);
  }
  buttons = drawHud(ctx, state);
  showStrip(strip, state);
}
requestAnimationFrame(frame);
