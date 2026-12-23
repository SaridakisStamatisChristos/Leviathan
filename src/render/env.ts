import * as THREE from 'three/webgpu';
import type { Weather } from '../sim/genome.ts';
import { T } from './skin.ts';
import type { N } from './skin.ts';

export interface Mood { zenith: number; horizon: number; sun: number; light: number; intensity: number; ambient: number; sea: number; elev: number; azim: number; cloud: number; fog: number; rain: number; wave: number; stars: number }
export const MOODS: Record<Weather | 'calm', Mood> = {
  storm: { zenith: 0x18222e, horizon: 0x5f7480, sun: 0xcfe0ea, light: 0xb9d0e2, intensity: 2.0, ambient: 1.15, sea: 0x0a2229, elev: 38, azim: 62, cloud: 0.95, fog: 0.00125, rain: 1, wave: 1.5, stars: 0 },
  dusk: { zenith: 0x26284f, horizon: 0xff8a4c, sun: 0xffb060, light: 0xffa56a, intensity: 3.4, ambient: 0.95, sea: 0x14243c, elev: 13, azim: 48, cloud: 0.55, fog: 0.0007, rain: 0, wave: 0.9, stars: 0.25 },
  dawn: { zenith: 0x4f7fb0, horizon: 0xffd2b0, sun: 0xfff0cf, light: 0xffe2bd, intensity: 3.3, ambient: 1.2, sea: 0x14505f, elev: 24, azim: -55, cloud: 0.45, fog: 0.0007, rain: 0, wave: 0.8, stars: 0 },
  fog: { zenith: 0x7f9299, horizon: 0xc3ced0, sun: 0xffffff, light: 0xe8f0f0, intensity: 1.7, ambient: 1.7, sea: 0x29474d, elev: 44, azim: 40, cloud: 0.35, fog: 0.0029, rain: 0, wave: 0.5, stars: 0 },
  night: { zenith: 0x070c20, horizon: 0x2b4a6c, sun: 0xd6e6ff, light: 0x9dbdf0, intensity: 2.0, ambient: 0.95, sea: 0x051522, elev: 34, azim: 58, cloud: 0.35, fog: 0.0008, rain: 0, wave: 0.8, stars: 1 },
  calm: { zenith: 0x3f77b8, horizon: 0xffe0b0, sun: 0xfff2c8, light: 0xffe6b8, intensity: 3.6, ambient: 1.3, sea: 0x126072, elev: 20, azim: 30, cloud: 0.3, fog: 0.0005, rain: 0, wave: 0.45, stars: 0 },
};

/** Everything the sky, sea and fog share. Moods blend, so weather can turn during an ending. */
export class Env {
  zenith = T.uniform(new THREE.Color()); horizon = T.uniform(new THREE.Color()); sunCol = T.uniform(new THREE.Color()); sea = T.uniform(new THREE.Color());
  sunDir = T.uniform(new THREE.Vector3(0, 1, 0)); cloud = T.uniform(0.5); fogK = T.uniform(0.001); wave = T.uniform(1); stars = T.uniform(0);
  flash = T.uniform(0); time = T.uniform(0); rain = T.uniform(0);
  light = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 1);
  private from: Mood; private to: Mood; private k = 1; private base = 1;
  constructor(scene: THREE.Scene, w: Weather) {
    this.from = this.to = MOODS[w];
    scene.add(this.light, this.light.target, this.hemi);
    const fogColor = this.skyBase(T.positionWorld.sub(T.cameraPosition).normalize());
    const d = T.positionWorld.sub(T.cameraPosition).length(), low = T.positionWorld.y.max(0).div(-190).exp().mul(0.75).add(0.25);
    (scene as N).fogNode = T.fog(fogColor, d.mul(this.fogK).mul(low).pow(1.35).negate().exp().oneMinus());
    this.apply();
  }
  turn(w: Weather | 'calm'): void { this.from = this.mix(); this.to = MOODS[w]; this.k = 0; }
  private mix(): Mood {
    const out = { ...this.to }, c = new THREE.Color(), d = new THREE.Color();
    for (const q of Object.keys(out) as (keyof Mood)[]) {
      if (['zenith', 'horizon', 'sun', 'light', 'sea'].includes(q)) out[q] = c.setHex(this.from[q]).lerp(d.setHex(this.to[q]), this.k).getHex();
      else out[q] = this.from[q] + (this.to[q] - this.from[q]) * this.k;
    }
    return out;
  }
  private apply(): void {
    const m = this.mix(), e = m.elev * Math.PI / 180, a = m.azim * Math.PI / 180;
    this.zenith.value.setHex(m.zenith); this.horizon.value.setHex(m.horizon); this.sunCol.value.setHex(m.sun); this.sea.value.setHex(m.sea);
    this.sunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    this.cloud.value = m.cloud; this.fogK.value = m.fog; this.wave.value = m.wave; this.stars.value = m.stars; this.rain.value = m.rain;
    this.light.color.setHex(m.light); this.base = m.intensity; this.hemi.intensity = m.ambient;
    this.hemi.color.setHex(m.zenith).lerp(new THREE.Color(m.horizon), 0.55).lerp(new THREE.Color(0xffffff), 0.35); this.hemi.groundColor.setHex(m.sea).lerp(new THREE.Color(m.horizon), 0.25);
  }
  update(t: number, dt: number, focus: THREE.Vector3): void {
    this.time.value = t;
    if (this.k < 1) { this.k = Math.min(1, this.k + dt / 7); this.apply(); }
    this.flash.value *= Math.exp(-dt * 5);
    this.light.intensity = this.base + this.flash.value * 6;
    this.light.target.position.copy(focus); this.light.position.copy(focus).addScaledVector(this.sunDir.value, 260);
  }
  skyBase = (d: N): N => T.Fn(() => {
    const h = d.y.max(0), s = d.dot(this.sunDir).max(0);
    return T.mix(this.horizon, this.zenith, h.pow(0.45)).add(this.sunCol.mul(s.pow(6).mul(0.22).add(s.pow(40).mul(0.3))).mul(T.float(1).sub(this.cloud.mul(0.6)))).add(this.flash.mul(0.25));
  })();
}

export function makeSky(env: Env): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = T.Fn(() => {
    const d = T.positionLocal.normalize().toVar(), c = env.skyBase(d).toVar(), s = d.dot(env.sunDir).max(0);
    c.addAssign(env.sunCol.mul(T.smoothstep(0.9993, 0.9998, s).mul(5)).mul(env.cloud.oneMinus().max(0.12)));
    const cell = d.mul(210).floor(), h = T.hash(cell.x.mul(13.1).add(cell.y.mul(57.7)).add(cell.z.mul(113.3)).add(500)), off = d.mul(210).fract().sub(0.5).length();
    c.addAssign(h.greaterThan(0.996).select(T.smoothstep(0.35, 0.05, off), 0).mul(env.stars).mul(d.y.max(0)).mul(1.6));
    const uvw = T.vec3(d.xz.div(d.y.max(0.04).add(0.12)).mul(1.15), env.time.mul(0.012)).add(T.vec3(env.time.mul(0.01), 0, 0)).toVar();
    const n = T.mx_fractal_noise_float(uvw, 4, 2.1, 0.52).mul(0.7).add(0.5), n2 = T.mx_noise_float(uvw.add(T.vec3(env.sunDir.xz.mul(0.16), 0.1))).mul(0.5).add(0.5);
    const cover = T.smoothstep(env.cloud.oneMinus(), env.cloud.oneMinus().add(0.42), n).mul(T.smoothstep(0.0, 0.16, d.y)).toVar();
    const lit = T.mix(env.zenith.mul(0.65).add(env.horizon.mul(0.2)), env.sunCol.mul(0.75).add(env.horizon.mul(0.35)), T.smoothstep(0.65, 0.2, n.mul(0.5).add(n2.mul(0.5)))).add(env.flash.mul(n));
    return T.vec4(T.mix(c, lit, cover.mul(0.9)), 1);
  })();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(6000, 48, 32), m);
  mesh.renderOrder = -10; mesh.frustumCulled = false; return mesh;
}

const WAVES: [number, number, number, number][] = [[0.8, 0.6, 118, 2.3], [-0.5, 0.86, 67, 1.35], [0.97, -0.22, 39, 0.75], [0.2, 0.98, 21, 0.4], [-0.86, -0.5, 12, 0.2]];
export function makeOcean(env: Env, hull: N, rings: number): THREE.Mesh {
  // Rings grow with distance, so one mesh reaches the horizon.
  const seg = rings, pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let i = 1; i <= rings; i++) { const r = 2.4 * i + 5600 * (i / rings) ** 5; for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
  for (let j = 0; j < seg; j++) idx.push(0, 1 + (j + 1) % seg, 1 + j);
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) { const a = 1 + i * seg + j, b = 1 + i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.MeshBasicNodeMaterial();
  const wp = T.positionLocal.add(T.vec3(T.cameraPosition.x, 0, T.cameraPosition.z));
  const waves = (xz: N, fine: number): { off: N; slope: N; crest: N } => {
    let off: N = T.vec3(0), slope: N = T.vec2(0), crest: N = T.float(0);
    WAVES.slice(0, fine).forEach(([x, z, len, amp]) => {
      const k = Math.PI * 2 / len, w = Math.sqrt(9.8 * k), ph = xz.dot(T.vec2(x, z)).mul(k).sub(env.time.mul(w)), a = env.wave.mul(amp);
      off = off.add(T.vec3(ph.cos().mul(-x * 0.7), ph.sin(), ph.cos().mul(-z * 0.7)).mul(a)); slope = slope.add(T.vec2(x, z).mul(ph.cos().mul(a).mul(k))); crest = crest.add(ph.sin().mul(a));
    });
    return { off, slope, crest };
  };
  const fade = T.positionLocal.xz.length().div(-1500).exp();
  m.positionNode = wp.add(waves(wp.xz, 5).off.mul(fade));
  const near = T.varying(hull(wp.xz), 'vHull');
  m.colorNode = T.Fn(() => {
    const p = T.positionWorld, v = T.cameraPosition.sub(p).toVar(), dist = v.length().toVar(); v.assign(v.normalize());
    const w = waves(p.xz, 5), rip = T.mx_noise_vec3(T.vec3(p.xz.mul(0.33), env.time.mul(0.7))).add(T.mx_noise_vec3(T.vec3(p.xz.mul(1.1).add(9), env.time.mul(1.1))).mul(0.5));
    const k = dist.div(-420).exp();
    const n = T.vec3(w.slope.x.negate().add(rip.x.mul(0.2).mul(k)), 1, w.slope.y.negate().add(rip.y.mul(0.2).mul(k))).normalize().toVar();
    const fres = T.float(1).sub(n.dot(v).max(0)).pow(5).mul(0.92).add(0.04), r = v.negate().reflect(n).toVar(); r.y.assign(r.y.abs());
    const sky = env.skyBase(r.normalize()), spec = r.normalize().dot(env.sunDir).max(0).pow(240).mul(4).mul(env.cloud.oneMinus().max(0.15));
    const body = env.sea.add(env.sea.mul(w.crest.mul(0.28).max(0)).mul(1.4)).add(env.horizon.mul(0.05));
    const c = T.mix(body, sky, fres).add(env.sunCol.mul(spec)).toVar();
    const churn = T.mx_noise_float(T.vec3(p.xz.mul(0.16), env.time.mul(0.35))).mul(0.5).add(0.5);
    const lace = T.mx_noise_float(T.vec3(p.xz.mul(1.25).add(rip.xz.mul(0.5)), env.time.mul(0.5))).abs().oneMinus().pow(5);
    const crest = lace.mul(T.smoothstep(0.85, 1.5, w.crest.div(env.wave.max(0.1)).mul(0.4).add(churn.mul(0.75)))).mul(k).mul(0.8).mul(env.wave.min(1));
    const wake = T.smoothstep(17, 0, near).mul(T.smoothstep(0.35, 0.95, lace.mul(0.75).add(churn.mul(0.35)).add(T.smoothstep(3.5, 0, near).mul(0.35))));
    c.assign(T.mix(c, env.horizon.mul(0.4).add(0.45), crest.max(wake.mul(0.72)).min(1)));
    return T.vec4(c, 1);
  })();
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
}

/** Falling rain, wrapped around the camera on the GPU. */
export function makeRain(env: Env, count: number): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const s = new Float32Array(count * 3); for (let i = 0; i < s.length; i++) s[i] = Math.random();
  g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(s, 3)); g.instanceCount = count;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const seed = T.attribute('iSeed', 'vec3'), box = 70;
  const fall = T.vec3(-9, -48, 5), p0 = seed.mul(box).add(fall.mul(env.time));
  const rel = p0.sub(T.cameraPosition).div(box).fract().sub(0.5).mul(box), base = T.cameraPosition.add(rel);
  const side = fall.normalize().cross(rel.normalize()).normalize();
  m.positionNode = base.add(side.mul(T.positionGeometry.x.mul(0.014))).add(fall.normalize().mul(T.positionGeometry.y.mul(-1.7)));
  m.colorNode = env.horizon.mul(0.6).add(0.35); m.opacityNode = env.rain.mul(0.3).mul(T.smoothstep(35, 12, rel.length()));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
}
