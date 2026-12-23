import { clamp, datan2, dcos, dsin, lerp, makeRng, noise3, PI, smooth, TAU } from './dmath.ts';
import type { Biome, Genome } from './genome.ts';
import { footingAt, makeSkeleton, motionAt, neckSpan, NODES } from './pose.ts';
import type { Footing, Skeleton } from './pose.ts';

/**
 * A beast at rest is a straight body along +z. A surface point is (z, theta) with theta = 0 on
 * the spine of the back. `radius` holds the hide as integers (1/1024 m), so terrain is
 * identical on every device; the renderer meshes this same grid.
 */
export const NT = 192;
export const UNIT = 1024;
export const HEART_REACH = 7;

export interface Prop {
  kind: 'tree' | 'house' | 'tower' | 'spine' | 'harpoon' | 'mast' | 'hull' | 'rib' | 'rock' | 'barnacle' | 'vent' | 'shrine' | 'relic' | 'seal';
  x: number; y: number; z: number;
  /** Unit axis the prop grows along. */
  ax: number; ay: number; az: number;
  size: number; height: number; spin: number; seed: number;
}
export interface Collider { x: number; y: number; z: number; ax: number; ay: number; az: number; r: number; h: number }
export interface Anchor { x: number; y: number; z: number }
export interface Shrine { x: number; y: number; z: number; theta: number }
export interface Vent { x: number; y: number; z: number; ax: number; ay: number; az: number; phase: number }
export interface Zone { from: number; to: number; biome: Biome | 'neck' | 'crown' }

export interface Beast {
  g: Genome; sk: Skeleton; nz: number;
  radius: Int32Array;
  /** 0 = bare hide, 255 = moss; and armour. */
  moss: Uint8Array; armor: Uint8Array;
  props: Prop[]; colliders: Collider[]; bins: number[][];
  anchors: Anchor[]; shrines: Shrine[]; relics: Anchor[]; seals: Anchor[]; vents: Vent[]; zones: Zone[];
  heart: { x: number; y: number; z: number };
  start: number; summit: number;
}
export const BIN = 8;

function profile(g: Genome, z: number): number {
  const { a, b } = neckSpan(g), L = g.length, G = g.girth, N = g.neckGirth;
  const pts: [number, number][] =
    g.kind === 'serpent' ? [[0, 5], [60, G * 0.62], [160, G * 0.95], [a * 0.6, G], [a - 30, G * 0.95]]
    : g.kind === 'whale' ? [[0, 9], [50, G * 0.5], [130, G * 0.82], [a * 0.62, G], [a - 30, G * 0.9]]
    : g.kind === 'tortoise' ? [[0, 6], [45, G * 0.35], [95, G * 0.6], [a * 0.6, G], [a - 45, G * 0.8]]
    : g.kind === 'drake' ? [[0, 5], [70, G * 0.5], [150, G * 0.78], [a * 0.65, G], [a - 25, G * 0.85]]
    : [[0, 10], [40, G * 0.6], [110, G * 0.9], [a * 0.5, G], [a - 25, G * 0.92]];
  pts.push([a + 70, N * 1.08], [b - 20, N], [b + 30, N * 1.12], [b + 58, N * 0.94]);
  // The skull: a swelling brow, then a snout.
  const h = b + 62, H = L - h;
  pts.push([h + H * 0.3, N * 1.3], [h + H * 0.55, N * 1.0], [h + H * 0.82, N * 0.72], [L - 5, N * 0.45], [L, 1]);
  let i = 0;
  while (i < pts.length - 2 && z > pts[i + 1]![0]) i++;
  const [z0, r0] = pts[i]!, [z1, r1] = pts[i + 1]!;
  const t = clamp((z - z0) / (z1 - z0), 0, 1);
  return lerp(r0, r1, z1 === L ? 1 - Math.sqrt(1 - t * t) : t * t * (3 - 2 * t));
}

export function sampleRadius(b: Beast, z: number, theta: number): number {
  const zc = clamp(z, 0, b.nz - 1.001), i = Math.floor(zc), k = zc - i;
  let f = theta * (NT / TAU); f -= Math.floor(f / NT) * NT;
  const j = Math.floor(f) % NT, q = f - Math.floor(f), j1 = (j + 1) % NT;
  const R = b.radius, a = i * NT, c = a + NT;
  return lerp(lerp(R[a + j]!, R[a + j1]!, q), lerp(R[c + j]!, R[c + j1]!, q), k) / UNIT;
}
export interface Surface { d: number; nx: number; ny: number; nz: number; theta: number; r: number; rho: number }
/** Signed distance (first order) and outward normal of the hide at a body-space point. */
export function surfaceAt(b: Beast, x: number, y: number, z: number, out: Surface): Surface {
  const rho = Math.sqrt(x * x + y * y) || 1e-6, th = datan2(x, y);
  const r = sampleRadius(b, z, th);
  const e = 0.6, et = 0.6 / Math.max(6, r);
  const gz = (sampleRadius(b, z + e, th) - sampleRadius(b, z - e, th)) / (2 * e);
  const gt = (sampleRadius(b, z, th + et) - sampleRadius(b, z, th - et)) / (2 * et) / rho;
  const er = 1 / Math.sqrt(1 + gz * gz + gt * gt), sx = x / rho, sy = y / rho;
  // e_theta = (cos, -sin) because theta runs from +y towards +x.
  out.nx = (sx - gt * sy) * er; out.ny = (sy + gt * sx) * er; out.nz = -gz * er;
  out.d = (rho - r) * er; out.theta = th; out.r = r; out.rho = rho;
  return out;
}
export const newSurface = (): Surface => ({ d: 0, nx: 0, ny: 1, nz: 0, theta: 0, r: 0, rho: 0 });

export function buildBeast(g: Genome): Beast {
  const sk = makeSkeleton(g), nz = Math.floor(g.length) + 1, s = g.seed;
  const { a: neckA, b: neckB } = neckSpan(g);
  const r = makeRng(s ^ 0x51ed270b);
  const start = 78, heartZ = neckB + 22;
  // Biomes share the back between the start and the neck.
  const zones: Zone[] = [];
  const bodyEnd = neckA - 25, cuts = [start - 40, lerp(start, bodyEnd, 0.24), lerp(start, bodyEnd, 0.5), lerp(start, bodyEnd, 0.77), bodyEnd];
  g.biomes.forEach((biome, i) => zones.push({ from: cuts[i]!, to: cuts[i + 1]!, biome }));
  zones.push({ from: bodyEnd, to: neckB - 20, biome: 'neck' }, { from: neckB - 20, to: g.length, biome: 'crown' });

  const scarps = Array.from({ length: g.scarps }, (_, i) => ({
    z: lerp(start + 50, neckA - 60, (i + r.range(0.25, 0.75)) / g.scarps), h: r.range(6, 9.5),
    ramp: r.range(-0.9, 0.9), width: r.range(0.16, 0.28),
  }));
  const rz = zones.find((q) => q.biome === 'rifts')!;
  const rifts = Array.from({ length: g.rifts }, (_, i) => ({
    z: lerp(rz.from + 12, rz.to - 12, (i + 0.5) / g.rifts), depth: r.range(8, 12), half: r.range(6, 8.5),
    lean: r.range(-6, 6), reach: r.range(1.5, 2.1),
  }));
  const city = zones.find((q) => q.biome === 'city')!;
  const radius = new Int32Array(nz * NT), moss = new Uint8Array(nz * NT), armor = new Uint8Array(nz * NT);
  const cosT = Array.from({ length: NT }, (_, j) => dcos(j * TAU / NT)), sinT = Array.from({ length: NT }, (_, j) => dsin(j * TAU / NT));
  for (let i = 0; i < nz; i++) {
    const base = profile(g, i), f = Math.min(NODES - 1, Math.round(i / sk.dz)), pitch = sk.pitch[f]!;
    const steep = smooth(0.5, 0.8, pitch), tip = smooth(8, 50, i) * (1 - smooth(neckB + 40, neckB + 62, i));
    const calmCity = 1 - 0.65 * smooth(city.from - 8, city.from + 8, i) * (1 - smooth(city.to - 8, city.to + 8, i));
    const arena = 1 - 0.92 * smooth(heartZ - 24, heartZ - 14, i) * (1 - smooth(heartZ + 12, heartZ + 22, i));
    const seg = g.kind === 'isopod' ? dsin(i * TAU / 38) : 0;
    for (let j = 0; j < NT; j++) {
      const c = cosT[j]!, si = sinT[j]!, th = wrap(j * TAU / NT);
      const X = si * base, Y = c * base;
      let R = base * (1 - g.flat * (2 * c * c - 1));
      const n1 = noise3(s, X / 38, Y / 38, i / 38), n2 = noise3(s + 1, X / 15, Y / 15, i / 15), n3 = noise3(s + 2, X / 6, Y / 6, i / 6);
      R += (n1 * 2.6 + n2 * 1.0 + n3 * 0.28) * g.rough * tip * calmCity * arena * (1 - 0.55 * steep);
      R += seg * Math.abs(seg) * 1.5 * tip * arena * (1 - steep);
      let arm = 0;
      for (const q of scarps) {
        const zz = i + 7 * noise3(s + 5, X / 22, Y / 22, q.z);
        const d = Math.abs(wrap(th - q.ramp)), rampy = 1 - smooth(q.width, q.width + 0.12, d);
        const rise = smooth(q.z - lerp(1.6, 17, rampy), q.z + lerp(1.6, 17, rampy), zz);
        const w = rise * (1 - smooth(q.z + 14, q.z + 62, zz)) * (1 - steep);
        R += q.h * w; arm = Math.max(arm, w);
      }
      for (const q of rifts) {
        const zz = i - q.lean * th - 3 * n2, d = Math.abs(zz - q.z);
        R -= q.depth * (1 - smooth(q.half - 2.2, q.half + 2.2, d)) * (1 - smooth(q.reach, q.reach + 0.4, Math.abs(th)));
      }
      if (steep > 0 && i < heartZ - 10) {
        // Scutes: each plate swells as you climb, then steps back to leave a ledge.
        const zz = i + 4.5 * noise3(s + 9, X / 17, Y / 17, i / 60), p = g.scute, u = (zz / p - Math.floor(zz / p)) * p;
        const w = 5, top = 4.4;
        R += steep * (u < p - w ? top * smooth(0, p - w, u) : top * (1 - smooth(p - w, p, u)));
        arm = Math.max(arm, steep * smooth(2, p - w, u) * 0.9);
      }
      const k = i * NT + j;
      radius[k] = Math.round(R * UNIT);
      armor[k] = Math.round(255 * clamp(arm + (g.armor - 0.5) * 0.4 + n2 * 0.3 * g.armor, 0, 1));
      moss[k] = Math.round(255 * clamp((noise3(s + 3, X / 20, Y / 20, i / 20) + g.moss - 0.25 + 0.5 * c) * 1.1, 0, 1) * (1 - 0.5 * arm));
    }
  }

  const b: Beast = {
    g, sk, nz, radius, moss, armor, props: [], colliders: [], bins: [], anchors: [], shrines: [], relics: [], seals: [], vents: [], zones,
    heart: { x: 0, y: 0, z: heartZ }, start, summit: heartZ,
  };
  // Float the beast so the start stands a little above the sea.
  const rest: Footing = { ux: 0, uy: 0, uz: 0, height: 0 };
  footingAt(g, sk, start, 0, motionAt(g, 0), rest);
  sk.rootY = 9 - (rest.height + sampleRadius(b, start, 0) * rest.uy);
  b.heart.y = sampleRadius(b, heartZ, 0) + 3.4;

  const surf = newSurface();
  const up = (z: number) => { const i = clamp(Math.round(z / sk.dz), 0, NODES - 1), p = sk.pitch[i]!; return { y: dcos(p), z: dsin(p) }; };
  const at = (z: number, th: number) => { const R = sampleRadius(b, z, th); return { x: dsin(th) * R, y: dcos(th) * R, z }; };
  const flatness = (z: number, th: number) => { const p = at(z, th), u = up(z); surfaceAt(b, p.x, p.y, z, surf); return surf.ny * u.y + surf.nz * u.z; };
  const taken: { x: number; y: number; z: number; r: number }[] = [];
  const free = (p: Anchor, rad: number) => !taken.some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2 < (q.r + rad) ** 2);
  const claim = (p: Anchor, rad: number) => taken.push({ ...p, r: rad });
  const collide = (c: Collider) => { b.colliders.push(c); };
  /** Grow a prop out of the hide; blend 0 = straight out, 1 = against gravity. */
  const put = (kind: Prop['kind'], z: number, th: number, size: number, height: number, blend = 0): Prop => {
    const p = at(z, th), u = up(z);
    let ax = dsin(th), ay = lerp(dcos(th), u.y, blend), az = u.z * blend;
    const l = Math.sqrt(ax * ax + ay * ay + az * az); ax /= l; ay /= l; az /= l;
    const q: Prop = { kind, ...p, ax, ay, az, size, height, spin: r() * TAU, seed: r() };
    b.props.push(q); return q;
  };
  const tip = (p: Prop, h: number, off = 0): Anchor => ({ x: p.x + p.ax * h, y: p.y + p.ay * h, z: p.z + p.az * h + off });

  // Shrines: checkpoints on the flattest ground near evenly spaced stations.
  const stations = [start, ...[0.14, 0.28, 0.42, 0.56, 0.7, 0.85].map((q) => lerp(start, neckA, q)), lerp(neckA, neckB, 0.28), lerp(neckA, neckB, 0.62), heartZ - 19];
  for (const z0 of stations) {
    let best = -9, bz = z0, bt = 0;
    const span = z0 === start || z0 === heartZ - 19 ? 3 : 14;
    for (let dz = -span; dz <= span; dz += 1) for (let j = -9; j <= 9; j++) {
      const th = j * 0.045, z = z0 + dz;
      const f = Math.min(flatness(z, th), flatness(z + 1.2, th), flatness(z - 1.2, th)) - Math.abs(th) * 0.15 - Math.abs(dz) * 0.004;
      if (f > best) { best = f; bz = z; bt = th; }
    }
    const p = at(bz, bt);
    b.shrines.push({ ...p, theta: bt }); claim(p, 7);
    const side = bt + 4.2 / Math.max(8, sampleRadius(b, bz, bt));
    put('shrine', bz + 1, side, 1, 5, 0.8);
  }

  // The heart stands in a cage of open ribs.
  claim(b.heart, 17);
  for (let k = 0; k < 6; k++) for (const sd of [-1, 1]) {
    const p = put('rib', heartZ - 12 + k * 5, sd * 11 / g.neckGirth, 1, 15 - Math.abs(k - 2.5) * 1.6, 0);
    p.spin = sd; collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: 0.8, h: 5 });
  }

  // Five seals bind the heart: one on a flank of each biome, one on the neck.
  const spans = [...zones.slice(0, 4).map((q) => [lerp(Math.max(q.from, start), q.to, 0.4), lerp(q.from, q.to, 0.8)] as const), [lerp(neckA, neckB, 0.42), lerp(neckA, neckB, 0.6)] as const];
  const firstSide = r.chance(0.5) ? 1 : -1;
  spans.forEach(([z0, z1], k) => {
    const side = k % 2 ? -firstSide : firstSide, onNeck = k === 4;
    let best = -9, bz = z0, bt = side;
    for (let n = 0; n < 40; n++) {
      const z = r.range(z0, z1), th = side * (onNeck ? r.range(0.5, 1.1) : r.range(0.75, 1.2));
      const f = flatness(z, th) + Math.abs(th) * 0.35 + (free(at(z, th), 5) ? 1 : 0);
      if (f > best) { best = f; bz = z; bt = th; }
    }
    const p = put('seal', bz, bt, 1.4, 7, 0.45); claim(p, 5);
    collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: 1.1, h: 7 });
    b.seals.push({ x: p.x, y: p.y, z: p.z });
  });

  // Dorsal spines give rope work along the whole back.
  const spineStep = r.range(24, 32), lane = r.range(0.24, 0.42);
  for (let z = start + 20, k = 0; z < neckA - 5; z += spineStep, k++) {
    const th = (k % 2 ? lane : -lane) * r.range(0.8, 1.2), h = r.range(9, 15) * smooth(0, 200, z + 60), p0 = at(z, th);
    if (!free(p0, 3)) continue;
    const p = put('spine', z, th, 1.5, h); claim(p, 3);
    collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: 1.25, h: h * 0.72 });
    b.anchors.push(tip(p, h * 0.86));
  }
  // Harpoons of earlier hunters, above each other on the neck.
  for (let z = neckA + 12, k = 0; z < neckB + 2; z += r.range(15, 21), k++) {
    const th = (k % 2 ? 1 : -1) * r.range(0.08, 0.3), p = put('harpoon', z, th, 0.3, 6.5, 0.35);
    b.anchors.push(tip(p, 5.6));
  }

  for (const q of zones) {
    if (q.biome === 'wrecks') {
      for (let k = 0; k < 6; k++) {
        const z = lerp(q.from + 34, q.to, (k + r() * 0.7) / 6), th = (k % 2 ? 1 : -1) * r.range(0.35, 0.75);
        if (!free(at(z, th), 9)) continue;
        const p = put('hull', z, th, r.range(8, 12), 5, 0.6); claim(p, 9);
        collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: p.size * 0.3, h: 4.4 });
        const m = put('mast', z + 2, th, 0.5, r.range(14, 19), 0.5);
        collide({ x: m.x, y: m.y, z: m.z, ax: m.ax, ay: m.ay, az: m.az, r: 0.5, h: m.height });
        b.anchors.push(tip(m, m.height * 0.8));
      }
    }
    if (q.biome === 'city') {
      // Streets follow the back; the main avenue wanders along the spine.
      const cell = 11.5;
      for (let z = q.from + 4; z < q.to - 6; z += cell) {
        const R = sampleRadius(b, z, 0), n = Math.floor(R * 0.95 / cell), avenue = 5 * dsin(z / 24);
        for (let k = -n; k <= n; k++) {
          const arc = k * cell + avenue + r.range(-1, 1);
          if (Math.abs(arc - avenue) < 5 || r.chance(0.12)) continue;
          const th = arc / R, zz = z + r.range(-1, 1), p0 = at(zz, th), size = r.range(3, 4.3);
          if (flatness(zz, th) < 0.72 || !free(p0, size)) continue;
          const tower = r.chance(0.13), h = tower ? r.range(17, 27) : r.range(5, 11);
          const p = put(tower ? 'tower' : 'house', zz, th, tower ? 2.6 : size, h, 0.4);
          claim(p, size * 0.9);
          collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: p.size, h: h * (tower ? 0.98 : 0.86) });
          if (tower) b.anchors.push(tip(p, h * 1.04));
        }
      }
    }
    const trees = q.biome === 'forest' ? 760 : q.biome === 'city' ? 70 : q.biome === 'rifts' ? 120 : q.biome === 'wrecks' ? 50 : 0;
    for (let k = 0; k < trees; k++) {
      const z = r.range(q.from, q.to), th = r.range(-1.15, 1.15), p0 = at(z, th);
      if (flatness(z, th) < 0.6 || !free(p0, 1.2)) continue;
      const big = q.biome === 'forest' && r.chance(0.03), h = big ? r.range(18, 24) : r.range(5, 12);
      const p = put('tree', z, th, h * 0.24, h, 0.85);
      if (big) { claim(p, 2.5); collide({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, r: 1, h: h * 0.6 }); b.anchors.push(tip(p, h * 0.8)); }
    }
    for (let k = 0; k < (q.biome === 'crown' ? 0 : 70); k++) {
      const z = r.range(q.from, q.to), th = r.range(-1.7, 1.7);
      if (!free(at(z, th), 1.5)) continue;
      put(q.biome === 'wrecks' || r.chance(0.3) ? 'barnacle' : 'rock', z, th, r.range(0.5, 1.7), 1);
    }
  }
  // Blowholes that throw the climber upwards.
  for (let k = 0; k < 5; k++) {
    const z = lerp(start + 40, neckA - 20, (k + r()) / 5), th = r.range(-0.3, 0.3), p0 = at(z, th);
    if (flatness(z, th) < 0.8 || !free(p0, 4)) continue;
    const p = put('vent', z, th, 2.4, 1); claim(p, 4);
    b.vents.push({ x: p.x, y: p.y, z: p.z, ax: p.ax, ay: p.ay, az: p.az, phase: r() * VENT_PERIOD });
  }
  // Three echoes to find, off the obvious line.
  for (let k = 0; k < 3; k++) {
    let z = 0, th = 0;
    for (let tries = 0; tries < 60; tries++) {
      z = lerp(start + 40, neckA - 15, (k + r()) / 3); th = (r.chance(0.5) ? 1 : -1) * r.range(0.45, 0.9);
      if (flatness(z, th) > 0.62 && free(at(z, th), 2.5)) break;
    }
    const p = put('relic', z, th, 1, 1.6, 0.6); claim(p, 2.5);
    b.relics.push(tip(p, 1.5));
  }
  const bins = Math.ceil(g.length / BIN) + 1;
  b.bins = Array.from({ length: bins }, () => []);
  b.colliders.forEach((c, i) => {
    const z1 = c.z + c.az * c.h, lo = Math.floor((Math.min(c.z, z1) - c.r - 1) / BIN), hi = Math.floor((Math.max(c.z, z1) + c.r + 1) / BIN);
    for (let k = Math.max(0, lo); k <= Math.min(bins - 1, hi); k++) b.bins[k]!.push(i);
  });
  return b;
}
export const VENT_PERIOD = 5.5;
const wrap = (a: number) => a > PI ? a - TAU : a;
export const zoneOf = (b: Beast, z: number): Zone => b.zones.find((q) => z < q.to) ?? b.zones[b.zones.length - 1]!;
