import type { With } from '../../sim/entities.ts';
import { ITEMS } from '../../sim/items.ts';
import { TAU } from '../../sim/math.ts';
import { visible } from '../frame.ts';
import type { Frame } from '../frame.ts';

/** Pistol balls and the like: a dark speck with a short streak behind it. */
export function drawShots(f: Frame, shots: Iterable<With<'pos' | 'motion' | 'flight' | 'bullet'>>): void {
  const { ctx } = f;
  ctx.lineCap = 'round';
  for (const e of shots) {
    const s = { ...e.pos, ...e.motion, ...e.flight, item: e.bullet.item };
    if (ITEMS[s.item].weapon?.style === 'bow') {
      // An arrow: a pale shaft with a dark head, as long as it has had room to become.
      const v = Math.hypot(s.vx, s.vy) || 1;
      const len = Math.min(1.0, s.age * v + 0.3);
      ctx.strokeStyle = '#4a321c';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - (s.vx / v) * len, s.y - (s.vy / v) * len);
      ctx.stroke();
      ctx.fillStyle = '#3c4048';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.09, 0, TAU);
      ctx.fill();
      continue;
    }
    const pellet = (ITEMS[s.item].weapon?.projectile?.count ?? 1) > 1;
    // The streak never reaches back past where the shot was loosed.
    const tail = Math.min(0.03, s.age);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - s.vx * tail, s.y - s.vy * tail);
    ctx.stroke();
    ctx.fillStyle = '#14181c';
    ctx.beginPath();
    ctx.arc(s.x, s.y, pellet ? 0.08 : 0.13, 0, TAU);
    ctx.fill();
  }
}

/** Cannonballs in flight. */
export function drawBalls(f: Frame, balls: Iterable<With<'pos' | 'motion' | 'flight'>>): void {
  const { ctx } = f;
  ctx.lineCap = 'round';
  for (const e of balls) {
    const b = { ...e.pos, ...e.motion, ...e.flight };
    // Balls fly in an arc: bigger at the top of it.
    const height = Math.sin((Math.PI * b.age) / b.life);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.04, b.y - b.vy * 0.04);
    ctx.stroke();
    ctx.fillStyle = '#14181c';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 0.7 + 0.5 * height, 0, TAU);
    ctx.fill();
  }
}

const SHELL = '#3a3f45';
const SHELL_EDGE = '#14181c';
/** The copper band round a shell near its base. */
const SHELL_BAND = '#c07a3e';
/** The glow a shell trails, as "r, g, b": bright where it leaves the shell and gone at its tail. */
const TRACER = '255, 196, 110';
/** How long a shell is drawn, and how wide, in metres: larger than life, so that it can be seen from high up. */
const SHELL_LENGTH = 2.6;
const SHELL_WIDTH = 0.9;
/** How long the glow behind a shell is when it has flown far enough to leave all of it, in metres. */
const TRACER_LENGTH = 10;

/** Shells in flight: a flat base, straight sides and a pointed nose, turned the way it flies, with a short glow behind it. */
export function drawShells(f: Frame, shells: Iterable<With<'pos' | 'motion' | 'flight'>>): void {
  const { ctx } = f;
  for (const e of shells) {
    if (!visible(f, e.pos.x, e.pos.y, TRACER_LENGTH + SHELL_LENGTH)) continue;
    // The glow never reaches back past the gun it came from.
    const tail = Math.min(TRACER_LENGTH, e.flight.age * Math.hypot(e.motion.vx, e.motion.vy));
    // It flies in a flat arc: a little bigger at the top of it.
    const k = 1 + 0.25 * Math.sin((Math.PI * e.flight.age) / e.flight.life);
    const back = -SHELL_LENGTH / 2;
    const half = SHELL_WIDTH / 2;
    ctx.save();
    ctx.translate(e.pos.x, e.pos.y);
    ctx.rotate(Math.atan2(e.motion.vy, e.motion.vx));
    const glow = ctx.createLinearGradient(back - tail, 0, back, 0);
    glow.addColorStop(0, `rgba(${TRACER}, 0)`);
    glow.addColorStop(1, `rgba(${TRACER}, 0.8)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.moveTo(back - tail, 0);
    ctx.lineTo(back, -half * 0.8);
    ctx.lineTo(back, half * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.scale(k, k);
    ctx.fillStyle = SHELL;
    ctx.strokeStyle = SHELL_EDGE;
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(back, -half);
    ctx.lineTo(0, -half);
    ctx.quadraticCurveTo(SHELL_LENGTH * 0.35, -half * 0.9, SHELL_LENGTH / 2, 0);
    ctx.quadraticCurveTo(SHELL_LENGTH * 0.35, half * 0.9, 0, half);
    ctx.lineTo(back, half);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = SHELL_BAND;
    ctx.fillRect(back + 0.3, -half, 0.25, SHELL_WIDTH);
    ctx.restore();
  }
}

const TORPEDO = '#1c2228';
const TORPEDO_WAKE = 'rgba(235, 246, 250, 0.5)';
/** How long a torpedo is drawn, and how wide, in metres. */
const TORPEDO_LENGTH = 4;
const TORPEDO_WIDTH = 0.7;
/** How long the wake behind a torpedo is when it has run far enough to leave all of it, in metres. */
const TORPEDO_WAKE_LENGTH = 9;

/** Torpedoes in the water: a slim dark body pointing the way it runs, with a short pale wake behind it. */
export function drawTorpedoes(f: Frame, torpedoes: Iterable<With<'pos' | 'motion' | 'flight'>>): void {
  const { ctx } = f;
  for (const e of torpedoes) {
    if (!visible(f, e.pos.x, e.pos.y, TORPEDO_WAKE_LENGTH + TORPEDO_LENGTH)) continue;
    const v = Math.hypot(e.motion.vx, e.motion.vy) || 1;
    // The wake never reaches back past where it was launched, and is never ahead of it.
    const wake = Math.max(0, Math.min(TORPEDO_WAKE_LENGTH, e.flight.age * v));
    ctx.save();
    ctx.translate(e.pos.x, e.pos.y);
    ctx.rotate(Math.atan2(e.motion.vy, e.motion.vx));
    // The wake: widest at its tail, and a point where it leaves the torpedo.
    ctx.fillStyle = TORPEDO_WAKE;
    ctx.beginPath();
    ctx.moveTo(-TORPEDO_LENGTH / 2, 0);
    ctx.lineTo(-TORPEDO_LENGTH / 2 - wake, TORPEDO_WIDTH * 0.9);
    ctx.lineTo(-TORPEDO_LENGTH / 2 - wake, -TORPEDO_WIDTH * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = TORPEDO;
    ctx.beginPath();
    ctx.ellipse(0, 0, TORPEDO_LENGTH / 2, TORPEDO_WIDTH / 2, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

const GRENADE = '#2c3036';
const FUSE = '#ffb347';
/** How high a grenade is lobbed at the top of its flight, in metres, for how far to draw it from its shadow. */
const LOB = 2.5;

/** Grenades in the air: a small dark ball with a lit fuse, lobbed over its own shadow on the ground. */
export function drawGrenades(f: Frame, grenades: Iterable<With<'pos' | 'flight'>>): void {
  const { ctx } = f;
  for (const e of grenades) {
    const g = { id: e.id, ...e.pos, ...e.flight };
    if (!visible(f, g.x, g.y, LOB + 1)) continue;
    // It rises and falls: bigger, and further from its shadow, at the top.
    const height = Math.sin((Math.PI * g.age) / g.life);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, 0.3, 0.2, 0, 0, TAU);
    ctx.fill();
    const y = g.y - height * LOB;
    const r = 0.28 + 0.14 * height;
    ctx.fillStyle = GRENADE;
    ctx.beginPath();
    ctx.arc(g.x, y, r, 0, TAU);
    ctx.fill();
    // The fuse sputters.
    ctx.fillStyle = FUSE;
    ctx.beginPath();
    ctx.arc(g.x + r * 0.7, y - r * 0.7, 0.08 + 0.05 * Math.sin(f.t * 40 + g.id), 0, TAU);
    ctx.fill();
  }
}
