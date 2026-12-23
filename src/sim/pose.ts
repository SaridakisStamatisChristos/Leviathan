import { clamp, dcos, dsin, hashString, lerp, PI, smooth, TAU } from './dmath.ts';
import type { Genome } from './genome.ts';

/**
 * The beast's motion is a pure function of (genome, time, strikes). Nothing the climber does
 * changes it, so ghosts, replays and certificates all see the same animal at the same second.
 */
export const NODES = 129;
export type EventKind = 'calm' | 'shake' | 'roll' | 'dive' | 'roar';
export interface BeastEvent { kind: EventKind; start: number; end: number; sign: number }
export const TELEGRAPH = 2.4;
const LENGTHS: Record<EventKind, number> = { calm: 0, shake: 3.4, roll: 13, dive: 11, roar: 4 };

export function eventAt(g: Genome, i: number): BeastEvent {
  const h = hashString('event' + i, g.seed), k = (h & 1023) / 1024, j = ((h >>> 10) & 1023) / 1024;
  const calm = 0.2 - 0.14 * g.temper;
  let kind: EventKind;
  if (k < calm) kind = 'calm';
  else {
    const q = (k - calm) / (1 - calm);
    kind = q < 0.4 ? 'shake' : q < 0.65 ? 'roll' : q < 0.82 ? 'dive' : 'roar';
  }
  const start = g.eventPeriod * (i + 1) + j * 3;
  return { kind, start, end: start + LENGTHS[kind], sign: (h >>> 21) & 1 ? 1 : -1 };
}
/** The event in progress or next to come. */
export function currentEvent(g: Genome, t: number): BeastEvent {
  let i = Math.max(0, Math.floor(t / g.eventPeriod) - 2);
  let e = eventAt(g, i);
  while (e.end <= t) e = eventAt(g, ++i);
  return e;
}

export interface Motion {
  shake: number; roll: number; dive: number; roar: number;
  /** Rapid lateral whip in [-1,1]. */
  whip: number;
  event: BeastEvent;
}
const envelope = (t: number, a: number, b: number, up: number, down: number) => smooth(a, a + up, t) * (1 - smooth(b - down, b, t));

export function motionAt(g: Genome, t: number, strikes: readonly number[] = []): Motion {
  const e = currentEvent(g, t);
  const m: Motion = { shake: 0, roll: 0, dive: 0, roar: 0, whip: 0, event: e };
  if (t > e.start) {
    if (e.kind === 'shake') m.shake = envelope(t, e.start, e.end, 0.4, 0.7);
    else if (e.kind === 'roll') m.roll = e.sign * g.rollAmp * envelope(t, e.start, e.end, 4.5, 4.5);
    else if (e.kind === 'dive') m.dive = g.diveAmp * envelope(t, e.start, e.end, 3, 4);
    else if (e.kind === 'roar') m.roar = envelope(t, e.start, e.end, 0.5, 1);
  }
  for (const s of strikes) {
    if (t > s && t < s + 2.6) {
      m.shake = Math.max(m.shake, envelope(t, s, s + 2.6, 0.15, 0.8));
    }
  }
  m.whip = m.shake * dsin(t * TAU * 1.9);
  return m;
}
/** Seconds until the next violent shake (0 while shaking); Infinity if none within the telegraph. */
export function shakeIn(g: Genome, t: number, strikes: readonly number[]): number {
  const e = currentEvent(g, t);
  let best = Infinity;
  if (e.kind === 'shake' && e.start - t < TELEGRAPH) best = Math.max(0, e.start - t);
  for (const s of strikes) if (s + 2.6 > t && s - t < TELEGRAPH) best = Math.min(best, Math.max(0, s - t));
  return best;
}

export interface Skeleton { length: number; dz: number; pitch: Float64Array; sway: Float64Array; rollW: Float64Array; root: number; rootY: number }

const bump = (z: number, a: number, b: number, w: number) => smooth(a - w / 2, a + w / 2, z) * (1 - smooth(b - w / 2, b + w / 2, z));

export function makeSkeleton(g: Genome): Skeleton {
  const L = g.length, dz = L / (NODES - 1);
  const pitch = new Float64Array(NODES), sway = new Float64Array(NODES), rollW = new Float64Array(NODES);
  const { a, b } = neckSpan(g);
  for (let i = 0; i < NODES; i++) {
    const z = i * dz;
    const body = 1 - smooth(a - 60, a, z);
    const neck = bump(z, a, b, 96);
    const hump = dsin((z / a) * g.humps * TAU) * g.humpAmp * body * smooth(0, 120, z);
    pitch[i] = hump + 0.035 * body + g.neckPitch * neck - 0.1 * smooth(b + 20, L, z);
    sway[i] = 0.5 + 0.6 * (1 - smooth(0, 160, z)) + 0.4 * neck;
    rollW[i] = 1 - 0.6 * smooth(a - 40, a + 50, z);
  }
  return { length: L, dz, pitch, sway, rollW, root: Math.round((NODES - 1) * 0.4), rootY: 0 };
}
/** z where the neck starts to rise and where it levels out into the nape. */
export function neckSpan(g: Genome): { a: number; b: number } {
  const b = g.length - g.headLength - 62;
  return { a: b - g.neckLength, b };
}

export function nodePitch(g: Genome, s: Skeleton, i: number, t: number): number {
  return s.pitch[i]! + g.swayPitch * s.sway[i]! * dsin((i * s.dz / g.swayWave) * TAU * 1.3 - t * g.swayRate * 1.4);
}

/** What the climber feels at z: the world's "up" in body coordinates, and the height of the spine above the sea. */
export interface Footing { ux: number; uy: number; uz: number; height: number }
export function footingAt(g: Genome, s: Skeleton, z: number, t: number, m: Motion, out: Footing): Footing {
  const f = clamp(z / s.dz, 0, NODES - 1.0001), i = Math.floor(f), k = f - i;
  let y = s.rootY + rootHeave(g, t) - m.dive;
  if (i >= s.root) for (let n = s.root; n < i; n++) y += dsin(nodePitch(g, s, n, t)) * s.dz;
  else for (let n = i; n < s.root; n++) y -= dsin(nodePitch(g, s, n, t)) * s.dz;
  y += dsin(nodePitch(g, s, i, t)) * s.dz * k;
  const p = lerp(nodePitch(g, s, i, t), nodePitch(g, s, i + 1, t), k);
  const roll = m.roll * lerp(s.rollW[i]!, s.rollW[i + 1]!, k);
  const cp = dcos(p);
  out.ux = -cp * dsin(roll); out.uy = cp * dcos(roll); out.uz = dsin(p); out.height = y;
  return out;
}
const rootHeave = (g: Genome, t: number) => 1.1 * dsin(t * g.swayRate * 0.8);

/** Cosmetic overrides used by the endings. */
export interface Finale { curl: number; lift: number; thrash: number; spin: number; forward: number }
export const NO_FINALE: Finale = { curl: 1, lift: 0, thrash: 1, spin: 0, forward: 0 };

/** Full spine for rendering: four vec4 per node: P+breath, X, U, T. */
export function writePose(g: Genome, s: Skeleton, t: number, m: Motion, out: Float32Array, fin: Finale = NO_FINALE): void {
  const n = NODES;
  const yaw = (i: number) => {
    const z = i * s.dz;
    return g.swayYaw * fin.thrash * s.sway[i]! * dsin((z / g.swayWave) * TAU - t * g.swayRate)
      + 0.03 * m.shake * dsin(t * TAU * 1.9 - z * 0.01) + fin.spin * (z / s.length - 0.4);
  };
  const pit = (i: number) => s.pitch[i]! * fin.curl + (nodePitch(g, s, i, t) - s.pitch[i]!) * fin.thrash;
  const set = (i: number, x: number, y: number, z: number) => {
    const o = i * 16, a = yaw(i), p = pit(i), r = m.roll * s.rollW[i]!;
    const sa = dsin(a), ca = dcos(a), sp = dsin(p), cp = dcos(p), sr = dsin(r), cr = dcos(r);
    const tx = sa * cp, ty = sp, tz = ca * cp;
    const xx = ca, xz = -sa;
    const ux = ty * xz, uy = tz * xx - tx * xz, uz = -ty * xx; // T x X0
    const zz = i * s.dz;
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
    out[o + 3] = g.breath * dsin((t / g.breathPeriod) * TAU - zz * 0.006) * smooth(60, 160, zz) * (1 - smooth(s.length - 120, s.length, zz)) * Math.min(1, fin.thrash);
    out[o + 4] = xx * cr - ux * sr; out[o + 5] = -uy * sr; out[o + 6] = xz * cr - uz * sr; out[o + 7] = 0;
    out[o + 8] = ux * cr + xx * sr; out[o + 9] = uy * cr; out[o + 10] = uz * cr + xz * sr; out[o + 11] = 0;
    out[o + 12] = tx; out[o + 13] = ty; out[o + 14] = tz; out[o + 15] = 0;
  };
  let x = 0, y = s.rootY + rootHeave(g, t) - m.dive + fin.lift, z = s.root * s.dz + fin.forward;
  set(s.root, x, y, z);
  for (let i = s.root; i < n - 1; i++) {
    const a = yaw(i), p = pit(i), c = dcos(p) * s.dz;
    x += dsin(a) * c; y += dsin(p) * s.dz; z += dcos(a) * c;
    set(i + 1, x, y, z);
  }
  x = 0; y = s.rootY + rootHeave(g, t) - m.dive + fin.lift; z = s.root * s.dz + fin.forward;
  for (let i = s.root - 1; i >= 0; i--) {
    const a = yaw(i), p = pit(i), c = dcos(p) * s.dz;
    x -= dsin(a) * c; y -= dsin(p) * s.dz; z -= dcos(a) * c;
    set(i, x, y, z);
  }
}
/** Map a body-space point to the world with the same interpolation the vertex shader uses. */
export function toWorld(pose: Float32Array, dz: number, x: number, y: number, z: number, out: { x: number; y: number; z: number }): void {
  const f = clamp(z / dz, 0, NODES - 1.0001), i = Math.floor(f), k = f - i, a = i * 16, b = a + 16;
  const over = z - (i + k) * dz;
  const q = (o: number) => pose[a + o]! + (pose[b + o]! - pose[a + o]!) * k;
  const rho = Math.sqrt(x * x + y * y), s = rho > 1e-6 ? 1 + q(3) / rho * Math.min(1, rho / 8) : 1;
  x *= s; y *= s;
  out.x = q(0) + x * q(4) + y * q(8) + over * q(12);
  out.y = q(1) + x * q(5) + y * q(9) + over * q(13);
  out.z = q(2) + x * q(6) + y * q(10) + over * q(14);
}
export function dirToWorld(pose: Float32Array, dz: number, z: number, x: number, y: number, w: number, out: { x: number; y: number; z: number }): void {
  const f = clamp(z / dz, 0, NODES - 1.0001), i = Math.floor(f), k = f - i, a = i * 16, b = a + 16;
  const q = (o: number) => pose[a + o]! + (pose[b + o]! - pose[a + o]!) * k;
  const X = x * q(4) + y * q(8) + w * q(12), Y = x * q(5) + y * q(9) + w * q(13), Z = x * q(6) + y * q(10) + w * q(14);
  const l = Math.sqrt(X * X + Y * Y + Z * Z) || 1;
  out.x = X / l; out.y = Y / l; out.z = Z / l;
}
export { PI };
