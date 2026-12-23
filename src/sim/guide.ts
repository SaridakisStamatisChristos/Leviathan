import { clamp, dcos, datan2, dsin, makeRng, TAU } from './dmath.ts';
import { newSurface, sampleRadius, surfaceAt } from './beast.ts';
import type { Anchor, Beast } from './beast.ts';
import { canHook, HEADINGS } from './climber.ts';
import type { Climber, Input, World } from './climber.ts';
import { footingAt, motionAt, shakeIn } from './pose.ts';

/**
 * The guide is a climber with no privileges: it reads the terrain, plans a route with Dijkstra
 * and then plays the real game through the same Input a person uses. If it reaches the heart,
 * its input log is a constructive proof that the beast can be climbed.
 */
const GT = 64, GZ = 3;
export interface Route { nz: number; next: Int32Array; cost: Float64Array; pos: Float64Array; target: Anchor; seal: boolean }

/** One route per goal: each seal in order, then the heart. */
export function planRoutes(b: Beast): Route[] { return [...b.seals, { x: b.heart.x, y: b.heart.y - 3.4, z: b.heart.z }].map((q, i) => planRoute(b, q, i < b.seals.length)); }

function planRoute(b: Beast, target: Anchor, seal: boolean): Route {
  const nz = Math.floor(b.heart.z / GZ) + 4, n = nz * GT;
  const pos = new Float64Array(n * 3), pen = new Float64Array(n), next = new Int32Array(n).fill(-1), cost = new Float64Array(n).fill(Infinity);
  const f = { ux: 0, uy: 0, uz: 0, height: 0 }, m = motionAt(b.g, 0), s = newSurface();
  for (let i = 0; i < nz; i++) {
    const z = i * GZ; footingAt(b.g, b.sk, z, 0, m, f);
    for (let j = 0; j < GT; j++) {
      const th = j * TAU / GT, R = sampleRadius(b, z, th), k = i * GT + j;
      const x = pos[k * 3] = dsin(th) * R, y = pos[k * 3 + 1] = dcos(th) * R; pos[k * 3 + 2] = z;
      surfaceAt(b, x, y, z, s);
      const nu = s.nx * f.ux + s.ny * f.uy + s.nz * f.uz, h = f.height + x * f.ux + y * f.uy;
      pen[k] = (nu > 0.7 ? 1 : nu > 0.62 ? 1.3 : nu > 0.1 ? 3.2 : 9) * (h < 3 ? 10 : 1);
      // Prefer the back: when the beast rolls, the flanks go first.
      pen[k]! += 0.7 * (1 - dcos(th));
    }
  }
  for (const c of b.colliders) {
    const i0 = Math.round(c.z / GZ);
    for (let i = Math.max(0, i0 - 3); i <= Math.min(nz - 1, i0 + 3); i++) for (let j = 0; j < GT; j++) {
      const k = i * GT + j, d = (pos[k * 3]! - c.x) ** 2 + (pos[k * 3 + 1]! - c.y) ** 2 + (pos[k * 3 + 2]! - c.z) ** 2;
      if (d < (c.r + 1.1) ** 2) pen[k]! += 25;
    }
  }
  // Binary heap Dijkstra outward from the heart.
  const heap: number[] = [], key: number[] = [];
  const push = (k: number, v: number) => {
    let i = heap.length; heap.push(k); key.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (key[p]! <= v) break; heap[i] = heap[p]!; key[i] = key[p]!; i = p; }
    heap[i] = k; key[i] = v;
  };
  const pop = (): [number, number] => {
    const k = heap[0]!, v = key[0]!, lk = heap.pop()!, lv = key.pop()!, len = heap.length;
    if (len) {
      let i = 0;
      for (;;) { let q = 2 * i + 1; if (q >= len) break; if (q + 1 < len && key[q + 1]! < key[q]!) q++; if (key[q]! >= lv) break; heap[i] = heap[q]!; key[i] = key[q]!; i = q; }
      heap[i] = lk; key[i] = lv;
    }
    return [k, v];
  };
  const tj = Math.round(datan2(target.x, target.y) * GT / TAU);
  const goal = Math.round(target.z / GZ) * GT + ((tj % GT) + GT) % GT; cost[goal] = 0; push(goal, 0);
  while (heap.length) {
    const [k, v] = pop();
    if (v > cost[k]!) continue;
    const i = Math.floor(k / GT), j = k % GT;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const i2 = i + di; if (i2 < 0 || i2 >= nz) continue;
      const q = i2 * GT + ((j + dj + GT) % GT);
      const dx = pos[k * 3]! - pos[q * 3]!, dy = pos[k * 3 + 1]! - pos[q * 3 + 1]!, dz = pos[k * 3 + 2]! - pos[q * 3 + 2]!;
      const c = v + Math.sqrt(dx * dx + dy * dy + dz * dz) * (pen[k]! + pen[q]!) * 0.5;
      if (c < cost[q]!) { cost[q] = c; next[q] = k; push(q, c); }
    }
  }
  return { nz, next, cost, pos, target, seal };
}

export interface Guide { (c: Climber): Input }
export function makeGuide(w: World, routes: Route[]): Guide {
  const b = w.beast, g = b.g, rng = makeRng(g.seed ^ 0x6a09e667);
  let resting = false, stuckAt = 0, stuckTick = 0, dodge = 0, dodgeDir = 0, last = 0, hookTry = 0;
  const s = newSurface();
  return (c) => {
    const inp: Input = { heading: last, brace: false, jump: false, hook: -1 };
    if (c.mode === 'lost') { resting = false; stuckTick = c.tick; stuckAt = c.z; last = 0; inp.heading = 0; return inp; }
    let goal = 0; while (goal < b.seals.length && c.seals & (1 << goal)) goal++;
    const route = routes[goal]!, q0 = route.target;
    const t = c.tick / 60, soon = shakeIn(g, t, w.strikes);
    if (c.mode === 'hook') { stuckTick = c.tick; stuckAt = c.z; inp.heading = last; return inp; }
    if (soon < 0.3 && c.mode !== 'air') { inp.brace = true; inp.heading = 0; return inp; }
    surfaceAt(b, c.x, c.y, c.z, s);
    const nu = s.nx * c.ux + s.ny * c.uy + s.nz * c.uz;
    if (Math.abs(c.z - stuckAt) > 3) { stuckAt = c.z; stuckTick = c.tick; }
    if (route.seal && c.mode !== 'air' && (q0.x - c.x) ** 2 + (q0.y - c.y) ** 2 + (q0.z - c.z) ** 2 < 14) { stuckTick = c.tick; last = 0; inp.heading = 0; return inp; }
    // Rest before a wall, and before going on when nearly spent.
    if (c.mode === 'ground') {
      if (resting && c.stamina > 96) resting = false;
      if (!resting && c.stamina < 78 && s.nx * c.ux + s.ny * c.uy + s.nz * c.uz > 0.7) resting = c.stamina < 40 || wallAhead(c);
      if (resting) { stuckTick = c.tick; inp.heading = 0; last = 0; return inp; }
    }
    if (c.tick % 6 === 0 || last === 0) {
      let k = Math.max(0, Math.min(route.nz - 1, Math.round(c.z / GZ))) * GT + ((Math.round(s.theta * GT / TAU) % GT) + GT) % GT;
      for (let q = 0; q < 2 && route.next[k]! >= 0; q++) k = route.next[k]!;
      let dx = route.pos[k * 3]! - c.x, dy = route.pos[k * 3 + 1]! - c.y, dz = route.pos[k * 3 + 2]! - c.z;
      if (route.cost[k] === 0) { dx = q0.x - c.x; dy = q0.y - c.y; dz = q0.z - c.z; }
      let l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= l; dy /= l; dz /= l;
      // When the beast rolls, walk round the barrel towards the new top.
      const lean = (route.seal && Math.abs(q0.z - c.z) < 35 ? 0 : 1) * clamp((0.86 - c.ux * dsin(s.theta) - c.uy * dcos(s.theta)) * (c.uz > 0.7 ? 0 : 2.4), 0, 1.6);
      if (lean > 0) {
        const cx = c.ux * dcos(s.theta) - c.uy * dsin(s.theta), sg = cx > 0 ? 1 : -1;
        dx += sg * dcos(s.theta) * lean; dy -= sg * dsin(s.theta) * lean;
      }
      if (dodge > c.tick) { const e = dodgeDir; dx += e * dcos(s.theta) * 1.5; dy -= e * dsin(s.theta) * 1.5; dz *= 0.3; }
      // Undo the slope rotation the climber applies, then read off the heading.
      const dn = dx * s.nx + dy * s.ny + dz * s.nz; dx -= dn * s.nx; dy -= dn * s.ny; dz -= dn * s.nz;
      const du = (dx * c.ux + dy * c.uy + dz * c.uz) / Math.max(0.15, 1 + nu);
      if (c.mode === 'ground' || c.mode === 'climb') { dx -= du * (c.ux + s.nx); dy -= du * (c.uy + s.ny); dz -= du * (c.uz + s.nz); }
      let fx = -c.uz * c.ux, fy = -c.uz * c.uy, fz = 1 - c.uz * c.uz; l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= l; fy /= l; fz /= l;
      const rx = fy * c.uz - fz * c.uy, ry = fz * c.ux - fx * c.uz, rz = fx * c.uy - fy * c.ux;
      const a = datan2(dx * rx + dy * ry + dz * rz, dx * fx + dy * fy + dz * fz);
      last = 1 + ((Math.round(a * HEADINGS / TAU) % HEADINGS) + HEADINGS) % HEADINGS;
    }
    inp.heading = last;
    if (c.tick - stuckTick > 260 && dodge < c.tick) { dodge = c.tick + 50 + rng.int(0, 50); dodgeDir = rng.chance(0.5) ? 1 : -1; stuckTick = c.tick - 120; inp.jump = c.mode === 'ground'; }
    // Rope whenever it buys real ground.
    if ((c.mode === 'ground' || c.mode === 'climb') && c.tick > hookTry && soon > 1.5 && c.stamina > 30 && c.cool === 0) {
      hookTry = c.tick + 15;
      let best = -1, gain = 13;
      for (let i = 0; i < b.anchors.length; i++) {
        const a = b.anchors[i]!, dz = a.z - c.z;
        if (dz < 9 || dz > 56 || a.z > (route.seal ? q0.z - 4 : b.heart.z - 12) || !canHook(w, c, i)) continue;
        const score = dz - Math.abs(a.x - c.x) * 0.5;
        if (score > gain) { gain = score; best = i; }
      }
      inp.hook = best;
    }
    return inp;
  };
  function wallAhead(c: Climber): boolean {
    const q = newSurface();
    for (const d of [2.5, 5]) {
      const z = c.z + d, th = s.theta, R = sampleRadius(b, z, th);
      surfaceAt(b, dsin(th) * R, dcos(th) * R, z, q);
      if (q.nx * c.ux + q.ny * c.uy + q.nz * c.uz < 0.62) return true;
    }
    return false;
  }
}
