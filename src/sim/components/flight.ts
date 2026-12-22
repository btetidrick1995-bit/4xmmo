// Flight: something loosed or thrown, on its way through the air. It has a position and a
// motion as well, and what it does to what it meets, or where it comes down, is for other
// components to say (see cannonball.ts).
//
// How high it is follows from how it set out and how long ago that was, so nothing has to keep
// it up to date, and a client can work it out for itself.

export interface Flight {
  /** Seconds in the air so far. */
  age: number;
  /** Seconds the whole flight lasts. */
  life: number;
  /** Its way up and down again. Left out for what keeps to one level, as a torpedo or a bullet does. */
  arc?: Arc;
}

/** What is needed to say how high something thrown is at any moment. */
export interface Arc {
  /** The height it set out from, in metres above the sea. */
  from: number;
  /** How fast it was going up as it set out, in metres a second. */
  up: number;
}

const GRAVITY = 9.8; // m/s^2

/** The arc of something that sets out from this height and comes down to the sea after `life` seconds. */
export function arcDown(from: number, life: number): Arc {
  return { from, up: (GRAVITY * life) / 2 - from / life };
}

/** How high something is after so long in the air, in metres above the sea, or 0 if it has no arc. */
export function heightOf(flight: Flight, age = flight.age): number {
  const { arc } = flight;
  return arc ? arc.from + arc.up * age - (GRAVITY * age * age) / 2 : 0;
}

/** It has been in the air this much longer. */
export function older(flight: Flight, dt: number): void {
  flight.age += dt;
}

/** Has its time in the air run out? */
export function spent(flight: Flight): boolean {
  return flight.age >= flight.life;
}

/** It is brought down now, wherever it has got to. */
export function end(flight: Flight): void {
  flight.age = flight.life;
}
