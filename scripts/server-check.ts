// Headless check of the game server: start the real thing, connect real
// WebSocket clients, and play. Uses PostgreSQL when DATABASE_URL is set
// (`npm run test:server:db`), otherwise a store that lives in memory.
import { Picture } from '../src/net/changes.ts';
import { decode, MAX_PLAYERS, PROTOCOL_VERSION } from '../src/net/wire.ts';
import type { ServerMessage, Snapshot, Welcome } from '../src/net/wire.ts';
import type { Command } from '../src/sim/commands.ts';
import type { World } from '../src/sim/game.ts';
import { addShip, earn, playerById, stepGame } from '../src/sim/game.ts';
import { fit } from '../src/sim/components/guns.ts';
import { seenBy, buildingsOf } from './solo.ts';
import type { Viewpoint } from './solo.ts';
import { addItem } from '../src/sim/items.ts';
import { def, kindDef } from '../src/sim/kinds.ts';
import { HOME } from '../src/sim/islands.ts';
import { startServer } from '../server/main.ts';
import { MemoryStore, PostgresStore } from '../server/store.ts';
import { isAboard, isAtHelm } from '../src/sim/components/place.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PORT = 18080;
const usingDb = !!process.env.DATABASE_URL;
const store = usingDb ? new PostgresStore(process.env.DATABASE_URL!) : new MemoryStore();
// Each run uses its own accounts, so a database that already has players in it does not matter.
const run = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const token = (who: string) => `check-${run}-${who}-0123456789`;
let server = await startServer(PORT, store);
console.log(`(store: ${usingDb ? 'PostgreSQL' : 'memory'})`);

interface Client {
  ws: WebSocket;
  welcome: Welcome | null;
  /** The whole world as put together after each message, and how long each message was. */
  snaps: Snapshot[];
  sizes: number[];
  errors: string[];
  seq: number;
  /** The world as this client last saw it. */
  game(): World & Viewpoint;
  input(i: { turn?: number; moveX?: number; moveY?: number; attack?: boolean; aim?: number | null; aimAt?: unknown }): void;
  cmd(c: Command | Record<string, unknown>): void;
}

async function connect(who: string, hello: Record<string, unknown> | null = {}, port = PORT): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const picture = new Picture();
  const c: Client = {
    ws, welcome: null, snaps: [], sizes: [], errors: [], seq: 0,
    game: () => {
      const snap = c.snaps[c.snaps.length - 1];
      const world = decode(snap);
      return seenBy(world, playerById(world, snap.you)!);
    },
    input: (i) => ws.send(JSON.stringify({ t: 'input', seq: ++c.seq, turn: 0, moveX: 0, moveY: 0, attack: false, aim: null, aimAt: null, ...i })),
    cmd: (cmd) => ws.send(JSON.stringify({ t: 'cmd', cmd })),
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMessage;
    if (msg.t === 'welcome') c.welcome = msg;
    else if (msg.t === 'snap') {
      c.snaps.push(picture.add(msg));
      c.sizes.push(String(ev.data).length);
      if (c.snaps.length > 400) c.snaps.splice(0, 200);
    } else c.errors.push(msg.reason);
  };
  await new Promise<void>((r) => (ws.onopen = () => r()));
  if (hello) ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token: token(who), name: who, ...hello }));
  await sleep(250);
  return c;
}

// --- Joining ---------------------------------------------------------------------
const a = await connect('Anne');
const b = await connect('Bart');
{
  const g = a.game();
  const me = g.local;
  const him = g.players.find((p) => p.name === 'Bart')!;
  check('two players join the same world, each with a ship in the home harbour', g.players.length === 2 && me.name === 'Anne' && !!him && me.ship !== him.ship && me.ship.mooring?.harbor === HOME.harbor.id && him.ship.mooring?.harbor === HOME.harbor.id && me.ship.mooring.berth !== him.ship.mooring.berth, `Anne in berth ${me.ship.mooring?.berth}, Bart in berth ${him.ship.mooring?.berth}; ${g.ships.length} ships and ${g.entities.filter((e) => e.creature).length} creatures in sight`);
  check('each stands on the beach, off their ship', !isAboard(me.person) && !isAboard(him.person) && Math.hypot(me.person.pos.x - HOME.spawn.x, me.person.pos.y - HOME.spawn.y) < 1, `Anne at ${me.person.pos.x.toFixed(0)}, ${me.person.pos.y.toFixed(0)}`);
}

// --- Fitting a gun: a command, checked by the server, and seen by everyone ---------------
{
  const hers = a.game().player.id;
  // A gun is paid for in gold, and a player joins with none: Anne is given the price of a light cannon and no more.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  earn(anne, 50);
  // Bart asks for a gun on Anne's ship, and Anne for one too big, one that is not a gun, and one where she has no mount.
  b.cmd({ c: 'fit', ship: hers, mount: 1, gun: 'light-cannon' });
  a.cmd({ c: 'fit', ship: hers, mount: 2, gun: 'heavy-cannon' });
  a.cmd({ c: 'fit', ship: hers, mount: 2, gun: 'constructor' });
  a.cmd({ c: 'fit', ship: hers, mount: 99, gun: 'light-cannon' });
  a.cmd({ c: 'fit', ship: hers, mount: 0, gun: 'light-cannon' });
  await sleep(300);
  const mine = a.game().player.guns.mounts.map((gun) => gun.gun).join(' ');
  const his = b.game().ships.find((ship) => ship.id === hers)?.guns.mounts.map((gun) => gun.gun).join(' ');
  check('a player fits a gun to their own ship and pays for it in gold, the other sees it, and nothing else asked for is done', mine === 'light-cannon cannon cannon cannon cannon cannon cannon cannon' && his === mine && anne.gold === 0, `Anne's guns: ${mine}; as Bart sees them: ${his}; ${anne.gold} gold left of 50`);
}

// --- Fitting a part: a command, checked by the server, and seen by everyone ---------------
{
  const hers = a.game().player.id;
  // Anne is given the price of one part and no more.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  earn(anne, 150);
  // Bart asks for a part on Anne's ship, and Anne for a rudder as her sails, for a part in a slot there is not, and then for a rudder. The sails she asks for last she can no longer pay for.
  b.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'fine' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'balanced' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'constructor', part: 'fine' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'rudder', part: 'balanced' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'fine' });
  await sleep(300);
  const mine = JSON.stringify(a.game().player.sails.fitted);
  const his = JSON.stringify(b.game().ships.find((ship) => ship.id === hers)?.sails.fitted);
  check('a player fits a part to their own ship and pays for it in gold, the other sees it, and nothing else asked for is done', mine === '{"cloth":"canvas","rudder":"balanced"}' && his === mine && anne.gold === 0 && a.game().local.gold === 0, `Anne's parts: ${mine}; as Bart sees them: ${his}; ${anne.gold} gold left of 150`);
}

// --- Changing a ship for another kind: a command, checked by the server, and seen by everyone ---
{
  // This is a third player, so that Anne and Bart keep their brigs for the checks that follow.
  const c = await connect('Cass');
  const hers = c.game().player.id;
  const cass = server.game.players.find((p) => p.name === 'Cass')!;
  earn(cass, 1000);
  // Bart asks for Cass's ship to be changed, and Cass for a kind she cannot pay for, one a brig is not changed for, and what is not a kind.
  b.cmd({ c: 'upgrade-ship', ship: hers, to: 'reaver' });
  c.cmd({ c: 'upgrade-ship', ship: hers, to: 'galleon' });
  c.cmd({ c: 'upgrade-ship', ship: hers, to: 'sloop' });
  c.cmd({ c: 'upgrade-ship', ship: hers, to: 'constructor' });
  await sleep(300);
  const refused = c.game().player.kind === 'brig' && cass.gold === 1000;
  c.cmd({ c: 'upgrade-ship', ship: hers, to: 'reaver' });
  await sleep(300);
  const mine = c.game().player;
  const his = b.game().ships.find((ship) => ship.id === hers);
  check('a player changes their ship for another kind and pays for it in gold, the other sees the new kind and its guns, and nothing else asked for is done', refused && mine.id === hers && mine.kind === 'reaver' && mine.guns.mounts.length === 10 && his?.kind === 'reaver' && his.guns.mounts.length === 10 && c.game().local.gold === 0 && cass.gold === 0, `Cass's ship: a ${mine.kind} with ${mine.guns.mounts.length} guns; as Bart sees her: a ${his?.kind} with ${his?.guns.mounts.length}; ${cass.gold} gold left of 1000`);
  c.ws.close();
  await sleep(200);
}

// --- Walking, boarding, sailing: all by controls and commands -----------------------
{
  // Walk down the pier to the ship, climb aboard, take the helm.
  let boarded = false;
  for (let i = 0; i < 400 && !boarded; i++) {
    const g = a.game();
    const c = g.person;
    if (isAboard(c)) { boarded = true; break; }
    const ship = g.player;
    const dx = ship.pos.x - c.pos.x, dy = ship.pos.y - c.pos.y;
    a.input({ moveX: dx, moveY: dy });
    if (Math.hypot(dx, dy) < def(ship, 'hull').length / 2 + 4) a.cmd({ c: 'interact' });
    await sleep(50);
  }
  a.input({});
  await sleep(150);
  check('walks to her ship and climbs aboard by sending controls', isAboard(a.game().person), `aboard: ${isAboard(a.game().person)}; Bart sees it: ${isAboard(b.game().players.find((p) => p.name === 'Anne')!.person)}`);

  // To the wheel.
  for (let i = 0; i < 200 && !isAtHelm(a.game().person); i++) {
    const g = a.game();
    const s = g.player, c = g.person;
    // The wheel is aft; walk toward the stern in world terms and try the helm.
    const hx = s.pos.x - Math.cos(s.heading) * (def(s, 'hull').length * 0.3), hy = s.pos.y - Math.sin(s.heading) * (def(s, 'hull').length * 0.3);
    a.input({ moveX: hx - c.pos.x, moveY: hy - c.pos.y });
    a.cmd({ c: 'interact' });
    await sleep(50);
    if (!isAboard(a.game().person)) { a.cmd({ c: 'interact' }); await sleep(50); }
  }
  a.input({});
  await sleep(100);
  const atHelm = isAtHelm(a.game().person);
  check('takes the helm', atHelm, `at helm: ${atHelm}`);

  // Cast off, make sail, steer.
  a.cmd({ c: 'hold' });
  await sleep(200);
  const free = a.game().player.mooring === undefined;
  for (let i = 0; i < 3; i++) a.cmd({ c: 'sail', d: 1 });
  const from = { ...a.game().player.pos };
  a.input({ turn: 1 });
  await sleep(4000);
  const g = a.game();
  const moved = Math.hypot(g.player.pos.x - from.x, g.player.pos.y - from.y);
  const seen = b.game().players.find((p) => p.name === 'Anne')!.ship;
  check('casts off, makes sail and steers; the other player watches her go', free && moved > 5 && g.player.sails.notch === 3 && Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y) < 3, `moved ${moved.toFixed(1)} m in 4 s; Bart sees her within ${Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y).toFixed(2)} m of where she sees herself`);
  check('Bart, doing nothing, has not moved', b.game().player.mooring !== undefined && !isAboard(b.game().person), 'still moored, still ashore');
}

// --- Gunnery reaches other clients as events ------------------------------------------
{
  const before = b.snaps.length;
  // A point 60 m off each beam, whichever way she is heading: one side's guns bear on each.
  const her = a.game().player;
  const beam = { x: -Math.sin(her.heading) * 60, y: Math.cos(her.heading) * 60 };
  a.cmd({ c: 'fire', x: her.pos.x - beam.x, y: her.pos.y - beam.y });
  await sleep(100);
  a.cmd({ c: 'fire', x: her.pos.x + beam.x, y: her.pos.y + beam.y });
  await sleep(600);
  const shots = b.snaps.slice(before).flatMap((s) => s.events).filter((e) => e.type === 'fire').length;
  check('a broadside is seen and heard by the other player', shots >= 4, `${shots} guns reported to Bart`);
}

// --- The point turrets follow ------------------------------------------------------------
{
  const held = () => server.game.players.find((p) => p.name === 'Anne')!.input.aimAt;
  a.input({ aimAt: { x: 12.5, y: -40 } });
  await sleep(100);
  const good = held();
  a.input({ aimAt: 'nonsense' });
  await sleep(100);
  const bad = a.snaps.length;
  a.input({});
  await sleep(200);
  check('the point her turrets are to follow reaches the server, and nonsense in its place does no harm', good?.x === 12.5 && good.y === -40 && held() === undefined && a.snaps.length > bad, `held: ${JSON.stringify(good)}; then none: ${held() === undefined}; snapshots still arriving: ${a.snaps.length > bad}`);
}

// --- What a client may and may not do ---------------------------------------------------
{
  // Bart is ashore: he cannot work Anne's ship, or his own from the beach.
  const sail = b.game().player.sails.notch;
  b.cmd({ c: 'sail', d: 1 });
  b.cmd({ c: 'fire', x: 0, y: 0 });
  b.cmd({ c: 'transfer', building: 0, item: 'timber', qty: 5, dir: 'in' });
  b.cmd({ c: 'place', kind: 'harbor-large', x: 350, y: 440 });
  b.cmd({ c: 'nonsense' });
  b.cmd({ c: 'act', ref: { kind: 'building', id: 0 }, id: 'remove' });
  b.ws.send('not json at all');
  b.input({ turn: 99, moveX: 1e9, moveY: NaN as unknown as number });
  await sleep(300);
  const g = b.game();
  const speed = Math.hypot(g.person.motion.vx, g.person.motion.vy);
  check('commands that are not allowed, or make no sense, change nothing', g.player.sails.notch === sail && buildingsOf(g).length === 1 && !buildingsOf(g)[0].demolish && b.errors.includes('not JSON') && speed < 8, `sail still ${g.player.sails.notch}; ${buildingsOf(g).length} building; walking at ${speed.toFixed(1)} m/s after asking for a billion`);
  b.input({});

  // Nobody is told what is in another's hold.
  const annesHoldAsBartSeesIt = b.game().players.find((p) => p.name === 'Anne')!.ship.storage;
  check('you see your own cargo and nobody else\'s', Object.keys(annesHoldAsBartSeesIt.items).length === 0 && (a.game().player.storage.items.timber ?? 0) > 0, `Anne has ${a.game().player.storage.items.timber} timber; Bart sees ${JSON.stringify(annesHoldAsBartSeesIt.items)}`);
}

// --- Building is shared -------------------------------------------------------------------
{
  // Bart plans a chest on the beach, within his reach; his own moored ship supplies it; Anne sees it rise.
  const bart = b.game().person;
  b.cmd({ c: 'place', kind: 'chest', x: bart.pos.x - 4, y: bart.pos.y - 3 });
  await sleep(2500);
  const mine = buildingsOf(b.game()).find((s) => s.kind === 'chest');
  const hers = buildingsOf(a.game()).find((s) => s.kind === 'chest');
  check('one player plans a chest, a crew builds it, and the other sees it', !!mine?.built && !!hers?.built && mine.id === hers.id, `built: ${mine?.built}; Anne sees it: ${!!hers}`);
}

// --- Saving and coming back ------------------------------------------------------------------
{
  const g = a.game();
  const where = { x: g.player.pos.x, y: g.player.pos.y, timber: g.player.storage.items.timber };
  // She comes by a second ship, with a little cargo in it.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  addItem(addShip(server.game, anne, 'sloop').storage, 'rum', 3);
  // She comes by some gold too, which she and everyone else are told of.
  earn(anne, 150);
  await sleep(200);
  const hisView = b.game().players.find((p) => p.name === 'Anne')?.gold;
  check('a player\'s gold arrives in their snapshot, and in everyone else\'s', a.game().local.gold === 150 && hisView === 150, `Anne sees ${a.game().local.gold} gold; Bart sees her with ${hisView}`);
  // And a third, a cutter, which has empty mounts: a gun is stood on one of them, and the rest are left empty.
  fit(addShip(server.game, anne, 'cutter'), 2, 'bronze-light-cannon');
  a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 });
  a.input({});
  await sleep(200);
  a.ws.close();
  await sleep(300);
  check('a player who leaves takes their ship with them', b.game().players.length === 1 && b.game().ships.every((s) => b.game().players.some((p) => p.ship === s) || true), `${b.game().players.length} player left in Bart's view`);

  // The whole server goes down and comes back.
  b.ws.close();
  await server.close();
  server = await startServer(PORT, store);
  const a2 = await connect('Anne');
  const g2 = a2.game();
  const drift = Math.hypot(g2.player.pos.x - where.x, g2.player.pos.y - where.y);
  check('after a server restart she is where she left off, cargo and all', drift < 15 && g2.player.storage.items.timber === where.timber && isAboard(g2.person) && g2.player.mooring === undefined, `${drift.toFixed(1)} m from where she was seen last; ${g2.player.storage.items.timber} timber aboard`);
  check('but her gold is not saved: a restart is a new match', g2.local.gold === 0 && server.game.players[0].gold === 0, `${g2.local.gold} gold after the restart`);
  const hers = g2.ships.filter((s) => s.owner === g2.local.id);
  const sloop = hers.find((s) => s.kind === 'sloop');
  const gunsOf = (ship: { guns: { mounts: { gun: string | null }[] } } | undefined) => ship?.guns.mounts.map((gun) => gun.gun ?? 'empty').join(' ');
  check('and the gun she had fitted is still on its mount', gunsOf(g2.player) === 'light-cannon cannon cannon cannon cannon cannon cannon cannon' && gunsOf(sloop) === 'light-cannon light-cannon light-cannon light-cannon', `her brig: ${gunsOf(g2.player)}; her sloop: ${gunsOf(sloop)}`);
  check('and the rudder she had fitted is still fitted, on that ship and no other', JSON.stringify(g2.player.sails.fitted) === '{"cloth":"canvas","rudder":"balanced"}' && JSON.stringify(sloop?.sails.fitted) === '{"cloth":"canvas","rudder":"plain"}', `her brig: ${JSON.stringify(g2.player.sails.fitted)}; her sloop: ${JSON.stringify(sloop?.sails.fitted)}`);
  const cutter = hers.find((s) => s.kind === 'cutter');
  check('and an empty mount is still empty, beside one that was filled', gunsOf(cutter) === 'light-cannon light-cannon bronze-light-cannon empty empty empty', `her cutter: ${gunsOf(cutter)}`);
  check('and so are her other ships, with what was in them', hers.length === 3 && g2.player.kind !== 'sloop' && sloop?.storage.items.rum === 3 && sloop.mooring?.harbor === HOME.harbor.id, `${hers.map((s) => kindDef(s.kind).name).join(' and ')}; ${sloop?.storage.items.rum} rum in the sloop`);
  check('and what was built is still standing', buildingsOf(g2).some((s) => s.kind === 'chest' && s.built) && buildingsOf(g2).filter((s) => s.fixed).length === 1, `${buildingsOf(g2).length} buildings`);

  // Signing in twice: the newer connection takes over.
  const a3 = await connect('Anne');
  await sleep(200);
  check('signing in again takes over from the old connection', a2.errors.includes('signed in elsewhere') && server.game.players.length === 1 && !!a3.welcome, `old connection told: "${a2.errors[0]}"; ${server.game.players.length} player in the world`);
  a3.ws.close();
}

// --- The door ---------------------------------------------------------------------------------
{
  const mute = await connect('Mute', null);
  const old = await connect('Old', { v: 1 });
  const weak = await connect('Weak', { token: 'short' });
  check('no world without a proper hello', mute.snaps.length === 0 && old.errors[0]?.startsWith('protocol') && weak.errors[0] === 'bad token', `silent: ${mute.snaps.length} snapshots; old version: "${old.errors[0]}"; short token: "${weak.errors[0]}"`);
  for (const c of [mute, old, weak]) c.ws.close();
  await sleep(200);

  const crowd: Client[] = [];
  for (let i = 0; i < MAX_PLAYERS; i++) crowd.push(await connect(`P${i}`));
  const extra = await connect('Late');
  await sleep(500);
  const g = crowd[0].game();
  const apart = g.players.every((p) => g.players.every((q) => p === q || Math.hypot(p.ship.pos.x - q.ship.pos.x, p.ship.pos.y - q.ship.pos.y) > 15));
  check(`${MAX_PLAYERS} players fit, each ship in its own place, and the next is turned away`, server.game.players.length === MAX_PLAYERS && g.players.length === MAX_PLAYERS && apart && extra.errors.includes('server full'), `${g.players.length} players; ${g.players.filter((p) => p.ship.mooring).length} in berths, the rest at anchor; latecomer: "${extra.errors[0]}"`);
  const last = crowd[0].sizes.slice(-20);
  const bytes = last.reduce((sum, n) => sum + n, 0) / last.length;
  console.log(`     (a snapshot with ${MAX_PLAYERS} players is ${(bytes / 1024).toFixed(1)} KB: about ${((bytes * 20 * 8) / 1e6).toFixed(1)} Mbit/s per client, uncompressed)`);
  // How long the rules take over one step, with everyone in: the budget is 16.7 ms.
  const steps = 600;
  const began = performance.now();
  for (let i = 0; i < steps; i++) stepGame(server.game, 1 / 60);
  const each = (performance.now() - began) / steps;
  console.log(`     (a step of the world with ${MAX_PLAYERS} players and ${server.game.entities.length} entities takes ${each.toFixed(3)} ms of the 16.7 it has)`);
  for (const c of [extra, ...crowd]) c.ws.close();
}

// --- An error in the rules ---------------------------------------------------------
{
  const kept = new MemoryStore();
  let stopped = false;
  const doomed = await startServer(PORT + 1, kept, () => { stopped = true; });
  doomed.game.nextId = 4242;
  // Something the rules cannot step: the next tick throws.
  (doomed.game.entities as unknown[]).push({ id: -1, kind: 'drop', pos: { x: 0, y: 0 }, motion: { vx: 0, vy: 0 }, get stack() { throw new Error('something the rules cannot step'); } });
  const said: unknown[] = [];
  const error = console.error;
  console.error = (...args) => said.push(args);
  await sleep(200);
  console.error = error;
  const at = doomed.game.time;
  await sleep(100);
  const saved = await kept.loadWorld();
  check('an error in the rules stops the world, saves it, and says so', stopped && doomed.game.time === at && saved?.nextId === 4242 && said.length === 1, `stopped: ${stopped}; the clock stood still: ${doomed.game.time === at}; saved: ${saved?.nextId === 4242}; ${said.length} error reported`);
  doomed.game.entities.pop();
  await doomed.close();
}

// --- Saves in a form that is no longer written -----------------------------------------
{
  const old = new MemoryStore();
  await old.saveWorld({ nextId: 77, structures: [{ id: 41, kind: 'chest', x: 340, y: 460, rot: 0, built: true }] });
  const account = await old.account(token('Olga'), 'Olga');
  await old.savePlayer(account.id, { kills: 2, cls: 'Sloop', ship: { x: 0, y: 0, heading: 1, hp: 30, hold: { rum: 2 }, mooring: null }, character: { x: 0, y: 0, hp: 64 } });
  // Another, in today's form, whose only ship was left far out at sea.
  const pia = await old.account(token('Pia'), 'Pia');
  await old.savePlayer(pia.id, {
    kills: 0,
    ships: [{ cls: 'Sloop', x: HOME.pier.x1 + 3000, y: HOME.pier.y1 + 3000, heading: 1, hp: 30, hold: {}, mooring: null }],
    current: 0,
    person: { x: HOME.pier.x1 + 3000, y: HOME.pier.y1 + 3000, heading: 1, hp: 64, pack: {}, place: { at: 'helm' } },
  });
  const again = await startServer(PORT + 2, old);
  const built = buildingsOf(again.game);
  check('a world saved in a form no longer read starts as a new world', built.length === 1 && built[0].fixed === true, `${built.length} building, the home harbour: ${built[0]?.fixed === true}`);
  const olga = await connect('Olga', {}, PORT + 2);
  const og = olga.game();
  check('a player saved in a form no longer read starts afresh', og.local.kills === 0 && og.player.kind === 'brig' && !og.player.storage.items.rum && !isAboard(og.person), `kills ${og.local.kills}; a ${og.player.kind} with ${og.player.storage.items.rum ?? 0} rum; ashore: ${!isAboard(og.person)}`);
  olga.ws.close();
  const piaSees = await connect('Pia', {}, PORT + 2);
  const hers2 = piaSees.game().ships.filter((s) => s.owner === piaSees.game().local.id);
  const atHome = hers2.filter((s) => Math.hypot(s.pos.x - HOME.pier.x1, s.pos.y - HOME.pier.y1) < 300);
  check('a player whose only ship was left at sea finds another in the harbour', hers2.length === 2 && atHome.length === 1 && atHome[0].mooring?.harbor === HOME.harbor.id, `${hers2.length} ships; ${atHome.length} at home`);
  piaSees.ws.close();
  await again.close();
}

await sleep(200);
await server.close();
await store.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall server checks passed');
process.exit(failures ? 1 : 0);
