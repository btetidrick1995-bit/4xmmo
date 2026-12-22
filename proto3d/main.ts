import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { distanceToNearestShoreline } from '../src/sim/islands.ts';
import { blobRadius } from '../src/sim/shapes.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { Battle } from './battle.ts';
import type { Afloat } from './battle.ts';
import { buildIsland, islandsNear } from './land.ts';
import { GLOW } from '../src/render3d/parts.ts';
import { Sea, Wake } from '../src/render3d/sea.ts';
import { buildShip } from '../src/render3d/ships.ts';
import type { ShipId } from '../src/render3d/ships.ts';
import { lightAt, Sky } from '../src/render3d/sky.ts';

// A look test, and nothing else: the game's ships and islands in 3D, with no server and no
// rules. It is served at /proto3d/ and the game does not know of it.
// ?ship=brig&hour=19&round=30&above=15&far=80 starts it a given way, for taking pictures:
// `round` is degrees round from her stern, `above` degrees up from the water, `far` in metres.

const params = new URLSearchParams(location.search);
const number = (name: string, or: number) => (params.has(name) ? Number(params.get(name)) : or);

/** How thick the haze is: what is 1 / HAZE metres off is about two thirds hidden. */
const HAZE = 0.00105;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const fog = new THREE.FogExp2('#ffffff', HAZE);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 7000);

// Where it is set: beside the generated island that has the most others about it.
const home = islandsNear(0, 0, 5000).map((isl) => ({ isl, others: islandsNear(isl.x, isl.y, 1300).length })).sort((a, b) => b.others - a.others)[0].isl;
/** The side of the island the ships lie off, as a direction from its middle: whichever has the clearest water. */
const off = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2).map((a) => {
  const r = blobRadius(home, a) + 220;
  return { a, clear: distanceToNearestShoreline(home.x + Math.cos(a) * r, home.y + Math.sin(a) * r) };
}).sort((a, b) => b.clear - a.clear)[0].a;
const beams: THREE.Object3D[] = [];
for (const isl of islandsNear(home.x, home.y, 2600)) {
  const { group, beam } = buildIsland(isl, isl === home ? off + 0.35 : undefined);
  scene.add(group);
  if (beam) beams.push(beam);
}

const sky = new Sky();
const sea = new Sea(home.x, home.y);
scene.add(sky.group, sea.mesh);
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, near: 10, far: 700 });
sun.shadow.normalBias = 0.4;
const soft = new THREE.HemisphereLight();
scene.add(sun, sun.target, soft);

// The ships: one of each, lying off the island. The one chosen is sailed, and the camera follows her.
const along = { x: -Math.sin(off), z: Math.cos(off) };
const out = { x: Math.cos(off), z: Math.sin(off) };
const LINE: [ShipId, number, number, number][] = [['destroyer', 0, 90, 0], ['galleon', 120, 62, -0.25], ['brig', 95, 150, 0.35], ['reaver', 185, 100, 0.15], ['sloop', 30, 175, 0.5], ['cutter', 160, 185, -0.4]];
const fleet: Afloat[] = LINE.map(([id, side, from, turn]) => {
  const r = blobRadius(home, off) + from;
  const ship: Afloat = { id, group: buildShip(id), hp: SHIPS[id].health.max, heel: 0, sinking: 0, x: home.x + out.x * r + along.x * side, z: home.y + out.z * r + along.z * side, heading: Math.atan2(along.z, along.x) + turn, speed: 0, wake: new Wake() };
  scene.add(ship.group, ship.wake.mesh);
  return ship;
});
const battle = new Battle(scene, fleet);
let mine = fleet.find((s) => s.id === params.get('ship')) ?? fleet[0];
/** The ship the camera goes about: the one that is sailed, or the one she last fired at. */
let watched = mine;
let target: Afloat | null = null;
const lantern = new THREE.PointLight('#ffc873', 0, 90, 1.4);
scene.add(lantern);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.enablePan = false;
orbit.minDistance = 14;
orbit.maxDistance = 420;
// From just above the water to straight overhead.
orbit.minPolarAngle = 0.02;
orbit.maxPolarAngle = Math.PI / 2 - 0.03;

/** Set the camera about the ship that is watched: degrees round from her stern, degrees above the water, and metres off. */
function lookFrom(round: number, above: number, far: number): void {
  const a = watched.heading + Math.PI + THREE.MathUtils.degToRad(round);
  const e = THREE.MathUtils.degToRad(above);
  orbit.target.set(watched.x, SHIPS[watched.id].hull.beam * 0.75 + 2, watched.z);
  camera.position.copy(orbit.target).add(new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(far));
}

const buttons = document.getElementById('ships')!;
function choose(ship: Afloat): void {
  mine = watched = ship;
  lookFrom(number('round', 28), number('above', 9), number('far', 32 + SHIPS[ship.id].hull.length * 1.15));
  for (const b of Array.from(buttons.children)) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === ship.id));
}
for (const ship of fleet) {
  const b = document.createElement('button');
  b.textContent = SHIPS[ship.id].name;
  b.dataset.id = ship.id;
  b.onclick = () => { choose(ship); b.blur(); };
  buttons.append(b);
}
choose(mine);

const slider = document.getElementById('hour') as HTMLInputElement;
const run = document.getElementById('run') as HTMLInputElement;
const clock = document.getElementById('clock')!;
slider.value = String(number('hour', 10.5));

const news = document.getElementById('news')!;
// A press that does not move is a click, and fires; one that moves turns the camera.
let pressed = { x: 0, y: 0 };
const pointer = new THREE.Raycaster();
renderer.domElement.addEventListener('pointerdown', (e) => (pressed = { x: e.clientX, y: e.clientY }));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 5) return;
  pointer.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  // At the part of the ship under the mouse, or at the water if there is none.
  const on = pointer.intersectObjects(fleet.filter((s) => s !== mine).map((s) => s.group), true)[0];
  const at = on?.point ?? pointer.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  if (on) target = fleet.find((s) => { let o: THREE.Object3D | null = on.object; while (o && o !== s.group) o = o.parent; return o !== null; }) ?? target;
  if (at) news.textContent = battle.order(mine, at);
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyV' && target && target !== mine) {
    watched = watched === mine ? target : mine;
    const far = 20 + SHIPS[watched.id].hull.length;
    if (watched === mine) return lookFrom(28, 9, 32 + SHIPS[mine.id].hull.length * 1.15);
    // From the side she is being fired at, a little off the line of fire.
    const toward = Math.atan2(mine.z - watched.z, mine.x - watched.x);
    lookFrom(THREE.MathUtils.radToDeg(toward - watched.heading - Math.PI) + 25, 14, far);
  }
  if (e.code === 'KeyR') { battle.repair(); news.textContent = 'Every ship is whole again'; }
});

const held = new Set<string>();
addEventListener('keydown', (e) => held.add(e.code));
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
const key = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0);

function fit(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

/** Sail the chosen ship by the keys, and have every other lose way. Land stops her. */
function sail(s: Afloat, dt: number): void {
  const row = SHIPS[s.id].sails;
  const helm = s === mine ? key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') : 0;
  const want = s === mine && s.hp > 0 ? key('KeyW', 'ArrowUp') * row.speed * 10 - key('KeyS', 'ArrowDown') * 3 : 0;
  s.speed += THREE.MathUtils.clamp(want - s.speed, -2.5 * dt, 2.5 * dt);
  s.heading += helm * row.turn * 0.3 * dt * Math.min(1, 0.3 + Math.abs(s.speed) / 5);
  const x = s.x + Math.cos(s.heading) * s.speed * dt;
  const z = s.z + Math.sin(s.heading) * s.speed * dt;
  const bow = SHIPS[s.id].hull.length * 0.45 * Math.sign(s.speed);
  if (distanceToNearestShoreline(x + Math.cos(s.heading) * bow, z + Math.sin(s.heading) * bow) < 3) s.speed = 0;
  else [s.x, s.z] = [x, z];
}

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (run.checked) slider.value = String((Number(slider.value) + dt * 0.4) % 24);
  const hour = Number(slider.value);
  clock.textContent = `${String(Math.floor(hour % 24)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
  const light = lightAt(hour);

  const was = { x: watched.x, z: watched.z };
  const told = battle.step(dt);
  if (told) news.textContent = told;
  for (const s of fleet) {
    sail(s, dt);
    const { length, beam } = SHIPS[s.id].hull;
    // She lifts and rolls a little, a small ship more than a big one. It is only for show.
    const lively = 14 / length;
    const p = s.x * 0.05;
    s.group.position.set(s.x, Math.sin(t * 0.9 + p) * 0.18 - s.sinking ** 2 * 0.085, s.z);
    s.group.rotation.set(Math.sin(t * 0.75 + p) * 0.03 * lively + s.heel * (1 + s.sinking * 0.22), -s.heading, Math.sin(t * 0.6 + p * 2) * 0.018 * lively + s.sinking * 0.022, 'YXZ');
    const [dx, dz] = [Math.cos(s.heading), Math.sin(s.heading)];
    s.wake.update(s.x - dx * length * 0.42, s.z - dz * length * 0.42, dx, dz, beam / 2, Math.abs(s.speed), light.cloud);
  }
  // The camera keeps its place about the ship it watches as she goes.
  const moved = new THREE.Vector3(watched.x - was.x, 0, watched.z - was.z);
  camera.position.add(moved);
  orbit.target.add(moved);
  orbit.update();

  fog.color.copy(light.low);
  sun.color.copy(light.sun);
  sun.intensity = light.strong;
  sun.target.position.set(mine.x, 0, mine.z);
  sun.position.copy(sun.target.position).addScaledVector(light.toward, 350);
  soft.color.copy(light.top).lerp(new THREE.Color('#ffffff'), 0.45);
  soft.groundColor.copy(light.low).multiplyScalar(0.6);
  soft.intensity = light.soft * 1.35;
  GLOW.emissiveIntensity = light.night * 1.4;
  lantern.intensity = light.night * 160;
  lantern.position.set(mine.x - Math.cos(mine.heading) * 3, 13, mine.z - Math.sin(mine.heading) * 3);
  for (const b of beams) {
    b.rotation.y = t * 0.5;
    ((b.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = light.night * 0.16;
  }
  sky.update(camera, light, t);
  sea.update(camera, light, HAZE, t);
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
