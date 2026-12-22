# Refit plan: mounts, guns of any period, gold, and one refit screen

The plan for letting a player fit guns to mounts, change parts, and change ship, paid for in
gold, in the battle royale build. Each step below is one change, made and checked on its own.

## Rules for whoever carries out a step

- Read `CLAUDE.md` first. Do one step, run the checks, report, and stop.
- Checks for every step: `npm run typecheck`, `npm run test:sim`, `npm run test:server`, `npm run test:input`.
- A step that changes what is drawn also needs before and after screenshots (see "Checking a change" in `CLAUDE.md`; `marks` draws mounts over each ship).
- A step that touches `handle.ts`, `layers.ts` or `actions.ts` adds a check to `scripts/input-check.ts`, and says that it still needs play-testing.
- Edit files in place. Where a step says something moves between files, that move has been agreed.
- A component's state is assigned only in its own file.
- Commit each step once it is checked, straight to `main`, in the style under "Commits" in `CLAUDE.md`.

## Decisions already made

- "Gun" is the word for anything that stands on a mount, a torpedo tube included.
- A mount may be empty. The first ship a player gets has two guns and more mounts than that.
- Guns, parts and ships are bought with gold. Gold comes from kills and is lost on death. Nothing comes out of the hold.
- Fitting and upgrading can be done anywhere, at once, from one screen.
- Upgrading the ship replaces her with the new kind and its standard guns and parts. Nothing fitted carries over. She arrives with full health and the same cargo.
- Guns are drawn on top of the hull and deck for every ship, as the Reaver's are, so that upgrades show.
- Sails and rudder are parts shaped like guns: a table of rows, the kind names the standard one, the ship holds the id of the one fitted.

## The model (taken from Starsector's weapon slots)

- A mount belongs to the kind of ship: where it pivots, which way it faces, how far it swings, what type and size of gun it takes, and the gun it carries as standard, if any.
- A gun is a row: its type, its size, how long it is, how many barrels, what it fires, its price.
- What is fired is a kind of entity of its own. A shell has a `cannonball`; a torpedo has a `torpedo`. The gun does not know how its shot behaves.
- The drawing of a gun belongs to the gun. The drawing of an empty mount belongs to the ship.

```ts
// components/guns.ts
type MountType = 'gun' | 'turret' | 'tube';                                             // a turret is fired with the guns
interface Mount { x; y; face; arc; type: MountType; takes: GunSize; standard?: GunId }   // x, y is the pivot
interface Gun   { gun: GunId | null; reload; fireIn; train }                             // train: radians swung from `face`
// kinds/guns.ts
interface GunDef { name; type: MountType; size; price; length; barrels?; power; upgradeTo?; reload; speed; range; spread; shot }
```

The steps below get there a field at a time.

---

## Step 1. Mount positions become the pivot

Today a mount's `x, y` is the muzzle. A gun that turns needs the place it turns about.

Files: `src/sim/kinds/guns.ts`, `src/sim/components/guns.ts`, `src/sim/kinds/ships.ts`, `src/sim/kinds.ts`, `src/render/draw/ship.ts`, `src/render/draw/ships/reaver.ts`, `scripts/sim-check.ts`.

```ts
// kinds/guns.ts: every row gets `length`, metres from pivot to muzzle (light 1.5, cannon 2, heavy 2.5; bronze the same)
broadside(gun, at, beam):  y = ±(beam / 2 - GUNS[gun].length)     // muzzles stay on the rail

// kinds/ships.ts: the Reaver's third column stays the muzzle; her mounts take y = ±(muzzle - GUNS.cannon.length)

// components/guns.ts
muzzle(ship, m, g: Gun):                      // was muzzle(ship, m)
  a = m.face                                  // + g.train once step 10 adds it
  local = (m.x + cos(a) * GUNS[g.gun].length, m.y + sin(a) * GUNS[g.gun].length)
  return ship.pos + rotate(local, ship.heading)
pivot(ship, m): what muzzle() returned before, for the mount's own x, y
bears(): measure the angle from pivot(), not from the muzzle
fireGun(): shot leaves from muzzle(); its direction is worked out from pivot()
```

- `checkKinds`: a gun's `length` is a number above 0.
- `drawAim` and the Reaver's `gun(c, m.x, m.y, …)` call must use the muzzle, so nothing drawn moves.
- Done when: every existing sim check passes with no expected value changed by more than rounding, and screenshots of each ship with `marks` show the muzzle where it was.

## Step 2. One gun pass for every ship

Files: `src/render/draw/ship.ts`, `src/render/draw/ships/kit.ts`, `src/render/draw/ships/reaver.ts`.

```ts
// kit.ts: gun() is redrawn about its pivot, pointing along +x, muzzle at (length, 0)
gun(c, length, size, metal: 'iron' | 'bronze')

// ship.ts, in drawShip, after `art.paint(...)` or the plain hull, and before the masts
const { mounts } = def(ship, 'guns')
mounts.forEach((m, i) => {
  const g = ship.guns.mounts[i]
  ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.face)
  gun(ctx, GUNS[g.gun].length, GUNS[g.gun].size, METAL[g.gun])   // METAL: a table in ship.ts, by gun id
  ctx.restore()
})

// reaver.ts: delete the last line of paint(), the loop that draws a gun at every mount
```

- The gun drawn is the one fitted, at its size, in its metal. The sloop, brig and galleon gain guns.
- What gets worse: the Reaver's guns are no longer drawn by her own file. Her bastions still are.
- Done when: screenshots of all four ships, before and after; the Reaver unchanged with standard guns; a ship refitted with a bronze or smaller gun (set through `fit` in a throwaway script, or a save) shows it.

## Step 3. A mount may be empty

Files: `src/sim/components/guns.ts`, `src/sim/kinds/guns.ts` (`broadside`), `src/sim/kinds.ts`, `src/sim/kinds/ships.ts`, `src/sim/orders/attack.ts`, `src/sim/inspect.ts`, `src/render/draw/ship.ts`, `src/render/draw/ships/kit.ts`, `src/render/hud.ts`, `server/store.ts`, `server/main.ts`, `scripts/sim-check.ts`.

```ts
Mount.standard?: GunId
Gun.gun: GunId | null
loaded(d):            gun: m.standard ?? null
restoreGuns():        a saved null is an empty mount; saves write null for one
gunReach, shotSpeed:  over fitted guns only; 0 if she has none
canFire, orderFire, stepGuns, sideLoaded, drawFiringArcs, drawAim, inspect's GUNS list: skip a mount whose gun is null
attack.ts:            a ship with no gun fitted does not close to fire (reach 0): treat the order as done
checkKinds:           drop "guns need at least one mount"; a mount with no standard is allowed

// ShipDrawing (kit.ts) gains an optional painter for an empty mount; drawShip's gun pass calls it
port?(c, m: Mount): void
// kit.ts: gunport(c, size): the plain default: a dark square on the rail
gun pass:  g.gun === null ? (art?.port ?? gunport)(ctx, m) : gun(...)
```

- The starter ship: a new row in `kinds/ships.ts` (or the sloop changed, to be decided when this step is taken) with a standard gun named on only two mounts. `broadside()` takes the list of places that start filled.
- Done when: new sim checks pass for a ship with some mounts empty (fires only the fitted ones, reach is that of the fitted ones, an all-empty ship fires nothing and does not crash); a screenshot shows ports and guns side by side.

## Step 4. Gold

Files: `src/sim/game.ts`, `src/sim/components/hull.ts`, `src/net/wire.ts`, `src/render/hud.ts`, `scripts/sim-check.ts`, `scripts/server-check.ts`.

```ts
// game.ts
Player.gold: number                         // 0 for a new player
const BOUNTY = 100                          // gold for sinking a ship
earn(who, n):  who.gold += n
spend(who, n): who.gold -= n                // callers check first
// hull.ts, damageShip: beside `by.kills++`  ->  earn(by, BOUNTY)
// game.ts: where a player whose ship has gone down is given her back (the callers of bringHome): who.gold = 0
// wire.ts: `gold` in each player of the snapshot, and read back in the client's Player
// hud.ts: `Gold: ${me.gold}` beside `Sunk: ${me.kills}`
```

- Gold is not saved: a restart is a new match.
- Done when: sim checks show a kill pays, and dying empties the purse; a server check shows gold arrives in the snapshot.

## Step 5. Guns are paid for in gold, anywhere

Files: `src/sim/kinds/guns.ts`, `src/sim/components/guns.ts`, `src/sim/commands.ts`, `src/sim/kinds.ts`, `src/sim/inspect.ts` (if it shows a cost), `docs/costs.md`, `scripts/sim-check.ts`.

```ts
GunDef.cost: Cost  ->  GunDef.price: number
fitBlock(ship, i, gun, by: Player):          // was by: number
  not hers / sinking / no such mount / already there / too big   (as now)
  drop: "Moor her at a harbour", and the hold check
  if (by.gold < GUNS[gun].price) return 'Not enough gold'
commands.ts 'fit':  spend(who, GUNS[gun].price); fit(ship, mount, gun)      // no removeItem
```

- The gun taken off is given up, as now.
- Done when: the refit checks in `sim-check.ts` are rewritten for gold and pass.

## Step 6. The refit screen, guns only

Opens with **R** at the helm; **R** or **Esc** closes it. (R is the hammer's "turn" only with the hammer in hand, which cannot be at the helm.)

Files: `src/state.ts`, `src/actions.ts`, `src/layers.ts`, `src/handle.ts`, `src/buttons.ts`, `src/render/refit.ts` (new), `src/render/hud.ts`, `src/help.ts`, `src/debug.ts`, `scripts/input-check.ts`.

```ts
// state.ts
refit: { mount: number | null } | null       // the screen is open, and which mount is chosen
// actions.ts
showRefit(s, open), chooseMount(s, i)
// buttons.ts Press
| { do: 'choose-mount'; mount: number }
| { do: 'fit'; ship: number; mount: number; gun: GunId }
// layers.ts: refitLayer, first in LAYERS
active: s.refit !== null;  key: Escape or KeyR -> showRefit(s, false);  click: swallow
// helmLayer.key: KeyR -> showRefit(s, true)
// handle.ts pressButton
'choose-mount' -> chooseMount;   'fit' -> { send: { c: 'fit', ... } }
// handle.ts click(): the test that lets an open panel take the click first also passes when s.refit is open
// render/refit.ts: drawRefit(ctx, s): Button[], called from drawHud when s.refit
//   left: your gold; one row per mount: "Port 1 · Iron cannon" or "Port 1 · empty", a button each
//   right, for the chosen mount: every gun with type and size that fit, its price,
//   greyed with fitBlock's reason when it is not ''
```

- Debug parameter `refit` opens it, for screenshots, as `menu` and `open` do.
- Cannot be tested by me: the feel of the screen, and the R key through `events.ts`. Needs play-testing.
- Done when: input checks cover R opening and closing, choosing a mount, and a press sending `fit`; a screenshot of the screen.

## Step 7. Upgrade to another kind of ship

Files: `src/sim/components/hull.ts`, `src/sim/kinds/ships.ts`, `src/sim/kinds.ts`, `src/sim/commands.ts`, `src/buttons.ts`, `src/handle.ts`, `src/render/refit.ts`, `scripts/sim-check.ts`, `scripts/server-check.ts`, `scripts/input-check.ts`.

```ts
HullDef.price?: number                        // gold to become this kind
HullDef.upgradeTo?: string[]                  // the kinds she may become; checkKinds: each is a ship with a price

upgradeBlock(ship, to: KindId, by: Player): string
  not hers / sinking / `to` not in her kind's upgradeTo / by.gold < price

// hull.ts, beside createShip. She keeps her id, owner, place, heading, way and cargo.
rebuild(ship, to):
  d = kindDef(to)
  ship.kind = to
  ship.health = unhurt(d.health)              // full health
  ship.guns = loaded(d.guns)                  // the new kind's standard guns
  ship.sails = furled() keeping notch and set // she does not stop dead
  ship.storage = same items, capacity d.storage.capacity
  ship.orders = []                            // if she has orders
  castOff(ship)                               // a berth may be too short for her now

// commands.ts
| { c: 'upgrade-ship'; ship: number; to: KindId }      // 'upgrade' is already the building's
  check upgradeBlock; spend(who, price); rebuild(ship, to)
```

- To settle while doing it: someone standing on her deck may be outside the new hull (put them at the helm, see `place.ts`); cargo over the new capacity (keep it; she takes no more until it is under).
- The refit screen gains a list of the kinds she can become, with price and `upgradeBlock`'s reason.
- The snapshot already sends `kind` every time, so the wire needs nothing.
- Done when: sim checks show the id kept, full health, standard guns, cargo kept, gold spent; a server check shows the client sees the new kind.

## Step 8. Sails and rudder as parts

Files: `src/sim/kinds/parts.ts` (new), `src/sim/components/sails.ts`, `src/sim/kinds/ships.ts`, `src/sim/kinds.ts`, `src/sim/commands.ts`, `src/sim/components/hull.ts` (`rebuild`, `createShip`), `server/store.ts`, `server/main.ts`, `src/buttons.ts`, `src/handle.ts`, `src/render/refit.ts`, callers of `topSpeed`, the three check scripts.

```ts
// kinds/parts.ts: each row multiplies what the kind gives
SAILCLOTH = { canvas: { name: 'Canvas sails', price: 0, speed: 1, accel: 1 }, fine: { name: 'Fine sails', price: 150, speed: 1.1, accel: 1.15 } }
RUDDERS   = { plain: { name: 'Plain rudder', price: 0, turn: 1 }, balanced: { name: 'Balanced rudder', price: 150, turn: 1.15 } }

SailsDef.standard?: { cloth: ClothId; rudder: RudderId }     // canvas and plain where left out
Sails.fitted: { cloth: ClothId; rudder: RudderId }
furled(d): fitted from d.standard
topSpeed(ship, set), and the gaining of speed and the turning in stepSails: the kind's number times the fitted part's
fitPart(sails, slot, part)                                    // the only writer, with furled() and a restore
partBlock(ship, slot, part, by): hers / not sinking / exists / not fitted already / gold

| { c: 'fit-part'; ship: number; slot: 'cloth' | 'rudder'; part: string }
```

- Saved beside `guns` in `SavedShip`, and put back the way `restoreGuns` does.
- The refit screen gains two rows.
- Done when: sim checks show a better part changes top speed and turn rate by its multiplier, and `rebuild` resets them.

## Step 9. Guns of other periods (four changes, taken one at a time)

**9a. Mount type and barrels.** `guns.ts` (both), `kinds.ts`, `ships.ts`.

```ts
Mount.type, GunDef.type ('gun' for everything existing), GunDef.barrels (1 if left out)
fitBlock: 'Wrong sort of mount' when types differ
fireGun: for b of barrels: the shot leaves (b - (barrels - 1) / 2) * 0.6 m to the side of the muzzle, each with its own scatter
```

**9b. The torpedo.** `src/sim/components/torpedo.ts` (new), `entities.ts`, `kinds.ts`, `kinds/projectiles.ts`, `game.ts` (`stepGame`), `net/wire.ts` (`PUBLIC`), `render/draw/projectiles.ts`, `render/scene.ts`.

```ts
TorpedoDef { damage }      Torpedo { from, damage }
fireTorpedo(game, from, x, y, vx, vy, life, kind, power)
stepTorpedoes: runs straight; gone at the shore, at anything that blocks 'water', or when its flight is spent;
               holes the first ship it meets, other than the one that fired it (hullMetBetween, damageShip)
fireGun: launch by what the shot's kind has: cannonball -> fireCannonball, torpedo -> fireTorpedo.
         A torpedo runs the gun's full range, not only as far as the aim.
checkKinds: a gun's shot has a cannonball or a torpedo
```

**9c. Firing by type, and the HUD.** `guns.ts`, `commands.ts`, `orders/attack.ts`, `layers.ts`, `help.ts`, `hud.ts`, `inspect.ts`, `input-check.ts`.

```ts
orderFire(ship, x, y, type = 'gun'); canFire, gunReach, shotSpeed take the same
{ c: 'fire'; x; y; type?: MountType }
helmLayer: left click fires guns, as now. Space fires tubes at the cursor.
attack.ts: fires guns only
sideOf(m): 0 port, 1 starboard, null centreline
hud: a reload bar for Port, for Starboard, for Centre if she has centreline guns, and for Tubes if she has any
inspect: "Guns a side" becomes "Guns", the count fitted
```

**9d. The first modern ship.** A row in `kinds/ships.ts`, a drawing in `render/draw/ships/`, a turret and a tube painter in `kit.ts`, chosen in the gun pass by the gun's type and barrels. `drawShip` takes the mainmast with `masts.reduce`, which fails for a ship with no masts: guard it. Her engine is her `sails` row for now.

## Step 10. Guns point where they fire

Files: `src/sim/components/guns.ts`, `src/render/draw/ship.ts`, `scripts/sim-check.ts`.

```ts
Gun.train: number                 // radians from the mount's face; 0 when new, fitted or rebuilt
fireGun: g.train = swing          // it stays where it last fired
muzzle(): a = m.face + g.train
gun pass: ctx.rotate(m.face + g.train)
```

- Done since, for turrets: they follow the cursor before firing. The point travels with the player's held controls as `aimAt`, `stepGuns` eases each `train` toward it at `swing` from the gun's row, and the attack order writes the same field of the intent. A cannon still snaps as it fires.
