import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { NODES } from '../sim/pose.ts';

// TSL's published types lag the runtime; node graphs are built through this loose handle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const T = TSL as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

/**
 * Skins body space onto the living spine. Every surface, tree and house goes through `point`,
 * which mirrors toWorld() in the simulation, so what you see is what you stand on.
 */
export class Skin {
  readonly data = new Float32Array(NODES * 16);
  private vecs = Array.from({ length: NODES * 4 }, () => new THREE.Vector4());
  private u: N; readonly dz: number;
  constructor(dz: number) { this.dz = dz; this.u = T.uniformArray(this.vecs, 'vec4'); }
  /** Copy `data` to the GPU. */
  flush(): void { for (let i = 0; i < this.vecs.length; i++) this.vecs[i]!.fromArray(this.data, i * 4); }
  private frame(z: N): { P: N; X: N; U: N; F: N; over: N } {
    const f = z.div(this.dz).clamp(0, NODES - 1.001).toVar(), i = f.floor().toVar(), k = f.sub(i).toVar(), a = T.int(i).mul(4).toVar();
    const q = (o: number) => T.mix(this.u.element(a.add(o)), this.u.element(a.add(o + 4)), k).toVar();
    return { P: q(0), X: q(1), U: q(2), F: q(3), over: z.sub(f.mul(this.dz)) };
  }
  point = (p: N): N => T.Fn(() => {
    const v = T.vec3(p).toVar(), s = this.frame(v.z), rho = v.xy.length().max(0.001).toVar();
    const k = s.P.w.div(rho).mul(rho.div(8).min(1)).add(1);
    return s.P.xyz.add(s.X.xyz.mul(v.x.mul(k))).add(s.U.xyz.mul(v.y.mul(k))).add(s.F.xyz.mul(s.over));
  })();
  dir = (z: N, d: N): N => T.Fn(() => {
    const s = this.frame(T.float(z)), v = T.vec3(d);
    return s.X.xyz.mul(v.x).add(s.U.xyz.mul(v.y)).add(s.F.xyz.mul(v.z)).normalize();
  })();
}
export const toView = (n: N): N => T.cameraViewMatrix.transformDirection(n);
