import * as THREE from 'three/webgpu';
import { NT, sampleRadius, UNIT } from '../sim/beast.ts';
import type { Beast, Prop } from '../sim/beast.ts';
import { makeRng } from '../sim/dmath.ts';
import type { Rng } from '../sim/dmath.ts';
import { neckSpan } from '../sim/pose.ts';
import type { Env } from './env.ts';
import { shapeFor, sweep, TALL } from './shapes.ts';
import { Skin, T, toView } from './skin.ts';
import type { N } from './skin.ts';

type V3 = [number, number, number];
/** Free-form anatomy in body space, with weights for sway and for the jaw. */
class Flesh {
  pos: number[] = []; nor: number[] = []; col: number[] = []; glow: number[] = []; move: number[] = []; idx: number[] = [];
  add(g: THREE.BufferGeometry, color: THREE.Color, glow = 0, move: (p: V3) => [number, number, number] = () => [0, 0, 0], tint?: (p: V3) => number): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), at = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      const q: V3 = [p.getX(i), p.getY(i), p.getZ(i)], k = tint ? tint(q) : 1;
      this.pos.push(...q); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(color.r * k, color.g * k, color.b * k); this.glow.push(glow); this.move.push(...move(q));
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(at + g.index.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(at + i);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['glow', this.glow, 1], ['aMove', this.move, 3]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a as number[], n));
    g.setIndex(this.idx); return g;
  }
}

export interface ViewOptions { shadows: boolean; coarse: boolean; lean?: boolean; bare?: boolean }
export class BeastView {
  readonly group = new THREE.Group(); readonly skin: Skin; readonly beast: Beast;
  readonly offset = T.uniform(new THREE.Vector3()); readonly life = T.uniform(1); readonly gold = T.uniform(0); readonly jaw = T.uniform(0.12);
  readonly beat = T.uniform(0); readonly broken = T.uniform(new THREE.Vector4()); readonly broken5 = T.uniform(0); readonly found = T.uniform(new THREE.Vector3());
  readonly glowCol: N; private env: Env;
  private disposables: { dispose(): void }[] = [];

  constructor(beast: Beast, env: Env, opt: ViewOptions) {
    this.beast = beast; this.env = env; this.skin = new Skin(beast.sk.dz);
    const g = beast.g;
    this.glowCol = T.mix(T.uniform(new THREE.Color().setHSL(g.glow, 0.9, 0.55)), T.uniform(new THREE.Color(0xffc65a)), this.gold);
    this.body(opt); this.anatomy(opt); if (!opt.bare) { this.props(opt); this.beams(); }
  }
  private place(p: N): N { return this.skin.point(p).add(this.offset); }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, shadows: boolean): THREE.Mesh {
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.castShadow = shadows; o.receiveShadow = shadows; this.group.add(o); this.disposables.push(g, m); return o;
  }

  private body(opt: ViewOptions): void {
    const b = this.beast, g = b.g, si = opt.coarse ? 2 : 1, sj = opt.coarse || opt.lean ? 2 : 1, rows = Math.floor((b.nz - 1) / si) + 1, cols = NT / sj;
    const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3), mat = new Float32Array(rows * cols * 2);
    const R = (i: number, j: number) => b.radius[Math.max(0, Math.min(b.nz - 1, i)) * NT + ((j % NT) + NT) % NT]! / UNIT;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const zi = i * si, tj = j * sj, th = tj * Math.PI * 2 / NT, r = R(zi, tj), s = Math.sin(th), c = Math.cos(th), k = (i * cols + j);
      const gz = (R(zi + 1, tj) - R(zi - 1, tj)) / 2, gt = (R(zi, tj + 1) - R(zi, tj - 1)) / (2 * Math.PI * 2 / NT) / Math.max(1, r), l = 1 / Math.sqrt(1 + gz * gz + gt * gt);
      pos.set([s * r, c * r, zi], k * 3); nor.set([(s - gt * c) * l, (c + gt * s) * l, -gz * l], k * 3);
      mat[k * 2] = b.moss[zi * NT + tj]! / 255; mat[k * 2 + 1] = b.armor[zi * NT + tj]! / 255;
    }
    const idx = new Uint32Array((rows - 1) * cols * 6); let o = 0;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) { const a = i * cols + j, d = i * cols + (j + 1) % cols; idx.set([a, a + cols, d, d, a + cols, d + cols], o); o += 6; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));

    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
    const rest = T.varying(T.positionGeometry, 'vRest'), wn = T.varying(this.skin.dir(T.positionGeometry.z, T.normalGeometry), 'vBodyN'), am = T.varying(T.attribute('aMat', 'vec2'), 'vMat');
    m.positionNode = this.place(T.positionGeometry);
    const hide = new THREE.Color().setHSL(g.hue, g.sat, 0.1 + g.dark * 0.22), pale = new THREE.Color().setHSL((g.hue + 0.06) % 1, g.sat * 0.6, 0.42), bone = new THREE.Color().setHSL((g.accent * 0.12 + 0.05) % 1, 0.24, 0.5);
    const mossy = new THREE.Color().setHSL(0.24 + g.accent * 0.12, 0.42, 0.24), mossy2 = new THREE.Color().setHSL(0.2 + g.accent * 0.1, 0.5, 0.36);
    const C = (c: THREE.Color) => T.vec3(c.r, c.g, c.b);
    const n1 = T.mx_noise_float(rest.mul(0.055)), n2 = T.mx_noise_float(rest.mul(0.31).add(7)), n3 = T.mx_noise_float(rest.mul(1.7));
    m.normalNode = T.Fn(() => { const b3 = T.mx_noise_vec3(rest.mul(0.85)).mul(0.3).add(T.mx_noise_vec3(rest.mul(3.1)).mul(0.16)); return toView(wn.normalize().add(b3.mul(T.cameraPosition.sub(T.positionWorld).length().div(-170).exp())).normalize()); })();
    const close = T.cameraPosition.sub(T.positionWorld).length().div(-28).exp();
    m.colorNode = T.Fn(() => {
      const up = wn.y, belly = T.smoothstep(0.1, -0.7, rest.y.div(rest.xy.length().max(1)));
      const c = T.mix(C(hide), C(pale), n1.mul(0.35).add(n2.mul(0.25)).add(0.22).clamp(0, 1)).toVar();
      c.assign(T.mix(c, C(pale).mul(1.15), belly.mul(0.55)));
      // Scale plates: dark seams between rows.
      const row = rest.z.mul(0.42), th = T.atan(rest.x, rest.y).mul(9), cell = T.vec2(th.add(row.floor().mod(2).mul(0.5)), row).fract().sub(0.5).abs(), seam = T.smoothstep(0.33, 0.49, cell.x.max(cell.y));
      c.mulAssign(seam.mul(0.34).oneMinus());
      const arm = T.smoothstep(0.42, 0.72, am.y.add(n2.mul(0.18)));
      c.assign(T.mix(c, C(bone).mul(n3.mul(0.2).add(0.85)).mul(seam.mul(0.4).oneMinus()), arm.mul(0.85)));
      const ms = T.smoothstep(0.42, 0.68, am.x.add(n2.mul(0.35)).add(n3.mul(0.12))).mul(T.smoothstep(0.15, 0.6, up));
      const blade = T.mx_noise_float(rest.mul(T.vec3(6.5, 6.5, 5))); c.assign(T.mix(c, T.mix(C(mossy), C(mossy2), n3.mul(0.6).add(0.5)).mul(blade.mul(0.45).mul(close).add(1)), ms.mul(0.92)));
      const wet = T.smoothstep(9, 1, T.positionWorld.y); c.mulAssign(wet.mul(0.5).oneMinus());
      return T.mix(c.mul(0.32).add(0.05), c, this.life.mul(0.8).add(0.2)).mul(n3.mul(0.16).add(1)).mul(T.mx_noise_float(rest.mul(4.3)).mul(0.3).mul(close).add(1));
    })();
    m.roughnessNode = T.mix(T.float(0.88), T.float(0.35), T.smoothstep(8, 0, T.positionWorld.y).max(this.env.rain.mul(0.35)));
    // Veins carry a pulse from the tail towards the heart.
    m.emissiveNode = T.Fn(() => {
      const w = T.mx_noise_float(rest.mul(T.vec3(0.07, 0.07, 0.035)).add(31)).abs(), line = T.smoothstep(0.011, 0.002, w.add(n3.mul(0.003))).add(T.smoothstep(0.045, 0.0, w).mul(0.16)).mul(T.smoothstep(-0.05, 0.3, n1.add(0.1)));
      const pulse = rest.z.mul(0.018).sub(this.beat).fract().oneMinus().pow(5).mul(1.5).add(0.22);
      const near = T.smoothstep(150, 10, rest.z.sub(b.heart.z).abs()).mul(0.8).add(0.55);
      return this.glowCol.mul(line).mul(pulse).mul(near).mul(this.life).mul(1.5);
    })();
    this.mesh(geo, m, opt.shadows);
  }

  private anatomy(opt: ViewOptions): void {
    const b = this.beast, g = b.g, f = new Flesh(), r = makeRng(g.seed ^ 0x3c6ef372), { a: neckA, b: neckB } = neckSpan(g);
    const hide = new THREE.Color().setHSL(g.hue, g.sat, 0.12 + g.dark * 0.2), fin = new THREE.Color().setHSL((g.hue + 0.04) % 1, Math.min(1, g.sat + 0.15), 0.3), bone = new THREE.Color().setHSL(0.1, 0.25, 0.68), dark = new THREE.Color(0x1b1512), glow = new THREE.Color().setHSL(g.glow, 0.9, 0.6);
    const R = (z: number, th = 0) => sampleRadius(b, z, th), skull = neckB + 62, H = g.length - skull;
    for (const s of [-1, 1]) {
      // Horns sweep back over the crown.
      for (let k = 0; k < g.horns; k++) {
        const th = s * (0.35 + k * 0.32), z0 = skull + H * (0.24 - k * 0.05), r0 = R(z0, th) - 2, len = r.range(34, 58) * (1 - k * 0.17), curl = r.range(0.5, 1.3);
        f.add(sweep((t) => [Math.sin(th) * (r0 + len * 0.75 * t) + s * 7 * t * t, Math.cos(th) * r0 + len * (0.75 * t - 0.15 * curl * t * t), z0 - len * curl * 0.9 * t * t], (t) => 3.6 * (1 - t) ** 0.8 * (1 - k * 0.12) + 0.05, (t) => 3.2 * (1 - t) ** 0.8 * (1 - k * 0.12) + 0.05, 22, 9), bone, 0, undefined, (p) => 0.72 + 0.28 * Math.sin(p[1] * 1.9));
      }
      // Eyes, each under a brow.
      for (let k = 0; k < g.eyes; k++) {
        const th = s * (0.95 + (k % 2) * 0.26), z = skull + H * (0.4 + 0.085 * k), rr = R(z, th), size = (k ? 1.9 : 3.3) * (g.neckGirth / 22), c: V3 = [Math.sin(th) * rr, Math.cos(th) * rr, z];
        f.add(new THREE.SphereGeometry(size, 18, 12).scale(1, 1, 1.35).translate(...c), glow, 2.6);
        f.add(new THREE.SphereGeometry(size * 0.55, 12, 8).scale(0.5, 1.3, 0.6).translate(c[0] + Math.sin(th) * size * 0.72, c[1] + Math.cos(th) * size * 0.72, z + size * 0.4), dark);
        f.add(sweep((t) => [c[0] * 1.03 + Math.sin(th) * size * 0.5, c[1] + size * (1.0 + 0.35 * Math.sin(t * Math.PI)), z + (t - 0.5) * size * 4.2], (t) => size * 0.85 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) + 0.1, (t) => size * 0.5 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) + 0.1, 10, 7), hide);
      }
      // Gill frills beside the skull.
      for (let k = 0; k < 4; k++) { const z0 = skull - 4 - k * 7, rr = R(z0, s * 1.4); f.add(sweep((t) => [s * (rr - 2 + 17 * t * (1 - k * 0.12)), 4 - k * 2 + 9 * t * t, z0 - 24 * t], (t) => 0.7 * (1 - t) + 0.1, (t) => 4 * Math.sin(Math.PI * (0.15 + 0.85 * t)) + 0.2, 10, 7), fin, 0.08, (p) => [Math.max(0, Math.abs(p[0]) - rr) * 0.12, k, 0]); }
      // Fins, flukes or legs along the flanks.
      for (let k = 0; k < g.fins; k++) {
        const z0 = 130 + (neckA - 200) * (g.fins === 1 ? 0.5 : k / (g.fins - 1)), rr = R(z0, s * 1.8), len = g.girth * r.range(1.7, 2.5), wide = g.girth * r.range(0.42, 0.62);
        f.add(sweep((t) => [s * (rr * 0.85 + len * t), -rr * 0.32 - len * 0.16 * Math.sin(t * 2.4), z0 - len * 0.62 * t * t], (t) => wide * Math.sin(Math.PI * (0.22 + 0.76 * t)) ** 0.8 + 0.3, (t) => g.girth * 0.12 * (1 - t) + 0.4, 18, 10), fin, 0, (p) => { const w = Math.max(0, Math.abs(p[0]) - rr * 0.85) / len; return [w * w * g.girth * 0.7, z0 * 0.013, 0]; }, (p) => 0.75 + 0.25 * Math.sin(p[2] * 1.3));
      }
      f.add(sweep((t) => [s * 58 * t, 1.5 * Math.sin(t * 3), 8 - 34 * t * t], (t) => 15 * Math.sin(Math.PI * (0.3 + 0.68 * t)) + 0.2, (t) => 2.6 * (1 - t) + 0.25, 16, 9), fin, 0, (p) => [Math.abs(p[0]) * 0.09, 0, 0]);
      for (let k = 0; k < g.tentacles; k++) {
        const z0 = skull + H * (0.1 + 0.05 * k), rr = R(z0, s * 2.4), len = r.range(70, 130), ph = r() * 6;
        f.add(sweep((t) => [s * (rr * 0.7 + len * 0.28 * t + 6 * Math.sin(t * 5 + ph)), -rr * 0.7 - len * 0.8 * t, z0 + len * 0.22 * Math.sin(t * 3 + ph)], (t) => 2.6 * (1 - t) + 0.12, (t) => 2.6 * (1 - t) + 0.12, 26, 7), fin, 0.05, (p) => { const w = Math.max(0, -p[1] - rr * 0.7) / len; return [w * 13, ph + w * 3, 0]; });
      }
      // Ribs cage the heart.
      for (let k = 0; k < 6; k++) {
        const z0 = b.heart.z - 12 + k * 5, h = 17 - Math.abs(k - 2.5) * 1.8, y0 = R(z0, s * 11 / g.neckGirth) * Math.cos(11 / g.neckGirth);
        f.add(sweep((t) => [s * (11 + 3.2 * Math.sin(t * Math.PI) - 7.5 * t * t), y0 - 1 + h * t, z0 + 1.5 * t], (t) => 1.05 * (1 - t) ** 0.7 + 0.08, (t) => 1.05 * (1 - t) ** 0.7 + 0.08, 14, 8), bone, 0, undefined, (p) => 0.8 + 0.2 * Math.sin(p[1] * 2));
      }
    }
    // Lower jaw with teeth, hinged under the skull.
    const hz = skull + H * 0.42, jr = R(hz, Math.PI), hingeW = (p: V3) => Math.max(0, p[2] - hz) * 0.75;
    f.add(sweep((t) => [0, -jr * 0.92 + 2.2 * t * t * 4, hz - 6 + (H * 0.56 + 4) * t], (t) => g.neckGirth * 0.72 * Math.sqrt(Math.max(0, 1 - t ** 3)) + 0.2, (t) => g.neckGirth * 0.26 * (1 - 0.6 * t) + 0.2, 16, 12), hide, 0, (p) => [0, 0, hingeW(p)]);
    for (let k = 0; k < 9; k++) for (const s of [-1, 1]) {
      const t = 0.25 + k * 0.08, z = hz - 6 + (H * 0.56 + 4) * t, x = s * g.neckGirth * 0.62 * Math.sqrt(1 - t ** 3), y = -jr * 0.92 + 8.8 * t * t, h = r.range(5, 9);
      f.add(new THREE.ConeGeometry(1.25, h, 6).translate(x, y + h * 0.5, z), bone, 0, (p) => [0, 0, hingeW(p)]);
      f.add(new THREE.ConeGeometry(1.25, h, 6).rotateX(Math.PI).translate(x * 0.95, -R(z, Math.PI) * 0.6 - h * 0.3, z + 2), bone);
    }
    const geo = f.build(), m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, side: THREE.DoubleSide });
    const mv = T.attribute('aMove', 'vec3'), wave = this.env.time.mul(0.8).add(mv.y).sin().mul(mv.x);
    const p = T.positionGeometry.add(T.vec3(0, wave.sub(mv.z.mul(this.jaw)), wave.mul(0.25)));
    m.positionNode = this.place(p);
    const wn = T.varying(this.skin.dir(T.positionGeometry.z, T.normalGeometry), 'vFleshN'), col = T.varying(T.attribute('color', 'vec3'), 'vFleshC'), gl = T.varying(T.attribute('glow', 'float'), 'vFleshG'), rp = T.varying(T.positionGeometry, 'vFleshR');
    m.normalNode = T.Fn(() => toView(wn.normalize().add(T.mx_noise_vec3(rp.mul(0.7)).mul(0.22)).normalize()).mul(T.select(T.frontFacing, 1, -1)))();
    m.colorNode = col.mul(T.mx_noise_float(rp.mul(0.4)).mul(0.35).add(0.95)).mul(this.life.mul(0.6).add(0.4));
    m.emissiveNode = T.mix(col, this.glowCol, 0.5).mul(gl).mul(this.life);
    this.mesh(geo, m, opt.shadows);

    // The heart itself.
    const hm = new THREE.MeshStandardNodeMaterial({ roughness: 0.4 });
    const hp = T.positionGeometry, thump = this.beat.fract().mul(Math.PI * 2).sin().max(0).pow(3), lump = T.mx_noise_float(hp.mul(1.3).add(3)).mul(0.35).add(1);
    hm.positionNode = this.place(T.vec3(b.heart.x, b.heart.y, b.heart.z).add(hp.mul(lump).mul(thump.mul(0.14).add(1))));
    hm.colorNode = T.vec3(0.35, 0.05, 0.07); hm.normalNode = toView(this.skin.dir(T.float(b.heart.z), T.normalGeometry));
    hm.emissiveNode = this.glowCol.mul(T.smoothstep(0.12, 0.0, T.mx_noise_float(T.varying(hp, 'vHeartP').mul(1.1)).abs()).mul(2.2).add(0.7)).mul(thump.mul(1.3).add(0.6)).mul(this.life);
    this.mesh(new THREE.SphereGeometry(3.3, 40, 28), hm, false);
  }

  private props(opt: ViewOptions): void {
    const groups = new Map<Prop['kind'], Prop[]>();
    for (const p of this.beast.props) { if (p.kind === 'rib') continue; const l = groups.get(p.kind); if (l) l.push(p); else groups.set(p.kind, [p]); }
    const r: Rng = makeRng(5);
    for (const [kind, list] of groups) {
      const geo = shapeFor(kind), n = list.length, a = new Float32Array(n * 4), ax = new Float32Array(n * 4), sc = new Float32Array(n * 3);
      list.forEach((p, i) => { a.set([p.x - p.ax * 0.5, p.y - p.ay * 0.5, p.z - p.az * 0.5, p.seed], i * 4); ax.set([p.ax, p.ay, p.az, kind === 'spine' ? 0 : p.spin], i * 4); sc.set([p.size, TALL[kind] ? p.height : p.size, i], i * 3); });
      geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('iAx', new THREE.InstancedBufferAttribute(ax, 4)); geo.setAttribute('iSc', new THREE.InstancedBufferAttribute(sc, 3)); geo.instanceCount = n;
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, side: kind === 'mast' || kind === 'barnacle' ? THREE.DoubleSide : THREE.FrontSide });
      const iP = T.attribute('iPos', 'vec4'), iA = T.attribute('iAx', 'vec4'), iS = T.attribute('iSc', 'vec3'), y = iA.xyz;
      // Basis: y along the prop's axis, z as close to the head as the axis allows, then a spin.
      const x0 = y.cross(T.vec3(0, 0, 1)).normalize(), z0 = x0.cross(y), c = iA.w.cos(), s = iA.w.sin(), X = x0.mul(c).add(z0.mul(s)), Z = z0.mul(c).sub(x0.mul(s));
      const L = T.positionGeometry.mul(T.vec3(iS.x, iS.y, iS.x)).toVar();
      const bend = kind === 'tree' ? this.env.time.mul(1.3).add(iP.w.mul(20)).sin().mul(0.05).mul(L.y).mul(this.env.wave) : T.float(0);
      const hover = kind === 'relic' || kind === 'shrine' ? T.attribute('glow', 'float').min(1).mul(this.env.time.mul(1.6).add(iP.w.mul(9)).sin()).mul(0.14) : T.float(0);
      const rest = iP.xyz.add(X.mul(L.x.add(bend))).add(y.mul(L.y.add(hover))).add(Z.mul(L.z.add(bend)));
      m.positionNode = this.place(rest);
      const nl = T.normalGeometry.div(T.vec3(iS.x, iS.y, iS.x)).normalize();
      m.normalNode = toView(T.varying(this.skin.dir(iP.z, X.mul(nl.x).add(y.mul(nl.y)).add(Z.mul(nl.z))), 'vPropN_' + kind).normalize());
      const col = T.varying(T.attribute('color', 'vec3'), 'vPropC_' + kind), gl = T.varying(T.attribute('glow', 'float'), 'vPropG_' + kind), sd = T.varying(iP.w, 'vPropS_' + kind), k = T.varying(iS.z, 'vPropI_' + kind);
      // Dissolve whatever stands between the camera and the climber.
      if (kind !== 'seal' && kind !== 'rock') m.maskNode = T.cameraPosition.sub(T.positionWorld).length().sub(2.2).div(5).greaterThan(T.interleavedGradientNoise(T.screenCoordinate.xy));
      m.colorNode = col.mul(kind === 'tree' ? 1.75 : 1).mul(sd.mul(0.5).add(0.72)).mul(T.vec3(1, sd.mul(7).fract().mul(0.16).add(0.92), sd.mul(13).fract().mul(0.22).add(0.86)));
      let on: N = T.float(1);
      if (kind === 'house' || kind === 'tower') on = T.hash(sd.mul(997)).greaterThan(0.3).select(1.6, 0.25);
      if (kind === 'seal') on = k.lessThan(3.5).select(T.vec4(k.sub(0).abs().lessThan(0.5).select(1, 0), k.sub(1).abs().lessThan(0.5).select(1, 0), k.sub(2).abs().lessThan(0.5).select(1, 0), k.sub(3).abs().lessThan(0.5).select(1, 0)).dot(this.broken), this.broken5).oneMinus().mul(this.env.time.mul(3).sin().mul(0.25).add(1));
      if (kind === 'relic') on = T.vec3(k.lessThan(0.5).select(1, 0), k.sub(1).abs().lessThan(0.5).select(1, 0), k.greaterThan(1.5).select(1, 0)).dot(this.found).oneMinus();
      m.emissiveNode = col.mul(gl).mul(on).mul(1.35);
      this.mesh(geo, m, opt.shadows && kind !== 'vent');
    }
    void r;
  }

  /** Shafts of light that mark unbroken seals from far away. */
  private beams(): void {
    const seals = this.beast.seals, g = new THREE.InstancedBufferGeometry(), c = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    g.setIndex(c.index); g.setAttribute('position', c.getAttribute('position')); g.instanceCount = seals.length;
    const a = new Float32Array(seals.length * 4); seals.forEach((s, i) => a.set([s.x, s.y, s.z, i], i * 4)); g.setAttribute('iPos', new THREE.InstancedBufferAttribute(a, 4));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const iP = T.attribute('iPos', 'vec4'), h = T.positionGeometry.y.add(0.5), foot = this.place(iP.xyz);
    m.positionNode = foot.add(T.vec3(T.positionGeometry.x.mul(1.3), h.mul(130), T.positionGeometry.z.mul(1.3)));
    const on = iP.w.greaterThan(3.5).select(this.broken5, T.vec4(iP.w.lessThan(0.5).select(1, 0), iP.w.sub(1).abs().lessThan(0.5).select(1, 0), iP.w.sub(2).abs().lessThan(0.5).select(1, 0), iP.w.sub(3).abs().lessThan(0.5).select(1, 0)).dot(this.broken)).oneMinus();
    m.colorNode = T.vec3(1, 0.42, 0.25); m.opacityNode = T.varying(h.oneMinus().pow(2).mul(on).mul(0.3).mul(T.smoothstep(12, 60, foot.sub(T.cameraPosition).length())), 'vBeam');
    const o = this.mesh(g, m, false); o.renderOrder = 4;
  }
  setProgress(seals: number, relics: number): void {
    this.broken.value.set(seals & 1, (seals >> 1) & 1, (seals >> 2) & 1, (seals >> 3) & 1); this.broken5.value = (seals >> 4) & 1;
    this.found.value.set(relics & 1, (relics >> 1) & 1, (relics >> 2) & 1);
  }
  /** Distance from a sea point to the hull, for foam. Node-count is coarse on purpose. */
  hull(): (xz: N) => N {
    const S = 26, pts = Array.from({ length: S }, () => new THREE.Vector4(1e5, 0, 1e5, 0)), u = T.uniformArray(pts, 'vec4');
    this.hullPts = pts;
    return (xz: N) => T.Fn(() => {
      const best = T.float(9999).toVar();
      T.Loop(S - 1, ({ i }: { i: N }) => {
        const a = u.element(i), b = u.element(i.add(1)), ab = b.xz.sub(a.xz), t = xz.sub(a.xz).dot(ab).div(ab.dot(ab).max(0.01)).clamp(0, 1);
        best.assign(best.min(xz.sub(a.xz.add(ab.mul(t))).length().sub(T.mix(a.w, b.w, t))));
      });
      return best;
    })();
  }
  private hullPts: THREE.Vector4[] = [];
  update(): void {
    this.skin.flush();
    const d = this.skin.data, L = this.beast.g.length, S = this.hullPts.length;
    for (let i = 0; i < S; i++) {
      const z = i / (S - 1) * (L - 60) + 5, k = Math.min(128, Math.round(z / this.skin.dz)) * 16, r = sampleRadius(this.beast, z, Math.PI / 2), y = d[k + 1]!;
      this.hullPts[i]!.set(d[k]! + this.offset.value.x, 0, d[k + 2]! + this.offset.value.z, Math.abs(y) < r ? Math.sqrt(r * r - y * y) : -60);
    }
  }
  dispose(): void { for (const x of this.disposables) x.dispose(); this.group.removeFromParent(); }
}
