import * as THREE from 'three';
import type { Mount } from '../src/sim/components/guns.ts';
import { AMMO, GUNS } from '../src/sim/kinds/guns.ts';
import type { GunDef } from '../src/sim/kinds/guns.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { Bits } from './bits.ts';
import { paint } from '../src/render3d/parts.ts';
import type { Wake } from '../src/render3d/sea.ts';
import { buildShip } from '../src/render3d/ships.ts';
import type { ShipId } from '../src/render3d/ships.ts';

// Firing, and what a hit breaks. A round is followed through the air and tried against the very
// shapes the ships are drawn with, so what it strikes is what breaks:
//
//   her hull    panels near the hit are knocked out, and the dark inside shows
//   a sail      a hole is torn and the round flies on
//   a mast      it comes down over the side, with its sails
//   the rest    a gun, a funnel, a boat, the bridge: it is broken off, and what stood on it falls
//
// What a hit takes off her, how much she can take, and how fast and how often guns fire are the
// game's own numbers. When she has none left she sinks.

export interface Afloat {
  id: ShipId;
  group: THREE.Group;
  x: number;
  z: number;
  heading: number;
  speed: number;
  wake: Wake;
  hp: number;
  /** How far she leans from the holes in her, in radians: more than nothing to starboard. */
  heel: number;
  /** Seconds since she began to go down, or 0. */
  sinking: number;
}

interface Round {
  from: Afloat;
  mesh: THREE.Mesh;
  speed: THREE.Vector3;
  damage: number;
  /** How wide a hole it makes, in metres from the middle. */
  hole: number;
}

const GRAVITY = 9.8;
/** How fast any gun is swung to its aim here, in radians a second. */
const SWING = 2.2;
/** How many hits near its foot bring a mast down. One on the mast itself is enough. */
const MAST_HITS = 3;
const ROUND = new THREE.IcosahedronGeometry(1, 1);
const steel = (id: ShipId) => id === 'destroyer';
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What a hull or a sail lost to a hit: where each panel was, in its own frame, and its colour. */
type Lost = { at: THREE.Vector3; colour: THREE.Color }[];

/** Knock out the faces of a mesh near a point in its own frame, raggedly, and scorch those round the edge. */
function punch(mesh: THREE.Mesh, at: THREE.Vector3, radius: number): Lost {
  const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const c = mesh.geometry.attributes.color as THREE.BufferAttribute;
  const lost: Lost = [];
  // Faces come in pairs, each pair a panel.
  for (let i = 0; i + 5 < p.count; i += 6) {
    // The first and third corners of the first face are opposite corners of the panel.
    const mid = new THREE.Vector3((p.getX(i) + p.getX(i + 2)) / 2, (p.getY(i) + p.getY(i + 2)) / 2, (p.getZ(i) + p.getZ(i + 2)) / 2);
    const d = mid.distanceTo(at);
    if (d > radius * 1.9) continue;
    // Already gone.
    if (p.getX(i) === p.getX(i + 1) && p.getY(i) === p.getY(i + 1) && p.getZ(i) === p.getZ(i + 1)) continue;
    if (d < radius * (0.75 + Math.random() * 0.5)) {
      lost.push({ at: mid, colour: new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)) });
      for (let k = 0; k < 6; k++) p.setXYZ(i + k, mid.x, mid.y, mid.z);
    } else {
      const dim = 0.35 + 0.4 * Math.random();
      for (let k = 0; k < 6; k++) c.setXYZ(i + k, c.getX(i + k) * dim, c.getY(i + k) * dim, c.getZ(i + k) * dim);
    }
  }
  p.needsUpdate = c.needsUpdate = true;
  return lost;
}

export class Battle {
  private rounds: Round[] = [];
  private bits: Bits;
  /** Seconds each gun has left to load, and what each has been told to fire at, by its group. */
  private loading = new Map<THREE.Object3D, number>();
  private aims = new Map<THREE.Object3D, { ship: Afloat; at: THREE.Vector3; wait: number }>();
  /** Places on ships that go on smoking, in the ship's own frame. */
  private fires: { ship: Afloat; at: THREE.Vector3; left: number }[] = [];
  private ray = new THREE.Raycaster();
  private news = '';

  constructor(private scene: THREE.Scene, private fleet: Afloat[]) {
    this.bits = new Bits(scene);
    for (const s of fleet) this.measure(s);
  }

  /** Note the box each part of a new ship fills, in her own frame, so that it is known what stands on what. */
  private measure(s: Afloat): void {
    for (const part of s.group.children) part.userData.box = new THREE.Box3().setFromObject(part);
  }

  /** Make every ship whole again, where she is. */
  repair(): void {
    this.bits.clear();
    for (const r of this.rounds) this.scene.remove(r.mesh);
    this.rounds = [];
    this.fires = [];
    this.loading.clear();
    this.aims.clear();
    for (const s of this.fleet) {
      this.scene.remove(s.group);
      s.group = buildShip(s.id);
      this.measure(s);
      this.scene.add(s.group);
      Object.assign(s, { hp: SHIPS[s.id].health.max, heel: 0, sinking: 0 });
    }
  }

  /** Fire every loaded gun of a ship that can be swung to bear on a point. Says what came of it. */
  order(ship: Afloat, at: THREE.Vector3): string {
    if (ship.hp <= 0) return 'She is sinking';
    const guns = ship.group.children.filter((g) => g.userData.mount && (g.userData.mount as Mount).type !== 'tube');
    const bearing = guns.filter((g) => Math.abs(this.off(ship, g, at)) <= (g.userData.mount as Mount).arc);
    const ready = bearing.filter((g) => !this.loading.has(g) && !this.aims.has(g));
    ready.sort((a, b) => b.position.x - a.position.x).forEach((g, i) => this.aims.set(g, { ship, at: at.clone(), wait: i * 0.09 }));
    if (ready.length) return `Firing ${ready.length} ${ready.length === 1 ? 'gun' : 'guns'}`;
    return !guns.length ? 'She has no guns left' : bearing.length ? 'Still loading' : 'No gun bears on that. Turn her side to it.';
  }

  /** How far a point is round from the way a gun's mount faces, in radians. */
  private off(ship: Afloat, gun: THREE.Object3D, at: THREE.Vector3): number {
    const p = gun.getWorldPosition(new THREE.Vector3());
    return wrap(Math.atan2(at.z - p.z, at.x - p.x) - ship.heading - (gun.userData.mount as Mount).face);
  }

  /** One frame of it all. Returns something to tell the player, or nothing. */
  step(dt: number): string {
    this.news = '';
    for (const [gun, left] of this.loading) left <= dt ? this.loading.delete(gun) : this.loading.set(gun, left - dt);
    for (const [gun, aim] of this.aims) this.lay(gun, aim, dt);
    this.rounds = this.rounds.filter((r) => this.fly(r, dt));
    for (const f of this.fires) {
      f.left -= dt;
      if (f.ship.sinking < 7 && Math.random() < dt * 5) this.bits.puff(f.ship.group.localToWorld(f.at.clone()), Math.random() < 0.3 ? '#d9692b' : '#3d3937', 0.4, 1.8, 2.4, new THREE.Vector3(0.6, 2.6, 0.3), 0.55);
    }
    this.fires = this.fires.filter((f) => f.left > 0);
    for (const s of this.fleet) if (s.hp <= 0) s.sinking += dt;
    this.bits.step(dt);
    return this.news;
  }

  /** Swing a gun toward its aim, and let it off once it is there. */
  private lay(gun: THREE.Object3D, aim: { ship: Afloat; at: THREE.Vector3; wait: number }, dt: number): void {
    const m = gun.userData.mount as Mount;
    // Shot away before it could fire.
    if (gun.parent !== aim.ship.group) return void this.aims.delete(gun);
    const want = -m.face - THREE.MathUtils.clamp(this.off(aim.ship, gun, aim.at), -m.arc, m.arc);
    const turn = THREE.MathUtils.clamp(want - gun.rotation.y, -SWING * dt, SWING * dt);
    gun.rotation.y += turn;
    aim.wait -= dt;
    if (aim.wait > 0 || Math.abs(want - gun.rotation.y) > 0.01) return;
    this.aims.delete(gun);
    const row: GunDef = GUNS[m.standard!];
    this.loading.set(gun, row.reload);

    const mouth = gun.localToWorld(new THREE.Vector3(row.length + 1, row.type === 'turret' ? 1.3 : 0.65, 0));
    const to = aim.at.clone().sub(mouth);
    const flight = to.length() / row.speed;
    // Straight at the aim, raised by as much as it will fall on the way, and straying a little.
    const speed = to.divideScalar(flight);
    speed.y += 0.5 * GRAVITY * flight;
    const stray = row.spread * row.speed * 0.6;
    speed.add(new THREE.Vector3((Math.random() - 0.5) * 2 * stray, (Math.random() - 0.5) * stray, (Math.random() - 0.5) * 2 * stray));
    const shell = row.shot === 'shell';
    const mesh = new THREE.Mesh(ROUND, paint(shell ? '#5a4634' : '#1c1f22'));
    mesh.scale.set(shell ? 0.75 : 0.32, 0.32, 0.32);
    mesh.position.copy(mouth);
    this.scene.add(mesh);
    const ammo = AMMO[row.shot];
    const damage = ('cannonball' in ammo ? ammo.cannonball.damage : ammo.torpedo.damage) * row.power;
    // A harder hit makes a wider hole: about a metre for a light cannonball and two for a shell.
    this.rounds.push({ from: aim.ship, mesh, speed, damage, hole: 0.45 * Math.sqrt(damage) });
    this.bits.muzzle(mouth, speed.clone().normalize());
  }

  /** Move a round on, and see what it meets on the way. False once it is spent. */
  private fly(r: Round, dt: number): boolean {
    const at = r.mesh.position;
    r.speed.y -= GRAVITY * dt;
    const way = r.speed.clone().normalize();
    const far = r.speed.length() * dt;
    this.ray.set(at, way);
    this.ray.far = far;
    for (const s of this.fleet) {
      if (s === r.from || Math.hypot(s.x - at.x, s.z - at.z) > SHIPS[s.id].hull.length + far) continue;
      for (const hit of this.ray.intersectObject(s.group, true)) {
        // Through a sail, and on.
        if (hit.object.userData.sail) {
          punch(hit.object as THREE.Mesh, hit.object.worldToLocal(hit.point.clone()), 0.9);
          continue;
        }
        this.strike(s, hit, way, r);
        this.scene.remove(r.mesh);
        return false;
      }
    }
    at.addScaledVector(r.speed, dt);
    r.mesh.lookAt(at.clone().add(r.speed));
    r.mesh.rotateY(Math.PI / 2);
    if (at.y > 0) return true;
    this.bits.splash(at.x, at.z, 1.6);
    this.scene.remove(r.mesh);
    return false;
  }

  /** A round has met something solid on a ship. */
  private strike(s: Afloat, hit: THREE.Intersection, way: THREE.Vector3, r: Round): void {
    // The part of her it met: whatever hangs straight from the ship.
    let part = hit.object;
    while (part.parent && part.parent !== s.group) part = part.parent;
    const here = s.group.worldToLocal(hit.point.clone());
    const back = way.clone().negate();
    this.bits.strike(hit.point, back, r.hole);

    if (part.userData.hull) {
      const skin = part as THREE.Mesh;
      const lost = punch(skin, skin.worldToLocal(hit.point.clone()), r.hole);
      for (const l of lost.slice(0, 14)) this.bits.chip(skin.localToWorld(l.at.clone()), paint(`#${l.colour.getHexString()}`), 0.8, back, steel(s.id) ? 0 : 5 + Math.random() * 6);
      if (this.fires.length < 24) this.fires.push({ ship: s, at: here, left: 12 + Math.random() * 14 });
      // She leans toward the side that is holed.
      s.heel = THREE.MathUtils.clamp(s.heel + Math.sign(here.z) * r.damage * 0.0009, -0.16, 0.16);
      // A hit about the foot of a mast weakens it.
      for (const mast of [...s.group.children]) {
        if (!mast.userData.mast || Math.abs(mast.position.x - here.x) > 2.2) continue;
        mast.userData.hits = (mast.userData.hits ?? 0) + 1;
        if (mast.userData.hits >= MAST_HITS) this.fell(s, mast, way);
      }
    } else if (part.userData.mast) this.fell(s, part, way);
    else this.batter(s, part, way);

    if (s.hp <= 0) return;
    s.hp = Math.max(0, s.hp - r.damage);
    const name = SHIPS[s.id].name;
    this.news = s.hp > 0 ? `${name}: ${Math.round(s.hp)} of ${SHIPS[s.id].health.max} left` : `The ${name.toLowerCase()} is going down`;
  }

  /** A mast comes down, away from where the round came from. */
  private fell(s: Afloat, mast: THREE.Object3D, way: THREE.Vector3): void {
    // It falls to whichever side the round was going, so it turns about a line along the ship.
    const ahead = new THREE.Vector3(Math.cos(s.heading), 0, Math.sin(s.heading));
    const side = Math.sign(way.dot(new THREE.Vector3(-ahead.z, 0, ahead.x))) || 1;
    this.bits.topple(mast, ahead.multiplyScalar(side));
  }

  /** Something standing on her is hit. A small thing goes at once; a big one takes a few hits, and then breaks up. */
  private batter(s: Afloat, part: THREE.Object3D, way: THREE.Vector3): void {
    const box = part.userData.box as THREE.Box3;
    const size = box.getSize(new THREE.Vector3());
    const bulk = size.x * size.y * size.z;
    const material = part instanceof THREE.Mesh ? (part.material as THREE.Material) : paint('#5f4128');
    const mid = s.group.localToWorld(box.getCenter(new THREE.Vector3()));
    part.userData.hits = (part.userData.hits ?? 0) + 1;
    const gone = part.userData.hits >= THREE.MathUtils.clamp(Math.ceil(bulk / 18), 1, 3);
    const floats = steel(s.id) ? 0 : 6;
    for (let i = 0; i < (gone ? 12 : 5); i++) {
      const from = mid.clone().add(new THREE.Vector3((Math.random() - 0.5) * size.x, (Math.random() - 0.5) * size.y, (Math.random() - 0.5) * Math.min(size.x, size.z)));
      this.bits.chip(from, material, Math.min(1.6, 0.4 + Math.cbrt(bulk) * 0.25), way, floats);
    }
    if (!gone) return;
    // A gun or a boat is flung off whole; anything bigger has gone to pieces.
    if (bulk < 14) this.bits.throwOff(part, way.clone().multiplyScalar(5).add(new THREE.Vector3(0, 7, 0)), floats, 3);
    else s.group.remove(part);
    this.dropAbove(s, box, way);
  }

  /** Whatever stood on something that has gone falls after it. */
  private dropAbove(s: Afloat, gone: THREE.Box3, way: THREE.Vector3): void {
    for (const part of [...s.group.children]) {
      const box = part.userData.box as THREE.Box3;
      if (part.parent !== s.group || part.userData.hull || part.userData.mast) continue;
      const over = box.min.x < gone.max.x && box.max.x > gone.min.x && box.min.z < gone.max.z && box.max.z > gone.min.z;
      if (!over || box.min.y < gone.min.y + 0.3 || box.min.y > gone.max.y + 0.4) continue;
      this.bits.throwOff(part, way.clone().multiplyScalar(2 + Math.random() * 2).add(new THREE.Vector3(0, 2, 0)), steel(s.id) ? 0 : 6, 1);
      this.dropAbove(s, box, way);
    }
  }
}
