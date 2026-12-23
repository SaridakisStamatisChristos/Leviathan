/**
 * Deterministic maths.
 *
 * Math.sin and friends may differ in the last bits between browsers, and a climb is a
 * chaotic system: one bit is enough to make two phones disagree about the same beast.
 * Everything in src/sim uses only + - * / and Math.sqrt (exactly specified by IEEE-754)
 * plus the functions below.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;

export function dsin(x: number): number {
  // Reduce to [-pi, pi], fold to [-pi/2, pi/2], then a degree-13 Taylor polynomial.
  x -= Math.floor((x + PI) / TAU) * TAU;
  if (x > PI / 2) x = PI - x;
  else if (x < -PI / 2) x = -PI - x;
  const s = x * x;
  return x * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 + s * (-1 / 39916800 + s / 6227020800))))));
}
export const dcos = (x: number): number => dsin(x + PI / 2);

function atanUnit(x: number): number {
  // |x| <= 1. One half-angle step brings the argument below 0.4143, where the series converges fast.
  const y = x / (1 + Math.sqrt(1 + x * x));
  const s = y * y;
  let r = 0;
  for (let k = 21; k >= 1; k -= 2) r = 1 / k - s * r;
  return 2 * y * r;
}
export function datan2(y: number, x: number): number {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let a = ax >= ay ? atanUnit(ay / ax) : PI / 2 - atanUnit(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export const wrapAngle = (a: number): number => a - Math.floor((a + PI) / TAU) * TAU;

/** 32-bit string hash (FNV-1a with an avalanche finish) over UTF-16 code units. */
export function hashString(s: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ (s.charCodeAt(i) & 255), 0x01000193);
    h = Math.imul(h ^ (s.charCodeAt(i) >>> 8), 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface Rng {
  (): number;
  range(a: number, b: number): number;
  int(a: number, b: number): number;
  pick<T>(xs: readonly T[]): T;
  chance(p: number): boolean;
}
/** sfc32: small, fast, integer-only. */
export function makeRng(seed: number): Rng {
  let a = seed | 0, b = 0x9e3779b9 | 0, c = 0x243f6a88 | 0, d = 1;
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  const r = next as Rng;
  r.range = (lo, hi) => lo + (hi - lo) * next();
  r.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  r.pick = (xs) => xs[Math.floor(next() * xs.length)]!;
  r.chance = (p) => next() < p;
  return r;
}

function lattice(seed: number, x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
/** Value noise in [-1, 1]. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const l = (i: number, j: number, k: number) => lattice(seed, xi + i, yi + j, zi + k);
  return lerp(
    lerp(lerp(l(0, 0, 0), l(1, 0, 0), u), lerp(l(0, 1, 0), l(1, 1, 0), u), v),
    lerp(lerp(l(0, 0, 1), l(1, 0, 1), u), lerp(l(0, 1, 1), l(1, 1, 1), u), v), w);
}
