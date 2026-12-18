# Ships: the types we want, and how each is made

Written 2026-12-18, and brought up to date the same day after the first ship was built. The ground for new ships is laid and the Reaver is in the game; the historical types are not begun. The test drawings are in `docs/research/ship-art/`.

## Goal

When this was written there were three ships, a sloop, a brig and a galleon, and they were one outline stretched to three sizes. The game is to have many types of ship, each with a look and a part to play of its own, all in one world.

"Better" here means two things:

- **A ship can be told from any other at a glance**, by her outline, her colours and her sail plan, at the zoom she is sailed at.
- **A type differs from another in what she is for**, not only in how big she is.

## What was decided

- **Many types, from any period, in one world.** A carrack of 1500 and a frigate of 1780 sail the same sea.
- **Not every ship is historical.** The Reaver, a corsair of no period, is the first ship built.
- **Four categories**: small and fast, warships, cargo carriers, and specialists.
- **Each type comes in sizes.** A size is a kind of its own, with its own row in `src/sim/kinds/ships.ts`.
- **Each type, and each size of it, has its own hand-made drawing.** Vector, flat, from above, in keeping with the land and the people. Where a builder's plan survives, the hull is taken from it.
- **What moves is drawn by code over the drawing**, once for all ships: sails filling and furling, the rudder, the pennant, her going down.
- **A ship is a row and a drawing, not a row alone.** That is wanted: it is where the depth comes from.
- **Ships are made one at a time**: drawn, looked at, then sailed.
- **Guns are aimed.** At the helm a left click fires every gun that is loaded and can be swung to bear on the point under the mouse. There are no sides to fire, and Q, E and Space are gone.
- **Each gun loads on its own**, since there are to be different guns and different shot, with their own times to load and distances.
- **Shot hits the first hull along its way**, and otherwise comes down where it was aimed. It flies over land, so a ship can fire at what stands ashore.
- **Cheap before true.** Collisions go by the shape of a ship, and need not be exact. The server does many of them, so what is cheap and plain is preferred to what is right to the metre.
- **Not for now**: walking all of a new ship's deck, boarding, harbours and berths, and buildings being harmed by shot. Some of a ship is only for show.

## What was turned down

- **Ships built by the player a square at a time**, as Cosmoteer and StarMade do. The results are not handsome, and laying one out is not the game wanted.
- **Hulls drawn from a handful of numbers.** They all come out as the same plain boat.
- **Four classes and no more.**
- **An outline traced point by point for the rules.** A hull is a few circles: cheap to ask about, and near enough.

## What is built

Nine changes, each its own commit, on 2026-12-18.

| What | Where | Commit |
|---|---|---|
| A hull is up to 16 circles in her own frame. With none given she is an oval of her length and beam, as the sloop, brig and galleon are. | `HullDef.circles`, `hullShape`, `pointInHull` in `components/hull.ts` | `ca13dc5` |
| A cannonball's path each tick is tested against each hull, after one comparison against how far the hull reaches. The ship list is made once a tick. | `hullMetBetween`, `stepCannonballs` | `1ec13b4` |
| One `impact` event says what shot came down on: hull, structure, land or water. Its effect is a row in a table by shot and surface, and what comes of a hit on a ship moves with her. | `game.ts`, `IMPACTS` in `render/effects.ts`, `sound.ts` | `ab2efc6` |
| A gun is a row: reload, speed, range, spread and the shot it fires. A ship's guns are mounts, each with its place, the way it faces and its own reload. | `kinds/guns.ts`, `components/guns.ts` | `e5803d8` |
| The guns fire at a point. A mount has an arc it can swing through. Shot comes down where it was aimed and flies over land. | `orderFire`, `bears`, the `fire` command, `helmLayer` in `layers.ts` | `d5c5911` |
| Fans for what the loaded guns can reach, and a mark at the cursor with a line from each gun that would fire. | `drawFiringArcs`, `drawAim` | `fb6ef17` |
| Grounding and ship against ship use the circles. | `collideShip`, `separateShips` | `32543ca` |
| `&marks=1` draws over each ship what the rules take her for: her circles, her guns and their arcs, her wheel. | `drawMarks`, `debug.ts` | `70e0b00` |
| The Reaver. `drawShip` draws a ship from her own drawing if her kind has one. | `draw/ships/kit.ts`, `draw/ships/reaver.ts`, `DRAWINGS` in `draw/ship.ts`, her row | `6c7f339` |

The protocol went from 17 to 20 on the way.

### The Reaver

30 m, ten cannon, one in each of ten round bastions that swell from her sides, an iron ram and two horns astern. Her bastions and her ram are circles of her hull; her horns are for show. Her guns swing 0.9 radians either way, against a broadside gun's 0.6. Her numbers are a first guess and have not been tuned. She has no `patrol`, so nobody sails one but a player: `FLEET=reaver STORE=memory npm run server`.

Her drawing reads where her guns stand from her row, and draws a bastion at each, so the two cannot disagree.

### Not yet played

All of it passes the checks. Zach has not yet played any of it: the click to fire, how the effects look, grounding and colliding by the new shapes, or the Reaver herself.

## The types

Lengths are for the middle size and are what the game would use, not a claim about history: real ships of one type varied widely. Speed, turning and strength are given against the brig, which stays the all-rounder. The numbers themselves are set when each ship is sailed.

"Rule" says whether the type needs anything the rules cannot do. Fifteen need only a row and a drawing. The tables were written before anything was built, and before the review below.

### Small and fast

| Type | For | Hull from above | Rig | Length | Guns | Sails like | Hold | Rule |
|---|---|---|---|---|---|---|---|---|
| **Cutter** | Scouting, carrying word | Very slim, sharp, deep narrow stern | One mast, a great gaff sail, a long bowsprit | 16 m | 1 a side | Fastest of all, turns in her length, breaks easily | Tiny | None |
| **Sloop** | The first step up; raiding | Slim and sharp, a little fuller than a cutter | One mast, gaff sail and headsails | 20 m | 2 a side | Fast and handy, weak | Small | None |
| **Schooner** | Raiding, running from what she cannot fight | Long, low and narrow | Two masts, gaff sails on both | 26 m | 3 a side | Fast, quick to gather way | Small | None |
| **Xebec** | A corsair: closes fast and boards | Narrow, with a long beak forward and a stern that overhangs | Three masts, lateen sails | 30 m | 4 a side | Fast, quick to gather way, weak for her length | Small | None |
| **Caravel** | Exploring | Short and round, a high stern | Two or three masts, lateen | 20 m | 1 a side | Handy, not fast, weak | Middling for her size | None |

### Warships

| Type | For | Hull from above | Rig | Length | Guns | Sails like | Hold | Rule |
|---|---|---|---|---|---|---|---|---|
| **Brig** | Everything a little; the ship a player starts in | Full bow, flat stern | Two masts, square sails | 28 m | 4 a side | The measure the others are set against | Middling | None |
| **Corvette** | The smallest ship that can stand in a fight | Like a small frigate: long, one level deck | Three masts, square | 34 m | 6 a side | A little slower than a brig, a little stronger | Middling | None |
| **Frigate** | Hunting: fast enough to catch, strong enough to win | Long and fine, a rounded stern with galleries | Three masts, square | 44 m | 9 a side | As fast as a brig, far stronger, slower to turn | Middling | None |
| **Galleon** | Standing and fighting; carrying treasure | A beak forward, a low waist, a stern that climbs in steps and narrows | Three or four masts, square forward and lateen aft | 42 m | 7 a side | Slow, slow to turn, very strong | Large | None |
| **Ship of the line** | The strongest thing afloat | Very broad, bluff at both ends | Three masts, square | 56 m | 14 a side | Slowest to turn and to gather way, hardest to sink | Large | None |

### Cargo carriers

| Type | For | Hull from above | Rig | Length | Guns | Sails like | Hold | Rule |
|---|---|---|---|---|---|---|---|---|
| **Fluyt** | Carrying the most for the least | A pear: sides swelling far past a narrow deck, a narrow stern | Three masts, square with a lateen aft | 32 m | 1 a side | Slow, steady | Huge for her length | None |
| **Barque** | Carrying, with a little speed | Long and plain | Three masts, square on two and gaff on the third | 36 m | 2 a side | Slower than a brig, faster than a fluyt | Large | None |
| **Carrack** | Carrying a great deal, and holding her own | Very round, tall castles at both ends | Three or four masts, square with lateen aft | 38 m | 4 a side | Slow, clumsy, strong | Very large | None |
| **East Indiaman** | Carrying riches through dangerous water | Like a frigate, but fuller | Three masts, square | 46 m | 8 a side | Slow, strong, well armed for a trader | Very large | None |

### Specialists

| Type | For | Hull from above | Rig | Length | Guns | Sails like | Hold | Rule |
|---|---|---|---|---|---|---|---|---|
| **Junk** | A trader that can fight, from another sea | Flat bow, broad high stern | Several masts, ribbed sails | 34 m | 4 a side | Steady, handy for her size | Large | None |
| **Galley** | Fighting in close water, bows on | Very long and very narrow, a ram forward, oars along both sides | One or two lateen masts, and oars | 42 m | Forward, not on the sides | Quick to start and stop, turns sharply, weak | Small | Her guns can now be mounts that face ahead. The attack order still turns a ship's side to the other ship, so a galley sent to attack would not bring them to bear |
| **Bomb ketch** | Breaking what is built ashore | Short, broad and heavily built | Two masts, the foremost set well aft to clear the mortars | 28 m | Mortars amidships, few guns | Slow, clumsy | Small | A shot that is lobbed over what stands in the way, and buildings that shot can harm. Neither exists |
| **Fireship** | One blow, and she is gone | Any old hull, stripped | Whatever she has | 24 m | None | As the hull she was | None | Burning, and going off when she touches |

The hagboat drawn in the tests is a merchant frigate from Chapman. She is not in the list above. She could be the drawing for the barque or the East Indiaman, or a type of her own among the cargo carriers.

## Sizes

Each type has a small, a middling and a large size, unless a type plainly has fewer: a fireship has one. The review advised one size of a type until that type has been sailed, since each row has to be given its numbers.

- A bigger size is longer and broader, with more guns, a stronger hull and a bigger hold. She is slower and turns wider.
- The type still says what she is for. A large sloop is longer than a small brig and is still the faster, weaker ship.
- Each size has its own drawing. A drawing is not stretched: a wheel, a plank and a gun are the same size on every ship, since the same person walks every deck.
- **No berth takes a ship of more than 30 m**, in either size of harbour (`HARBOR_TIERS` in `src/sim/islands.ts`): the berths are 30 m and 22 m. A longer ship lies at anchor off the pier. Harbours are not being looked at for now, so this stands.

## Where the drawings come from

Most old pictures of ships show them from the side, which is no use from above. A builder's plan has a half-breadth plan: her outline from above, with the deck laid out.

| Source | Good for | Looked at |
|---|---|---|
| Chapman, *Architectura Navalis Mercatoria* (1768), out of copyright | Traders, frigates, privateers and small craft of the 1700s | Plate IX only, for the hagboat. Wikimedia Commons has about eight of the 62 plates; the rest must be found elsewhere. |
| Admiralty draughts, Royal Museums Greenwich | Sloops, brigs, corvettes, frigates, ships of the line, bomb vessels | No |
| Reconstructions and surveys of wrecks | Galleon, carrack, caravel, junk, which were built before plans of this kind were drawn | No |

Which of the eighteen types has a usable plan is not yet known. Finding that out comes before drawing any of them.

## Making one ship

1. **Find her source.** A plan where one survives, the best reference otherwise. Say what was found before drawing.
2. **Draw her** in the throwaway page, `docs/research/ship-art/test-page.html`, and look at her beside the others, at the sailing zoom (2.6 pixels to the metre, where a brig is some 70 pixels long) and the deck zoom (9), with sails set and furled.
3. **Give her a row** in `src/sim/kinds/ships.ts`: her numbers, the circles of her hull, and her mounts, each with a gun from `kinds/guns.ts`. `checkKinds` allows 16 circles.
4. **Give her a drawing** in `src/render/draw/ships/`, made from `kit.ts`, and a line in `DRAWINGS` in `draw/ship.ts`. Where her guns and masts stand is read from her row.
5. **Look at her with `&marks=1`**, which draws her circles, her guns and her wheel over the art. Nothing else checks that her hull's circles sit on her drawing.
6. **Sail her.** `FLEET=<name> STORE=memory npm run server` puts one in the home harbour for whoever joins.

A drawing is a file of canvas calls. It needs nothing loaded and the compiler checks it, but only someone who writes code can make one.

There is no review page in the client yet: step 2 is done outside the game, and steps 4 and 5 in it.

## The order

Done: the hull as circles, cheap shot, the impact event and its effects, guns as mounts, aimed fire, grounding and colliding by the circles, the marks switch, and the Reaver.

Next, in the order they are likely to be wanted:

1. Zach plays what is built, and what that turns up is put right.
2. More ships, one at a time. The candidates talked of are an outrigger raider of about 17 m, a galley, a fortress ship and a trader with leeboards; the hagboat and the privateer brig are drawn from Chapman already.
3. A second gun and a second shot, which is what the gun table and the effects table were made for.
4. A sail plan on the row, so that gaff, lateen and ribbed sails can be drawn by code. Today every mast carries one square sail.
5. For the historical types, finding which have a usable plan, before any is drawn.

## What gets worse

- **A new ship is real work.** A row was a few minutes; a drawing is hours, and a plan has to be found first.
- **`src/render/draw/ships/` grows by a file for every ship and size**, in time several dozen.
- **A hull's circles and her drawing are written in two places.** Only looking, with `&marks=1`, finds where they disagree. Her guns are not: the drawing reads them from the row.
- **A ship with her own drawing does not change colour with her owner.** Only her pennant says whose she is, which is hard to see at the sailing zoom.
- **A drawing is painted afresh every frame.** Small things are left out below 5 pixels to the metre, but the cost of many such ships on screen has not been measured.
- **There are far more numbers to set.** Every row has its speed, strength, guns and hold, and now every gun has its own too.
- **A ship holds one aim.** A second click while guns from the first are still waiting their turn swings those guns toward the new point, as far as they can go.
- **The deck is still an oval of her length and beam.** On the Reaver nobody can stand in a bastion, and her wheel is where the rules put it, not where a drawing might.

## Not yet decided

- **Whether a ship with her own drawing should show her owner** by more than a pennant.
- **Whether the Reaver is met as an enemy**, which is a `patrol` on her row and a change to what the checks expect of the enemies a world starts with.
- **How a player chooses what shot a gun is loaded with.** Each gun names one shot for now.
- **How a player comes by a ship**, and whether one can be refitted. Today it is `FLEET=` on the server and nothing else.
- **Where the hagboat goes**: the drawing for the barque or the East Indiaman, or a type of her own.
- **How many sizes** each type has.
- **Buildings harmed by shot.** Shot stops at a wall and does it no harm. Put off on purpose.

## Raised in review, and not settled

The ship-systems agent read this plan before anything was built. What it found about the code has been dealt with above. What it said of the tables stands as a warning, since neither it nor the tables were checked against a source:

- **Several types would play alike.** There is no wind, so a rig changes only how a ship looks. The cutter, sloop, schooner and xebec differ in three numbers; so do the carrack and the galleon, and the barque and the East Indiaman.
- **The fluyt's pear shape is her cross-section.** From above she is long and nearly straight-sided, with a bluff bow and a round stern.
- **A caravel was slender**, not short and round.
- **A cutter was broad for her length**, not very slim.
- **A corvette is a small frigate**: a size, perhaps, and not a type.
- **The xebec is said to board**, and there is no boarding.

