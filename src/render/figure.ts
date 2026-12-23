import * as THREE from 'three/webgpu';
import type { Mode } from '../sim/climber.ts';
import { T } from './skin.ts';

/** The climber: a hooded figure animated from its state, with a scarf simulated as a short rope. */
export class Figure {
  readonly root = new THREE.Group(); private body = new THREE.Group(); private legs: THREE.Group[] = []; private arms: THREE.Group[] = [];
  private scarf: THREE.Mesh; private pts = Array.from({ length: 9 }, () => new THREE.Vector3()); private old = Array.from({ length: 9 }, () => new THREE.Vector3());
  readonly rope: THREE.Mesh; private phase = 0; private q = new THREE.Quaternion(); private m = new THREE.Matrix4(); private started = false;
  constructor(ghost: boolean, colour = 0xd8412f) {
    const mk = (c: number, em = 0) => { const m = new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.8 }); if (ghost) { m.transparent = true; m.opacity = 0.4; m.emissive = new THREE.Color(colour); m.emissiveIntensity = 1.1; m.depthWrite = false; } else if (em) { m.emissive = new THREE.Color(c); m.emissiveIntensity = em; } return m; };
    const cloth = mk(0x2f3e4e), skin = mk(0xd9a982), leather = mk(0x4b3425), red = mk(colour, 0.35), brass = mk(0xd6a957, 0.4);
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !ghost; p.add(o); return o; };
    add(this.body, new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), cloth, 0, 1.12); add(this.body, new THREE.ConeGeometry(0.36, 0.8, 10, 1, true), cloth, 0, 0.98, -0.03);
    add(this.body, new THREE.CylinderGeometry(0.225, 0.225, 0.09, 10), leather, 0, 0.92); add(this.body, new THREE.SphereGeometry(0.17, 14, 10), skin, 0, 1.62, 0.02);
    const hood = add(this.body, new THREE.SphereGeometry(0.225, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), red, 0, 1.63, -0.04); hood.rotation.x = -0.35;
    add(this.body, new THREE.TorusGeometry(0.17, 0.06, 6, 12), red, 0, 1.45).rotation.x = Math.PI / 2; add(this.body, new THREE.TorusGeometry(0.15, 0.035, 6, 14), brass, 0.02, 1.15, -0.24); add(this.body, new THREE.BoxGeometry(0.26, 0.34, 0.16), leather, 0, 1.2, -0.24);
    for (const s of [-1, 1]) {
      const l = new THREE.Group(); l.position.set(s * 0.12, 0.86, 0); add(l, new THREE.CapsuleGeometry(0.085, 0.6, 3, 8), leather, 0, -0.4); add(l, new THREE.BoxGeometry(0.15, 0.1, 0.3), leather, 0, -0.8, 0.06); this.body.add(l); this.legs.push(l);
      const a = new THREE.Group(); a.position.set(s * 0.28, 1.38, 0); add(a, new THREE.CapsuleGeometry(0.065, 0.5, 3, 8), cloth, 0, -0.28); add(a, new THREE.SphereGeometry(0.075, 8, 6), skin, 0, -0.6); this.body.add(a); this.arms.push(a);
    }
    this.root.add(this.body);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 2 * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9 * 2 * 3).fill(0.577), 3));
    const idx: number[] = []; for (let i = 0; i < 8; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx);
    const sm = mk(colour, 0.5); sm.side = THREE.DoubleSide; this.scarf = new THREE.Mesh(g, sm); this.scarf.frustumCulled = false;
    const rm = new THREE.MeshStandardNodeMaterial({ color: 0xe6cf9a, roughness: 0.7, emissive: 0x6a4d20 }); rm.colorNode = T.vec3(0.9, 0.78, 0.55); this.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 5), rm); this.rope.visible = false; this.rope.frustumCulled = false;
  }
  addTo(s: THREE.Object3D): void { s.add(this.root, this.scarf, this.rope); }
  set visible(v: boolean) { this.root.visible = this.scarf.visible = v; if (!v) this.rope.visible = false; }
  /** pos: feet in world; up and facing in world; v: speed along the surface. */
  update(pos: THREE.Vector3, up: THREE.Vector3, face: THREE.Vector3, mode: Mode, speed: number, brace: boolean, hook: THREE.Vector3 | null, dt: number, wind: THREE.Vector3): void {
    const x = new THREE.Vector3().crossVectors(up, face); if (x.lengthSq() < 1e-4) x.set(1, 0, 0); x.normalize(); const z = new THREE.Vector3().crossVectors(x, up);
    this.m.makeBasis(x, up, z); this.q.setFromRotationMatrix(this.m);
    if (!this.started) { this.root.quaternion.copy(this.q); for (const p of [...this.pts, ...this.old]) p.copy(pos); this.started = true; }
    this.root.quaternion.slerp(this.q, 1 - Math.exp(-dt * 14)); this.root.position.copy(pos);
    this.phase += dt * (mode === 'climb' ? speed * 2.1 : speed * 1.45);
    const s = Math.sin(this.phase), run = Math.min(1, speed / 6), [L, R] = this.legs as [THREE.Group, THREE.Group], [A, B] = this.arms as [THREE.Group, THREE.Group], k = 1 - Math.exp(-dt * 16);
    const to = (g: THREE.Group, rx: number, rz: number) => { g.rotation.x += (rx - g.rotation.x) * k; g.rotation.z += (rz - g.rotation.z) * k; };
    let lean = 0, drop = 0;
    if (mode === 'climb') { to(L, -0.75 + s * 0.45, 0.2); to(R, -0.75 - s * 0.45, -0.2); to(A, -2.6 - s * 0.45, -0.25); to(B, -2.6 + s * 0.45, 0.25); }
    else if (mode === 'hook') { to(L, 0.5, 0); to(R, 0.15, 0); to(A, -2.9, 0); to(B, -2.7, 0); lean = 0.35; }
    else if (mode === 'air') { to(L, -0.7, 0.05); to(R, 0.35, -0.05); to(A, -0.7, -0.9); to(B, -0.7, 0.9); }
    else if (mode === 'swim') { to(L, s * 0.5, 0); to(R, -s * 0.5, 0); to(A, -1.5 + s, -0.7); to(B, -1.5 - s, 0.7); lean = 0.8; drop = 0.5; }
    else if (brace) { to(L, -1.2, 0.25); to(R, 0.5, -0.25); to(A, -0.9, -0.2); to(B, -0.9, 0.2); lean = 0.55; drop = 0.35; }
    else { to(L, s * 0.95 * run, 0); to(R, -s * 0.95 * run, 0); to(A, -s * 0.8 * run, -0.12); to(B, s * 0.8 * run, 0.12); lean = 0.2 * run; drop = Math.abs(s) * 0.05 * run; }
    this.body.rotation.x += (lean - this.body.rotation.x) * k; this.body.position.y += (-drop - this.body.position.y) * k;
    if (hook) {
      const h = new THREE.Vector3(0, 1.7, 0).applyQuaternion(this.root.quaternion).add(pos), d = hook.clone().sub(h), l = d.length();
      this.rope.visible = this.root.visible; this.rope.position.copy(h).addScaledVector(d, 0.5); this.rope.scale.set(1, l, 1); this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    } else this.rope.visible = false;
    // Scarf: verlet points pulled by wind.
    const root = new THREE.Vector3(0, 1.45, -0.18).applyQuaternion(this.root.quaternion).add(pos), h = Math.min(dt, 1 / 30);
    if (this.pts[0]!.distanceTo(root) > 6) for (let i = 0; i < 9; i++) { this.pts[i]!.copy(root); this.old[i]!.copy(root); }
    this.pts[0]!.copy(root);
    for (let i = 1; i < 9; i++) { const p = this.pts[i]!, o = this.old[i]!, vx = (p.x - o.x) * 0.92, vy = (p.y - o.y) * 0.92, vz = (p.z - o.z) * 0.92; o.copy(p); const g = Math.sin(this.phase * 0.7 + i + performance.now() * 0.006) * 9; p.x += vx + (wind.x + g * 0.4) * h * h; p.y += vy + (wind.y - 7 + g * 0.5) * h * h; p.z += vz + (wind.z + g * 0.4) * h * h; }
    for (let it = 0; it < 4; it++) for (let i = 1; i < 9; i++) { const a = this.pts[i - 1]!, b = this.pts[i]!, d = b.clone().sub(a), l = d.length() || 1e-4; b.addScaledVector(d, (0.17 - l) / l * (i === 1 ? 1 : 0.8)); }
    const P = this.scarf.geometry.getAttribute('position') as THREE.BufferAttribute, sx = x.multiplyScalar(0.085);
    for (let i = 0; i < 9; i++) { const p = this.pts[i]!; P.setXYZ(i * 2, p.x - sx.x, p.y - sx.y, p.z - sx.z); P.setXYZ(i * 2 + 1, p.x + sx.x, p.y + sx.y, p.z + sx.z); }
    P.needsUpdate = true;
  }
}
