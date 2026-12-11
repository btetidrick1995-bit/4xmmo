# Terrain of any shape: design

Written 2026-12-10. Nothing here is built yet. The changes are listed at the end, to be made one at a time.

## Goal

Land can be any shape: a bay, a spit, an atoll, a channel between two islands, a hand-made harbour town. Today an island is a centre and a radius that wobbles with the angle, and about a dozen places in the code know that. This is what stops us making maps that are interesting to play on.

The next feature after this is harvesting resources. The two meet in one place: a tree or a rock is something that stands on the land, blocks the way, and can be worked with a tool. So this plan also settles what such a thing is.

What "better" means here, as for the rules as a whole: easier to extend and easier to reason about.

- **A new shape of land is data**, and needs no change to the code that moves, builds, spawns or draws.
- **A new thing that blocks the way is a new kind**, and needs no change to a system.
- **Nothing outside one file knows how land or obstacles are stored.** Everything else asks a question and gets a distance.
- **It keeps the feel.** Ships and people slide smoothly along a shore and round a corner, as they do now. A coast made of square cells was ruled out for this reason.

## Terms

- **Terrain** is land and sea, and nothing else. It comes from the seed, a chunk at a time, and never changes while the world runs.
- **A shape** is a region of the plane that can say how far any point is from its edge: a circle, a capsule, a rounded rectangle at any angle, a polygon, or today's wobbly circle.
- **The shoreline** is the line where land meets sea.
- **An obstacle** is an entity that blocks movement: a rock, a tree, a building, a wall. It has a `footprint`, and the footprint is a shape.
- **A chunk** is a square of the world, generated when something first comes near it. The world has no edge.
- **A piece** is a hand-made arrangement of shapes and entities, such as the home island, placed into the chunks it covers.
- **A bucket** is one square of a coarse grid that lists the shapes touching it. Buckets only narrow down which shapes to test. The test itself is against the true shape.

## Where the rules come from

- **0 A.D.** keeps two things apart: exact obstruction shapes (circles and rectangles at any angle) that units collide with, and a grid worked out from those shapes that is used only to find long routes. We take both halves: exact shapes for collision now, and a derived grid later, only for route-finding. It also makes a tree or a mine an entity with a supply that runs down, which is what we want for harvesting.
- **Box2D** keeps a broad phase (which shapes might touch) apart from a narrow phase (do they touch, and how). Our buckets are the broad phase. It also models terrain as chains of edges, not cells.
- **Inigo Quilez's 2D distance functions** give the formula for each shape, and the rules for combining them: the least of two distances adds two shapes, and the greater of one distance and the negative of another cuts one from the other.
- **Red Blob Games** on island generation, for making coasts from noise and shapes together.
- **OpenRA and Mindustry** store terrain and ore as cells. This is the approach we are not taking for land or for collision, for the sake of the feel. It remains the cheapest way to do some things, and the design leaves room to try something like it (see "Another way to collide").

## The design

### Terrain answers two questions

```ts
/** How far this point is from the nearest shoreline, in metres. Negative on land. */
distanceToNearestShoreline(x, y): number
/** Which way to go from this point to get further from the nearest land, or further out of it: a vector one metre long. */
directionAwayFromNearestLand(x, y): { x: number; y: number }
```

Everything that asks about land today can be written with these two:

| Today | With the two questions |
|---|---|
| `nearIsland(x, y, margin)` used as yes or no | `distanceToNearestShoreline(x, y) <= margin` |
| `onLand` | distance `<= 0`, or standing on a pier |
| a ship running aground (`collideShip` in `hull.ts`) | distance at three points along her, pushed out along the direction |
| a ship steering clear (`avoidLand` in `patrol.ts`) | distance at a point ahead, turn towards the direction |
| a swimmer finding the shore (`place.ts`) | the distance itself |
| a building that must stand on the shore | distance near zero; it faces along the direction |
| a creature kept on land | distance `<= -radius` |
| sound of surf (`sound.ts`) | the distance itself |

The names say what is measured. `shore(x, y)` was proposed first and turned down as ambiguous. The second was first called `directionToNearestShoreline`, which was wrong at sea: there the vector points away from the shoreline, not to it. It is the way the distance grows, on land and at sea alike, so a ship pushed along it leaves the land whichever side of the line she is on.

### Land is made of shapes

A shape is a row of data with a kind, and one function per kind that gives the distance to its edge. A piece of land is a short list: shapes that are added, and shapes that are cut out. A bay is an island with a circle cut from it. A spit is a capsule added to it. Today's island is one shape, the wobbly circle, so the world looks the same on the day shapes arrive.

The distance from a wobbly circle or a combination of shapes is not exact far from the edge. It is exact enough near the edge, which is where it is used, and correct in sign everywhere.

### The world is generated in chunks, with pieces placed into it

The world goes on in every direction, as now. A chunk is generated from the seed and its own position, so the same seed always gives the same world, and a client can work out the land for itself without being sent it. A hand-made piece is stamped over the chunks it covers and replaces what would have been generated there. The home island is the first piece.

A shape can lie across the edge of a chunk. So a question about a point looks at the chunk it is in and the ones beside it, as `nearIsland` does today with cells.

### Everything else that blocks is an entity

A rock is not terrain. It is an entity of a kind, with a `footprint`, like a building. So are a tree and a wall. This gives one vocabulary for everything that blocks, and it means a rock can be inspected, harvested, damaged or removed by the same rules as anything else.

The `footprint` component today is a size and a radius used only for placing buildings. It becomes a shape, and it is what blocks.

Obstacles answer the same two questions as terrain:

```ts
distanceToNearestObstacle(world, x, y, layer): number
directionAwayFromNearestObstacle(world, x, y, layer): { x: number; y: number }
```

### Layers: who is stopped by what

The first idea was a list of kinds of mover (ship, person, flier), with each obstacle saying which it stops. That list would grow with every vehicle, and a rock would have to say what it thinks of tanks. Box2D and Godot put each body on a layer and have each say which layers it collides with. OpenRA and 0 A.D. keep apart what terrain a unit can cross and what an obstruction blocks. We take both rules.

- **Where a mover can go is about terrain.** A kind says which ground it crosses: land, water, both, or neither because it flies. That is the shoreline question. A car is land, a ship is water, an amphibious vehicle is both.
- **What stops a mover is a small fixed set of layers.** A mover moves in one layer, and an obstacle lists the layers it stops.

| Layer | What moves in it | Stopped by, for example |
|---|---|---|
| `ground` | people, creatures on foot, cars, tanks, an amphibious vehicle ashore | rock, tree, wall, building |
| `water` | ships, an amphibious vehicle afloat | pier, sea wall |
| `shot` | cannonballs, bullets, grenades | wall, building, rock |

A new vehicle picks a layer; it is not a new one. A tank is a wide thing in `ground`: the question gives a distance, the mover compares it with its own radius, and so a tank does not fit through a gap a person walks through.

Decided on 2026-12-10:

- **What flies is in no layer, and nothing stops it.**
- **Shot does not go over things.** A wall stops every grenade and cannonball that crosses it. Lobbing over a wall would need a height on each obstacle and on each shot along its path; it can be added later.

Two more things follow, each in a change of its own:

- **Some obstacles also carry.** A pier stops `water` and lets what moves on `ground` cross the sea. A bridge is the same.
- **Shot needs a third question.** A person is asked about each step and slides. A bullet goes many metres in a step and would pass through a wall between two of them. So shot asks what is the first thing between where it was and where it is, and is told the entity and the place, so that the wall can take the harm.

### Buckets find the shapes worth testing

Obstacles are kept in a grid of buckets from the first version, because the number of things in the world will only grow. Each bucket lists the footprints that touch it. A question looks in the buckets near its point and tests only those shapes, exactly. Nothing is rounded to the grid, so nothing feels blocky.

Terrain uses chunks the same way: a chunk lists the shapes of land that touch it.

### Drawing follows the shapes

The coast is drawn by tracing the line where the distance is zero, once per chunk, and keeping the outline. The shallows are the line where the distance is 20 m. Drawing asks terrain, not the collision code, so a change to how collision is done cannot change how the world looks.

### Another way to collide

The method above may not be the last one tried. One alternative is to turn every shape into a set of rectangles and collide against those. It would be less exact than testing the true shape, since a curve becomes flat faces, but a rectangle test is very cheap and a world of walls and buildings is mostly rectangles already.

Three rules keep that open:

1. **Movement asks only the obstacle questions.** No system handles an obstacle's shape itself.
2. **Drawing does not depend on how collision is done.**
3. **The checks are written against the questions**, so a second method can be put behind them, run through the same checks, and timed against the first.

Trying another method is then one new file and a change to which file answers.

### Finding a route

Not in this plan. Orders still sail and walk in a straight line. When routes are wanted, a coarse grid of what is passable is worked out from the shapes and searched, as 0 A.D. does. That grid is never used for collision or for drawing.

## What gets worse

- **A distance costs more than a radius.** Today a test is one `hypot` and one `atan2` against one island. It becomes a loop over the shapes in a few chunks. The server check prints the time a tick takes with 20 players, and each change below is measured against it.
- **Things that assumed a centre lose it.** A ship steers away from "the island's middle" today. With a bay or a channel there is no middle, and steering by the direction to the shoreline can be caught in a cove. Until there is route-finding, a ship under orders will get stuck in more places than now.
- **A pier needs its island.** `layoutHarbor` takes an island and an angle. It will take a point on the shore and the direction there instead, and every use of `pier.island` goes.
- **Saves grow.** A rock that came with its chunk and was removed must stay removed, so the server has to keep what players have changed in each chunk. Today it saves only buildings and players.
- **The client has to trace coasts.** Drawing an island today is a loop round a circle. Tracing a contour is more code and has to be kept per chunk so it is not done every frame.
- **Two forms for a while.** Between the first change and the last, the old island and the new shapes both exist.

## The changes, in order

Each is one change: made, checked, reported, and then the next is asked for. Play should be the same after each of the first two. Every change but 8 is done.

1. **The shoreline questions, answered by today's islands.** Done. `distanceToNearestShoreline` and `directionAwayFromNearestLand` in `src/sim/islands.ts`, and every caller in `src/sim` and `src/audio` moved onto them: `hull.ts`, `patrol.ts`, `place.ts`, `building.ts`, `pier.ts`, `creature.ts`, `cannonball.ts`, `burst.ts`, `orders/move.ts`, `orders/gather.ts`, `sound.ts`. Only `islands.ts` and `render/draw/terrain.ts` now know an island is a centre and a radius. `layoutHarbor` takes the point where the pier leaves the shore, and a pier no longer names its island. `homePoint(angle, part)` gives a place on the home island for the things that are set out round it, until the home island is a piece that says where they go. A step of the world with 20 players went from about 0.19 ms to about 0.23 ms.
2. **Shapes.** Done. `src/sim/shapes.ts` holds the five kinds of shape, `distanceToShape` and `directionAwayFromShape`. An island is a `blob`, and the land in a cell of the sea is a list of shapes that so far holds one. The circle, capsule, box and polygon are checked but nothing is made of them yet.
3. **Drawing from the traced coast.** Done, and moved ahead of the bay so that the bay can be seen the day it is made. `render/contour.ts` measures the distance to the shoreline on a grid and finds the outline where it passes a level. `render/draw/terrain.ts` takes the world a patch of 350 m at a time, traces each band of colour once, and keeps it. It no longer knows what land is made of. The bands are now so many metres from the shoreline, where they were parts of an island's radius, so a small island has less grass than it had.
4. **Adding and cutting.** Done. A `compound` is a shape made of shapes added and shapes cut, with the corners where they meet rounded by its `blend`. The home island is the first piece made by hand: about 1,300 m across, with a bay 500 m wide in its south shore, the home pier at the head of the bay, and two hooks of land narrowing its mouth to about 300 m. Pieces are a short list in `islands.ts`, looked at beside the generated islands, and no island is generated within 450 m of one. `firstPointWithin` finds a shore along a line, and places the pier, the creatures and the enemy ships. One thing learnt: a cut must cross the shore squarely and go well past it, or open water beside it measures as nearer land than it is.
5. **The obstacle questions, over buckets, for the ground.** Done. `components/footprint.ts` holds the layers, the buckets and the questions. A footprint says what it `blocks`; a storehouse stops `ground` and `shot`, a chest `ground`. People and creatures on foot are put back outside whatever they walk into, and so slide along it. The obstacles were at first gathered afresh at the start of every step; since change 9 they are gathered only when what stands has changed.
6. **Piers as obstacles.** Done. A harbour's kind has a footprint for its pier, which stops `water` and `carries` the `ground`. A footprint may lie `ahead` of where the thing stands, as a pier does of the point where it leaves the shore. `collideShip` asks the obstacle questions, and `onLand` and `nearLand` moved to `footprint.ts` and take the world. The harbours are still worked out and kept on the world, but only for their berths and for drawing. The end of a pier is now square to a ship, where it was round.
7. **Shot.** Done. `firstObstacleBetween` goes along a line as far as the nearest obstacle is off, and looks again, until it meets one or reaches the end. A bullet is spent at the wall, and a grenade comes down and goes off there. A cannonball is stopped the same way, but none can meet a building yet: a cannonball already stops as soon as it is over land, and everything that stops shot stands on land.
8. **Saving what changes in a chunk.** Done together with saving every entity worth keeping, and with seeds and named worlds.
9. **Rocks and trees as entities.** Done, and ahead of saving. `kinds/nature.ts` has the tree and the rock, each with a round footprint that stops `ground` and `shot`. `chunks.ts` puts them into the world a 256 m chunk at a time, when a player or a ship of theirs first comes within a chunk of it; what a chunk holds follows from where it is. A piece of land made by hand lists ground kept `clear`, and the home island keeps the town's ground clear. What stands (anything with a footprint) is sent to a client apart from what moves, and only when it changes. The obstacles are gathered again only when what stands has changed. The bushes that were painted on the land are gone, since they looked like trees and could be walked through. Not done here: generating islands from the new shapes, which is still one blob to a cell.
10. **Tools on foot.** Done. `components/resource.ts`: a tree is felled in three blows for 4 timber and a rock broken in five for 3 stone, by the same swing that fights. How much work one takes is its health. What it gives goes into the nearest store that serves the spot (a ship of a player's lying within 90 m, or a storehouse whose area covers it), and lies loose where it stood if there is none. It comes back where it stood after a set time, 240 s for a tree and 600 s for a rock, from a queue kept in the order they are due. The axe and the pickaxe are not items: everyone has them to hand, as everyone has the hammer, because a pack is sized for one weapon and no more. What a resource is made of is kept on its kind for when tools are carried.
11. **Walls** that a player places. Done. A `wall` is a building 4 m long and 1 m thick that costs 2 stone and stops `ground` and `shot`. A building kind may say it `turns`: it is then set out facing any way, off the whole-metre grid, and an end of it set down within a metre of an end of another is joined to it. With the hammer in hand, R turns the piece 15 degrees. A wall may meet another at its ends, and may not lie across one. Not done: gates, walls that can be broken down, and laying a run of wall in one drag.

## Open questions

- **Harvesting by a unit under orders.** Decided on 2026-12-11, and not built, since nothing that walks can yet be given orders: the unit harvests and puts what it gets into the nearest storage. If there is none within some distance, it harvests until what it carries is full, and then goes on to the next of its orders.
- **How hand-made pieces are written**: as TypeScript data like kinds, or drawn in an editor. TypeScript data so far.
- **Whether a client is sent the land or works it out.** Working it out from the seed is the plan; it stops being possible if land ever changes while the world runs.
- **Generated islands** are still one blob to a cell. Only the home island is made of several shapes.

Settled: a harvested thing comes back after a set time, kept in a queue in the order they are due (change 10).

What these changes cost and have not yet paid for is in `docs/costs.md`.
