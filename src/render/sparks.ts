import * as THREE from 'three/webgpu';
import { T } from './skin.ts';

/** Pooled billboards for spray, dust, embers and light. */
export class Sparks {
  readonly mesh: THREE.Mesh; private n: number; private p: Float32Array; private c: Float32Array; private v: Float32Array; private life: Float32Array; private next = 0; private ap: THREE.InstancedBufferAttribute; private ac: THREE.InstancedBufferAttribute;
  constructor(n: number) {
    this.n = n; this.p = new Float32Array(n * 4); this.c = new Float32Array(n * 4); this.v = new Float32Array(n * 5); this.life = new Float32Array(n * 2);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
    this.ap = new THREE.InstancedBufferAttribute(this.p, 4); this.ac = new THREE.InstancedBufferAttribute(this.c, 4); this.ap.setUsage(THREE.DynamicDrawUsage); this.ac.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', this.ap); g.setAttribute('iC', this.ac);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const iP = T.attribute('iP', 'vec4'), q = T.positionGeometry, w = T.cameraWorldMatrix;
    m.positionNode = iP.xyz.add(w.element(0).xyz.mul(q.x.mul(iP.w))).add(w.element(1).xyz.mul(q.y.mul(iP.w)));
    const iC = T.varying(T.attribute('iC', 'vec4'), 'vSpark'), uv = T.varying(q.xy, 'vSparkUv');
    m.colorNode = iC.xyz; m.opacityNode = T.smoothstep(1, 0.1, uv.length()).mul(iC.w);
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, col: THREE.Color, alpha: number, gravity: number): void {
    const i = this.next; this.next = (i + 1) % this.n;
    this.p.set([x, y, z, size], i * 4); this.c.set([col.r, col.g, col.b, alpha], i * 4); this.v.set([vx, vy, vz, grow, gravity], i * 5); this.life.set([life, life], i * 2);
    this.alpha[i] = alpha;
  }
  private alpha: number[] = [];
  burst(at: THREE.Vector3, count: number, speed: number, size: number, life: number, col: THREE.Color, alpha: number, gravity: number, up = 0.5): void {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.28, b = Math.random() * 2 - 1, r = Math.sqrt(1 - b * b), s = speed * (0.4 + Math.random() * 0.8); this.emit(at.x, at.y, at.z, Math.cos(a) * r * s, (b * (1 - up) + up) * s, Math.sin(a) * r * s, size * (0.5 + Math.random()), size * 0.8, life * (0.6 + Math.random() * 0.7), col, alpha, gravity); }
  }
  update(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      const l = this.life[i * 2]!; if (l <= 0) { this.p[i * 4 + 3] = 0; continue; }
      const k = l - dt, a = i * 5, b = i * 4; this.life[i * 2] = k; this.v[a + 1]! -= this.v[a + 4]! * dt;
      this.p[b]! += this.v[a]! * dt; this.p[b + 1]! += this.v[a + 1]! * dt; this.p[b + 2]! += this.v[a + 2]! * dt; this.p[b + 3]! += this.v[a + 3]! * dt;
      const q = k / this.life[i * 2 + 1]!; this.c[b + 3] = this.alpha[i]! * Math.min(1, q * 1.6) * Math.min(1, (1 - q) * 8);
    }
    this.ap.needsUpdate = true; this.ac.needsUpdate = true;
  }
}
/** Seabirds wheeling around the beast. */
export function makeBirds(time: unknown, centre: unknown, count: number): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.5, -1.5, 0, -0.2, 0, 0, -0.4, 0, 0, 0.5, 0, 0, -0.4, 1.5, 0, -0.2], 3));
  const s = new Float32Array(count * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random(); g.setAttribute('iS', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = count;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), S = T.attribute('iS', 'vec4'), t = time as typeof T, p = T.positionGeometry;
  const a = t.mul(S.x.mul(0.12).add(0.1)).add(S.y.mul(6.28)), r = S.z.mul(130).add(45), flap = t.mul(S.x.mul(3).add(6)).add(S.y.mul(30)).sin().mul(p.x.abs()).mul(0.55);
  const f = T.vec3(a.sin().negate(), 0, a.cos()), side = T.vec3(a.cos(), 0.35, a.sin());
  m.positionNode = (centre as typeof T).add(T.vec3(a.cos().mul(r), S.w.mul(70).sub(20).add(a.mul(2).sin().mul(9)), a.sin().mul(r))).add(side.mul(p.x.mul(0.8))).add(f.mul(p.z.mul(1.4))).add(T.vec3(0, flap, 0));
  m.colorNode = T.vec3(0.82, 0.84, 0.86);
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o;
}
