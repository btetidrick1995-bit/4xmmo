import * as THREE from 'three';

// Everything thrown about by a hit: broken pieces that fall, float a while and sink, and puffs
// of smoke, fire and spray. All of it is for show and takes care of itself.

interface Bit {
  thing: THREE.Object3D;
  speed: THREE.Vector3;
  /** How fast it tumbles, in radians a second about each axis. */
  spin: THREE.Vector3;
  /** Seconds it floats once it is in the water, before it goes down. */
  floats: number;
  wet: boolean;
  /** A mast coming down: it turns about its foot this way before it drops. */
  falling?: { axis: THREE.Vector3; angle: number; rate: number };
}

interface Puff {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  speed: THREE.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  alpha: number;
}

const BALL = new THREE.IcosahedronGeometry(1, 0);
const CHIP = new THREE.BoxGeometry(1, 1, 1);
const GRAVITY = 9.8;
const MOST_BITS = 260;
const MOST_PUFFS = 320;
const spread = (n: number) => (Math.random() - 0.5) * 2 * n;

export class Bits {
  private bits: Bit[] = [];
  private puffs: Puff[] = [];

  constructor(private scene: THREE.Scene) {}

  /** Let something go from what it was part of, keeping it where it is in the world, and throw it. */
  throwOff(thing: THREE.Object3D, speed: THREE.Vector3, floats: number, tumble = 2): void {
    this.scene.attach(thing);
    this.bits.push({ thing, speed, spin: new THREE.Vector3(spread(tumble), spread(tumble), spread(tumble)), floats, wet: false });
    if (this.bits.length > MOST_BITS) this.scene.remove(this.bits.shift()!.thing);
  }

  /** Bring a mast down over the side: `axis` is the line it turns about. */
  topple(mast: THREE.Object3D, axis: THREE.Vector3): void {
    this.throwOff(mast, new THREE.Vector3(), 9, 0);
    this.bits[this.bits.length - 1].falling = { axis, angle: 0, rate: 0.12 };
  }

  /** A splinter or a scrap of plate flung from a place. */
  chip(at: THREE.Vector3, material: THREE.Material, size: number, away: THREE.Vector3, floats: number): void {
    const m = new THREE.Mesh(CHIP, material);
    m.scale.set(size * (0.8 + Math.random()), size * 0.22, size * (0.3 + Math.random() * 0.5));
    m.position.copy(at);
    m.rotation.set(spread(3), spread(3), spread(3));
    m.castShadow = true;
    this.throwOff(m, away.clone().multiplyScalar(4 + Math.random() * 8).add(new THREE.Vector3(spread(4), 3 + Math.random() * 7, spread(4))), floats, 7);
  }

  puff(at: THREE.Vector3, colour: THREE.ColorRepresentation, from: number, to: number, life: number, speed: THREE.Vector3, alpha = 0.9): void {
    if (this.puffs.length >= MOST_PUFFS) return;
    const mesh = new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false, opacity: alpha }));
    mesh.position.copy(at);
    mesh.rotation.set(spread(3), spread(3), spread(3));
    mesh.scale.setScalar(from);
    this.scene.add(mesh);
    this.puffs.push({ mesh, speed, age: 0, life, from, to, alpha });
  }

  /** A gun going off: a flash, and smoke rolling away from the muzzle. */
  muzzle(at: THREE.Vector3, way: THREE.Vector3): void {
    this.puff(at, '#ffd27a', 0.8, 1.7, 0.12, way.clone().multiplyScalar(6));
    for (let i = 0; i < 4; i++) this.puff(at, '#d9d5ca', 0.5, 2.2 + Math.random(), 1.6 + Math.random(), way.clone().multiplyScalar(3 + i * 3).add(new THREE.Vector3(spread(1), 0.8, spread(1))), 0.6);
  }

  /** A round striking home. */
  strike(at: THREE.Vector3, away: THREE.Vector3, size: number): void {
    this.puff(at, '#ffe0a0', size * 0.6, size * 1.5, 0.14, new THREE.Vector3());
    for (let i = 0; i < 4; i++) this.puff(at, i < 2 ? '#e8792e' : '#4a4441', size * 0.35, size * (0.8 + Math.random() * 0.6), i < 2 ? 0.4 : 1.8, away.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3(spread(1.5), 2, spread(1.5))), 0.8);
  }

  splash(x: number, z: number, size: number): void {
    for (let i = 0; i < 6; i++) this.puff(new THREE.Vector3(x + spread(size * 0.3), 0.1, z + spread(size * 0.3)), '#e6eeea', size * 0.25, size * 0.45, 0.6 + Math.random() * 0.4, new THREE.Vector3(spread(1.5), size * (2 + Math.random() * 2.5), spread(1.5)), 0.85);
  }

  step(dt: number): void {
    this.bits = this.bits.filter((b) => {
      const { thing, speed } = b;
      if (b.falling) {
        // Slow to start, and faster as it goes, as a tree falls.
        const f = b.falling;
        f.rate += Math.sin(f.angle + 0.08) * 2.2 * dt;
        f.angle += f.rate * dt;
        thing.rotateOnWorldAxis(f.axis, f.rate * dt);
        if (f.angle > 1.5) b.falling = undefined;
        return true;
      }
      if (!b.wet) {
        speed.y -= GRAVITY * dt;
        thing.position.addScaledVector(speed, dt);
        thing.rotation.x += b.spin.x * dt;
        thing.rotation.y += b.spin.y * dt;
        thing.rotation.z += b.spin.z * dt;
        if (thing.position.y < 0) {
          b.wet = true;
          thing.position.y = 0;
          const size = new THREE.Box3().setFromObject(thing).getSize(new THREE.Vector3()).length();
          if (size > 1) this.splash(thing.position.x, thing.position.z, Math.min(3, size * 0.5));
        }
        return true;
      }
      b.floats -= dt;
      if (b.floats < 0) thing.position.y -= 0.9 * dt;
      if (thing.position.y > -6) return true;
      this.scene.remove(thing);
      return false;
    });
    this.puffs = this.puffs.filter((p) => {
      p.age += dt;
      const f = p.age / p.life;
      if (f >= 1) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        return false;
      }
      p.speed.multiplyScalar(1 - 1.4 * dt);
      p.mesh.position.addScaledVector(p.speed, dt);
      p.mesh.scale.setScalar(p.from + (p.to - p.from) * Math.sqrt(f));
      p.mesh.material.opacity = p.alpha * (1 - f);
      return true;
    });
  }

  clear(): void {
    for (const b of this.bits) this.scene.remove(b.thing);
    for (const p of this.puffs) this.scene.remove(p.mesh);
    this.bits = [];
    this.puffs = [];
  }
}
