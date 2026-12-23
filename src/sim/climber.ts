import { clamp, dcos, dsin, TAU } from './dmath.ts';
import { BIN, HEART_REACH, newSurface, surfaceAt, VENT_PERIOD } from './beast.ts';
import type { Beast } from './beast.ts';
import { footingAt, motionAt } from './pose.ts';
import type { Footing, Motion } from './pose.ts';

export const TICK = 1 / 60;
/** Climber state lives on an integer lattice: positions and velocities in 1/4096 m, stamina in 1/4096. */
export const FIX = 4096;
export const HEADINGS = 48;
export const HOOK_RANGE = 44;
/** Stand by a seal this long to break it. */
export const SEAL_TICKS = 150;
export const SEAL_REACH = 4.5;
export const MAX_TICKS = 60 * 60 * 30;

/**
 * Everything a climber can do in one tick. Camera and stick collapse into one of 48 headings,
 * and a hook shot names its anchor, so replays never depend on camera angles or screen shape.
 */
export interface Input { heading: number; brace: boolean; jump: boolean; hook: number }
export const IDLE: Input = { heading: 0, brace: false, jump: false, hook: -1 };

export type Mode = 'ground' | 'climb' | 'air' | 'hook' | 'swim' | 'lost';
export interface Climber {
  tick: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  stamina: number; spent: boolean;
  mode: Mode; anchor: number; hookAge: number; cool: number; air: number; lost: number; shaken: number;
  shrine: number; relics: number; seals: number; channel: number; falls: number; hooks: number; best: number; done: boolean; rescued: boolean; sx: number; sy: number; sz: number;
  /** Unit "up" and contact normal in body space, for camera and animation. */
  ux: number; uy: number; uz: number; nx: number; ny: number; nz: number; height: number;
}
/** `rescue`: a tamed beast swims nearby and will catch one fall. Part of the rules, so ghosts carry it. */
export interface World { beast: Beast; strikes: readonly number[]; rescue?: boolean }

export function spawn(w: World): Climber {
  const s = w.beast.shrines[0]!;
  return {
    tick: 0, x: fix(s.x), y: fix(s.y + 0.4), z: fix(s.z), vx: 0, vy: 0, vz: 0, stamina: 100, spent: false,
    mode: 'air', anchor: -1, hookAge: 0, cool: 0, air: 0, lost: 0, shaken: 0,
    shrine: 0, relics: 0, seals: 0, channel: 0, falls: 0, hooks: 0, best: s.z, done: false, rescued: false, sx: fix(s.x), sy: fix(s.y + 0.4), sz: fix(s.z), ux: 0, uy: 1, uz: 0, nx: 0, ny: 1, nz: 0, height: 9,
  };
}
const fix = (v: number) => Math.round(v * FIX) / FIX;

const surf = newSurface();
const foot: Footing = { ux: 0, uy: 1, uz: 0, height: 0 };
const G = 21, RUN = 7.4, CLIMB = 3.4, WALK_COS = 0.62;

/** Heading 1..48 as a unit vector in the plane perpendicular to up; 1 faces the head. */
export function headingVector(h: number, c: { ux: number; uy: number; uz: number }, out: [number, number, number]): void {
  let fx = -c.uz * c.ux, fy = -c.uz * c.uy, fz = 1 - c.uz * c.uz;
  const l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= l; fy /= l; fz /= l;
  // right = f x up
  const rx = fy * c.uz - fz * c.uy, ry = fz * c.ux - fx * c.uz, rz = fx * c.uy - fy * c.ux;
  const a = (h - 1) * TAU / HEADINGS, ca = dcos(a), sa = dsin(a);
  out[0] = fx * ca + rx * sa; out[1] = fy * ca + ry * sa; out[2] = fz * ca + rz * sa;
}
export function lineClear(b: Beast, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  for (let i = 1; i < 12; i++) {
    const k = i / 12;
    if (surfaceAt(b, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, z0 + (z1 - z0) * k, surf).d < 0.15) return false;
  }
  return true;
}
export function canHook(w: World, c: Climber, i: number): boolean {
  const a = w.beast.anchors[i];
  if (!a || c.mode === 'lost' || c.mode === 'swim' || c.cool > 0 || c.stamina < 14 || c.spent) return false;
  const x = c.x + c.ux * 1.4, y = c.y + c.uy * 1.4, z = c.z + c.uz * 1.4;
  const d = (a.x - x) ** 2 + (a.y - y) ** 2 + (a.z - z) ** 2;
  return d < HOOK_RANGE * HOOK_RANGE && d > 25 && lineClear(w.beast, x, y, z, a.x, a.y, a.z);
}

const wish: [number, number, number] = [0, 0, 0];

export function step(w: World, c: Climber, inp: Input): Motion {
  const b = w.beast, g = b.g, t = c.tick * TICK, m = motionAt(g, t, w.strikes);
  c.tick++;
  footingAt(g, b.sk, c.z, t, m, foot);
  const ux = c.ux = foot.ux, uy = c.uy = foot.uy, uz = c.uz = foot.uz;
  if (c.done) return m;
  if (c.cool > 0) c.cool--;

  if (c.mode === 'lost') {
    const caught = c.sz >= 0, s = caught ? { x: c.sx, y: c.sy, z: c.sz } : b.shrines[c.shrine]!;
    if (c.lost > 0) { c.lost--; return m; }
    footingAt(g, b.sk, s.z, t, m, foot);
    if (foot.height + s.x * foot.ux + s.y * foot.uy < 1.5) return m; // wait for the beast to surface
    c.x = fix(s.x); c.y = fix(s.y + 0.5); c.z = fix(s.z); c.vx = c.vy = c.vz = 0;
    c.stamina = 100; c.spent = false; c.mode = 'air'; c.air = 0; c.shaken = 0; c.anchor = -1; c.sx = c.x; c.sy = c.y; c.sz = c.z;
    return m;
  }

  let { x, y, z, vx, vy, vz } = c;
  surfaceAt(b, x, y, z, surf);
  let nx = surf.nx, ny = surf.ny, nz = surf.nz, d = surf.d, onProp = false;
  const height = c.height = foot.height + x * ux + y * uy;
  const moving = inp.heading > 0;
  if (moving) headingVector(inp.heading, c, wish); else wish[0] = wish[1] = wish[2] = 0;
  let drain = 0;

  if (inp.hook >= 0 && c.mode !== 'hook' && canHook(w, c, inp.hook)) {
    c.mode = 'hook'; c.anchor = inp.hook; c.hookAge = 0; c.stamina -= 13; c.hooks++;
  }

  if (c.mode === 'hook') {
    const a = b.anchors[c.anchor]!;
    let dx = a.x - x, dy = a.y - y, dz = a.z - z;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz); dx /= l; dy /= l; dz /= l;
    c.hookAge++;
    const bite = c.hookAge > 7;
    if (bite) {
      const along = vx * dx + vy * dy + vz * dz, pull = clamp(27 - along, -20, 75 * TICK);
      // Keep the pull, bleed the swing, and let gravity bend the line a little.
      vx += dx * pull - (vx - along * dx) * 1.6 * TICK; vy += dy * pull - (vy - along * dy) * 1.6 * TICK; vz += dz * pull - (vz - along * dz) * 1.6 * TICK;
    }
    const gr = bite ? G * 0.3 : G;
    vx += (-gr * ux + wish[0] * 9) * TICK; vy += (-gr * uy + wish[1] * 9) * TICK; vz += (-gr * uz + wish[2] * 9) * TICK;
    if (d < 0.3) { const vn = vx * nx + vy * ny + vz * nz; if (vn < 2) { vx += nx * (2 - vn); vy += ny * (2 - vn); vz += nz * (2 - vn); } }
    if (l < 3 || c.hookAge > 240 || (inp.jump && c.hookAge > 6)) {
      const k = l < 3 ? 0.42 : 1, kick = l < 3 ? 6.5 : 4;
      vx = vx * k + ux * kick; vy = vy * k + uy * kick; vz = vz * k + uz * kick;
      c.mode = 'air'; c.air = 0; c.cool = 18; c.anchor = -1;
    }
  } else {
    // Props are capsule-ish pillars: walls push sideways, tops hold weight.
    for (const i of b.bins[clamp(Math.floor(z / BIN), 0, b.bins.length - 1)]!) {
      const q = b.colliders[i]!, rx = x - q.x, ry = y - q.y, rz = z - q.z, al = rx * q.ax + ry * q.ay + rz * q.az;
      if (al < -2 || al > q.h + 0.3) continue;
      const lx = rx - al * q.ax, ly = ry - al * q.ay, lz = rz - al * q.az, l = Math.sqrt(lx * lx + ly * ly + lz * lz), reach = q.r + 0.4;
      if (l >= reach) continue;
      const vn = vx * q.ax + vy * q.ay + vz * q.az;
      if (al > q.h - 0.9 && vn <= 0.5) {
        const push = q.h - al; x += q.ax * push; y += q.ay * push; z += q.az * push;
        nx = q.ax; ny = q.ay; nz = q.az; d = 0; onProp = true;
      } else {
        const k = l > 1e-3 ? 1 / l : 0, ex = k ? lx * k : 1, ey = ly * k, ez = lz * k, push = reach - l;
        x += ex * push; y += ey * push; z += ez * push;
        const vr = vx * ex + vy * ey + vz * ez; if (vr < 0) { vx -= vr * ex; vy -= vr * ey; vz -= vr * ez; }
      }
    }
    const nu = nx * ux + ny * uy + nz * uz, vn = vx * nx + vy * ny + vz * nz;
    const touching = d < 0.32 && vn < 3.5 && c.air !== -1;
    const swim = height < -0.4 && !(touching && height > -1.2);
    // Turn the flat wish onto the slope: rotating up onto the normal makes "into the wall" mean "up the wall".
    if (moving && touching) {
      const wn = wish[0] * nx + wish[1] * ny + wish[2] * nz, k = wn / Math.max(0.15, 1 + nu);
      wish[0] -= k * (ux + nx); wish[1] -= k * (uy + ny); wish[2] -= k * (uz + nz);
    }
    if (swim) {
      if (c.mode === 'air' && vx * ux + vy * uy + vz * uz < -24) return drown(w, c, m);
      c.mode = 'swim'; drain = 7;
      const rise = clamp(-height * 5, 0, 16) - (vx * ux + vy * uy + vz * uz) * 3;
      const drag = 1 - 2.4 * TICK;
      vx = vx * drag + (ux * rise + wish[0] * 14) * TICK; vy = vy * drag + (uy * rise + wish[1] * 14) * TICK; vz = vz * drag + (uz * rise + wish[2] * 14) * TICK;
      if (d < 0) { x -= nx * d; y -= ny * d; z -= nz * d; }
      if (inp.jump && d < 1.5) { vx += (nx * 2 + ux * 7); vy += (ny * 2 + uy * 7); vz += (nz * 2 + uz * 7); }
      if (c.stamina <= 0 || d > 60) return drown(w, c, m);
    } else if (touching) {
      if (d < 0.32 && !onProp) { x -= nx * d; y -= ny * d; z -= nz * d; }
      const walkable = nu > WALK_COS, shake = m.shake;
      const holding = !c.spent && c.stamina > 0;
      if (shake > 0.45 && !(inp.brace && holding)) c.shaken++; else c.shaken = 0;
      if (c.shaken > 16) {
        // Thrown: nobody stands through this without bracing.
        const side = m.whip > 0 ? 1 : -1;
        vx = nx * 6.5 + side * 6 * uy; vy = ny * 6.5 - side * 6 * ux; vz = nz * 6.5 - 3;
        c.mode = 'air'; c.air = -1; c.shaken = 0;
      } else if (walkable || (!c.spent && holding)) {
        const bracing = inp.brace && holding;
        c.mode = walkable ? 'ground' : 'climb';
        const top = walkable ? (bracing ? 2 : RUN) : bracing ? 0.8 : CLIMB;
        const gust = bracing ? 0 : m.roar * 5.5;
        const tx = wish[0] * top, ty = wish[1] * top, tz = wish[2] * top - gust;
        const acc = (walkable ? 62 : 40) * TICK;
        vx -= vn * nx; vy -= vn * ny; vz -= vn * nz;
        const ex = tx - vx, ey = ty - vy, ez = tz - vz, el = Math.sqrt(ex * ex + ey * ey + ez * ez), k = el > acc ? acc / el : 1;
        vx += ex * k; vy += ey * k; vz += ez * k;
        if (walkable) drain = bracing ? 5 + 9 * shake : height < 0 ? 2 : -34;
        else {
          const mo = b.moss[gridAt(b, z, surf.theta)]! / 255;
          drain = (moving ? 7.5 : 2.6) * (1.12 - 0.5 * mo) + (bracing ? 11 * shake : 0);
        }
        if (inp.jump && c.stamina > 6) {
          if (walkable) { vx += ux * 9.4; vy += uy * 9.4; vz += uz * 9.4; }
          else {
            // Lunge up the wall when moving, kick away when not.
            const o = moving ? 2.4 : 6;
            vx = nx * o + wish[0] * 5 + ux * 6.5; vy = ny * o + wish[1] * 5 + uy * 6.5; vz = nz * o + wish[2] * 5 + uz * 6.5;
            c.stamina -= 11;
          }
          c.mode = 'air'; c.air = -1;
        } else c.air = 0;
      } else {
        // Out of strength: slide.
        c.mode = 'air';
        vx -= G * ux * TICK; vy -= G * uy * TICK; vz -= G * uz * TICK;
        const v2 = vx * nx + vy * ny + vz * nz; if (v2 < 0) { vx -= v2 * nx; vy -= v2 * ny; vz -= v2 * nz; }
        vx *= 0.985; vy *= 0.985; vz *= 0.985;
      }
    } else {
      c.mode = 'air';
      const gust = m.roar * 10;
      vx += (-G * ux + wish[0] * 15) * TICK; vy += (-G * uy + wish[1] * 15) * TICK; vz += (-G * uz + wish[2] * 15 - gust) * TICK;
      const up = vx * ux + vy * uy + vz * uz, hx = vx - up * ux, hy = vy - up * uy, hz = vz - up * uz, h = Math.sqrt(hx * hx + hy * hy + hz * hz);
      const cap = h > 9 ? 1 - 1.1 * TICK * (h - 9) / h * 2 : 1, fall = Math.max(up, -48);
      vx = hx * cap + fall * ux; vy = hy * cap + fall * uy; vz = hz * cap + fall * uz;
    }
    // After leaving the ground, ignore contact for a few ticks so jumps are not swallowed.
    if (c.mode === 'air') { if (c.air < 0) { if (vn > 0.5 || d > 0.5) c.air = 1; else c.air = d > 0.3 ? 1 : -1; } else c.air++; }
    for (const v of b.vents) {
      const e = (t + v.phase) - Math.floor((t + v.phase) / VENT_PERIOD) * VENT_PERIOD;
      if (e < 0.7 && (x - v.x) ** 2 + (y - v.y) ** 2 + (z - v.z) ** 2 < 9 && vx * v.ax + vy * v.ay + vz * v.az < 14) {
        vx += v.ax * 23; vy += v.ay * 23; vz += v.az * 23 + 3; c.mode = 'air'; c.air = 1;
      }
    }
  }

  x += vx * TICK; y += vy * TICK; z += vz * TICK;
  // Never tunnel into the hide.
  surfaceAt(b, x, y, z, surf);
  if (surf.d < 0) {
    x -= surf.nx * surf.d; y -= surf.ny * surf.d; z -= surf.nz * surf.d;
    const vn = vx * surf.nx + vy * surf.ny + vz * surf.nz;
    if (vn < -30) { c.stamina -= 30; c.shaken = 8; }
    if (vn < 0) { vx -= vn * surf.nx; vy -= vn * surf.ny; vz -= vn * surf.nz; if (c.air < 0) c.air = 1; }
  }
  if (z < 4) { z = 4; vz = Math.max(0, vz); }
  if (z > g.length - 6) { z = g.length - 6; vz = Math.min(0, vz); }

  c.stamina = clamp(Math.round((c.stamina - drain * TICK) * FIX) / FIX, 0, 100);
  if (c.stamina <= 0) c.spent = true; else if (c.spent && c.stamina > 28) c.spent = false;
  c.x = fix(x); c.y = fix(y); c.z = fix(z); c.vx = fix(vx); c.vy = fix(vy); c.vz = fix(vz);
  c.nx = nx; c.ny = ny; c.nz = nz;
  if (c.z > c.best) c.best = c.z;

  if (height < -30 || surf.d > 75) return drown(w, c, m);
  if (c.mode === 'ground' || c.mode === 'climb') {
    const next = b.shrines[c.shrine + 1];
    if (next && c.mode === 'ground' && c.z > next.z - 5) c.shrine++;
    if (c.mode === 'ground' && m.shake === 0 && m.roll === 0 && height > 4) { c.sx = c.x; c.sy = c.y; c.sz = c.z; }
  }
  for (let i = 0; i < b.relics.length; i++) {
    const q = b.relics[i]!;
    if (!(c.relics & (1 << i)) && (q.x - c.x) ** 2 + (q.y - c.y) ** 2 + (q.z - c.z) ** 2 < 10) c.relics |= 1 << i;
  }
  let near = false;
  if (c.mode === 'ground' || c.mode === 'climb') for (let i = 0; i < b.seals.length; i++) {
    const q = b.seals[i]!;
    if (c.seals & (1 << i) || (q.x - c.x) ** 2 + (q.y - c.y) ** 2 + (q.z - c.z) ** 2 > SEAL_REACH * SEAL_REACH) continue;
    near = true;
    if (++c.channel >= SEAL_TICKS) { c.seals |= 1 << i; c.channel = 0; c.stamina = 100; c.spent = false; }
    break;
  }
  if (!near) c.channel = 0;
  const h = b.heart;
  if (c.seals === (1 << b.seals.length) - 1 && (h.x - c.x) ** 2 + (h.y - c.y) ** 2 + (h.z - c.z) ** 2 < HEART_REACH * HEART_REACH && c.mode !== 'hook') c.done = true;
  return m;
}
function drown(w: World, c: Climber, m: Motion): Motion {
  if (w.rescue && !c.rescued) { c.rescued = true; c.lost = 50; } else { c.lost = 130; c.falls++; c.sx = c.sy = 0; c.sz = -1; }
  c.mode = 'lost'; c.vx = c.vy = c.vz = 0; c.anchor = -1; return m;
}
export function gridAt(b: Beast, z: number, th: number): number {
  let j = Math.round(th * (192 / TAU)); j = ((j % 192) + 192) % 192;
  return clamp(Math.round(z), 0, b.nz - 1) * 192 + j;
}
/** Integer digest of the climber: equal digests mean equal climbs. */
export function digest(c: Climber): number {
  let h = 0x811c9dc5;
  for (const v of [c.tick, c.x * FIX, c.y * FIX, c.z * FIX, c.vx * FIX, c.vy * FIX, c.vz * FIX, c.stamina * FIX, c.shrine, c.falls, c.relics, c.seals, c.rescued ? 1 : 0]) h = Math.imul(h ^ (v | 0), 0x01000193) ^ (h >>> 15);
  return h >>> 0;
}
