import * as THREE from 'three/webgpu';
import type { Prop } from '../sim/beast.ts';

/** Small painted geometry kit: vertex colour plus a glow channel. Props grow along +y from the origin, one unit wide and tall. */
export class Kit {
  pos: number[] = []; nor: number[] = []; col: number[] = []; glow: number[] = []; idx: number[] = [];
  add(g: THREE.BufferGeometry, color: number, glow = 0, fn?: (m: THREE.Matrix4) => void, jitter = 0): this {
    const m = new THREE.Matrix4(); fn?.(m); g.applyMatrix4(m);
    const f = g.index ? g.toNonIndexed() : g, p = f.getAttribute('position'), c = new THREE.Color(color);
    if (jitter) for (let i = 0; i < p.count; i++) { const h = Math.sin(p.getX(i) * 37.1 + p.getY(i) * 71.7 + p.getZ(i) * 13.3) * jitter; p.setXYZ(i, p.getX(i) * (1 + h), p.getY(i) * (1 + h * 0.6), p.getZ(i) * (1 - h)); }
    f.computeVertexNormals(); const n = f.getAttribute('normal'), at = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) { this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(c.r, c.g, c.b); this.glow.push(glow); this.idx.push(at + i); }
    return this;
  }
  build(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    return g;
  }
}
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => (m: THREE.Matrix4) => { m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)); };
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (a: number, b: number, h: number, s = 7) => new THREE.CylinderGeometry(a, b, h, s);
const cone = (r: number, h: number, s = 7) => new THREE.ConeGeometry(r, h, s);

/** Swept tube with an elliptical section; the workhorse for horns, ribs, fins and tentacles. */
export function sweep(path: (t: number) => [number, number, number], w: (t: number) => number, h: (t: number) => number, along: number, around: number, up: [number, number, number] = [0, 1, 0]): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), s = new THREE.Vector3(), u = new THREE.Vector3(...up), n = new THREE.Vector3();
  for (let i = 0; i <= along; i++) {
    const t = i / along; a.set(...path(Math.max(0, t - 0.01))); b.set(...path(Math.min(1, t + 0.01))).sub(a).normalize(); s.crossVectors(b, u).normalize(); n.crossVectors(s, b).normalize();
    const p = path(t);
    for (let j = 0; j <= around; j++) { const q = j / around * Math.PI * 2, x = Math.cos(q) * w(t), y = Math.sin(q) * h(t); pos.push(p[0] + s.x * x + n.x * y, p[1] + s.y * x + n.y * y, p[2] + s.z * x + n.z * y); }
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < around; j++) { const k = i * (around + 1) + j; idx.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export type ShapeKind = Exclude<Prop['kind'], never>;
/** Which props stretch evenly (size,size,size) and which use (size,height,size). */
export const TALL: Partial<Record<Prop['kind'], boolean>> = { tree: true, house: true, tower: true, spine: true, harpoon: true, mast: true, rib: true };

export function shapeFor(kind: Prop['kind']): THREE.InstancedBufferGeometry {
  const k = new Kit();
  switch (kind) {
    case 'tree':
      k.add(cyl(0.05, 0.12, 0.42, 5), 0x4a3526, 0, at(0, 0.18, 0));
      k.add(cone(0.95, 0.42, 7), 0x2f5a3a, 0, at(0, 0.44, 0), 0.05).add(cone(0.74, 0.38, 7), 0x3c6d42, 0, at(0.04, 0.64, 0, 0, 1), 0.05).add(cone(0.46, 0.34, 7), 0x538552, 0, at(0, 0.84, 0, 0, 2), 0.05); break;
    case 'house': {
      k.add(box(1.7, 0.72, 1.5), 0xc9b698, 0, at(0, 0.32, 0)).add(cone(1.32, 0.34, 4), 0x8d4536, 0, at(0, 0.85, 0, 0, Math.PI / 4, 0, 1, 1, 0.92));
      k.add(box(1.76, 0.05, 1.56), 0x6d5138, 0, at(0, 0.36, 0)).add(box(0.22, 0.3, 0.22), 0x7a6a5b, 0, at(0.42, 0.95, 0.2));
      for (const s of [-1, 1]) for (const x of [-0.5, 0, 0.5]) k.add(box(0.2, 0.13, 0.04), 0xffb45a, 1, at(x, 0.52, s * 0.755)).add(box(0.04, 0.13, 0.2), 0xffb45a, 1, at(s * 0.855, 0.52, x * 0.9));
      k.add(box(0.26, 0.24, 0.05), 0x4a2f20, 0, at(0.02, 0.12, 0.76)); break;
    }
    case 'tower':
      k.add(cyl(0.8, 1, 0.8, 9), 0xb8ab97, 0, at(0, 0.38, 0)).add(cyl(1.06, 0.84, 0.05, 9), 0x8a7a66, 0, at(0, 0.8, 0)).add(cyl(0.6, 0.6, 0.1, 9), 0xffc873, 1, at(0, 0.87, 0)).add(cone(1.02, 0.16, 9), 0x3f6f78, 0, at(0, 0.98, 0));
      for (let i = 0; i < 6; i++) k.add(box(0.16, 0.05, 0.12), 0xffb45a, 1, at(Math.cos(i * 1.9) * 0.86, 0.15 + i * 0.1, Math.sin(i * 1.9) * 0.86, 0, -i * 1.9)); break;
    case 'spine':
      k.add(sweep((t) => [0, t, -0.5 * t * t], (t) => 0.36 * (1 - t) + 0.02, (t) => 1.15 * (1 - t) ** 0.8 + 0.02, 10, 8, [0, 0, 1]), 0xd9cdb4);
      k.add(cyl(1.0, 1.35, 0.12, 9), 0x6d5f52, 0, at(0, 0.02, 0), 0.08); break;
    case 'harpoon':
      k.add(cyl(0.45, 0.55, 1, 6), 0x5a4636, 0, at(0, 0.5, 0)).add(new THREE.TorusGeometry(1.5, 0.28, 6, 14), 0xb08d4f, 0.12, at(0, 0.86, 0, 0, 0, 0, 1, 0.07, 1)).add(cyl(0.7, 0.7, 0.05, 6), 0xb9b9b9, 0, at(0, 0.98, 0));
      k.add(box(0.12, 0.2, 2.6), 0x9b3b32, 0, at(0, 0.7, -1.4)); break;
    case 'mast':
      k.add(cyl(0.45, 0.8, 1, 7), 0x6b5139, 0, at(0, 0.5, 0)).add(cyl(0.22, 0.22, 9, 5), 0x6b5139, 0, at(0, 0.78, 0, 0, 0, Math.PI / 2, 1, 1, 0.12)).add(cyl(0.2, 0.2, 6, 5), 0x6b5139, 0, at(0, 0.93, 0, 0, 0, Math.PI / 2, 1, 1, 0.12));
      k.add(new THREE.PlaneGeometry(8, 0.34, 4, 3), 0xb9ad98, 0, at(0.3, 0.6, 0.3), 0.12).add(new THREE.PlaneGeometry(8, 0.34, 4, 3).rotateY(Math.PI), 0xa79b86, 0, at(0.3, 0.6, 0.28), 0.12); break;
    case 'hull':
      k.add(sweep((t) => [0, 0.14 + 0.2 * (2 * t - 1) ** 4, (t - 0.5) * 2], (t) => 0.4 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 4)) + 0.01, (t) => 0.26 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 4)) + 0.02, 14, 10), 0x5e4632);
      k.add(box(0.62, 0.03, 1.5), 0x8a6f50, 0, at(0, 0.37, 0)).add(box(0.44, 0.18, 0.34), 0x77593e, 0, at(0, 0.46, -0.6));
      for (let i = -2; i <= 2; i++) k.add(new THREE.TorusGeometry(0.4, 0.025, 4, 10, Math.PI), 0x46331f, 0, at(0, 0.3, i * 0.3, Math.PI, 0, 0)); break;
    case 'rib':
      k.add(sweep((t) => [-0.52 * Math.sin(t * 1.9) * 9 * 0 - t * t * 9 * 0, t, 0], () => 0.1, () => 0.1, 2, 4), 0xe5dcc6); break;
    case 'rock': k.add(new THREE.IcosahedronGeometry(1, 1), 0x6e6a66, 0, at(0, 0.15, 0, 0, 0, 0, 1, 0.7, 1), 0.16); break;
    case 'barnacle': for (let i = 0; i < 4; i++) k.add(new THREE.CylinderGeometry(0.2, 0.5, 0.7, 7, 1, true), 0xc7c0ae, 0, at(Math.cos(i * 2.1) * 0.55 * Math.min(1, i), 0.25 - i * 0.03, Math.sin(i * 2.1) * 0.55 * Math.min(1, i), 0.1 * i, 0, -0.12 * i, 1 - i * 0.14), 0.05); break;
    case 'vent': k.add(new THREE.TorusGeometry(1, 0.34, 7, 16), 0x7a5c58, 0, at(0, 0.1, 0, Math.PI / 2), 0.05).add(new THREE.CircleGeometry(0.85, 16), 0x7fe7ff, 0.7, at(0, 0.06, 0, -Math.PI / 2)); break;
    case 'shrine':
      for (const s of [-1, 1]) k.add(box(0.7, 4.2, 0.7), 0x9a948a, 0, at(s * 1.5, 2, 0, 0, s * 0.1, s * 0.03), 0.02);
      k.add(box(4.4, 0.7, 0.95), 0x8b857b, 0, at(0, 4.3, 0, 0, 0, 0.03), 0.02).add(box(3.6, 0.35, 0.7), 0x9a948a, 0, at(0, 3.5, 0)).add(new THREE.OctahedronGeometry(0.55, 0), 0x9fe8ff, 1, at(0, 2.3, 0, 0, 0.4)); break;
    case 'relic': k.add(cyl(0.5, 0.75, 0.7, 6), 0x7b756c, 0, at(0, 0.3, 0)).add(new THREE.OctahedronGeometry(0.42, 0), 0xffe08a, 1.6, at(0, 1.5, 0, 0, 0, 0, 1, 1.5, 1)); break;
    case 'seal':
      k.add(cyl(0.5, 0.8, 5, 5), 0x2b2a33, 0, at(0, 2.4, 0), 0.02).add(cone(0.5, 1.1, 5), 0x2b2a33, 0, at(0, 5.45, 0));
      for (let i = 0; i < 4; i++) k.add(new THREE.TorusGeometry(0.86 - i * 0.07, 0.09, 5, 12), 0xff5a3c, 2, at(0, 0.9 + i * 1.15, 0, Math.PI / 2 + 0.15 * (i % 2 ? 1 : -1)));
      for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.5; k.add(cyl(0.09, 0.09, 4.4, 4), 0x51505c, 0, at(Math.cos(a) * 1.5, 1.3, Math.sin(a) * 1.5, Math.sin(a) * 0.85, 0, -Math.cos(a) * -0.85)); } break;
  }
  return k.build();
}
