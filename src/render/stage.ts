import * as THREE from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { radialBlur } from 'three/addons/tsl/display/radialBlur.js';
import { T } from './skin.ts';
import type { N } from './skin.ts';

export type Quality = 'low' | 'medium' | 'high';
export const PRESETS: Record<Quality, { dpr: number; shadow: number; bloom: boolean; shafts: boolean; coarse: boolean; rings: number; rain: number; birds: number }> = {
  low: { dpr: 1, shadow: 0, bloom: false, shafts: false, coarse: true, rings: 72, rain: 500, birds: 20 },
  medium: { dpr: 1.5, shadow: 1024, bloom: true, shafts: false, coarse: false, rings: 110, rain: 1300, birds: 40 },
  high: { dpr: 2, shadow: 2048, bloom: true, shafts: true, coarse: false, rings: 160, rain: 2600, birds: 70 },
};
/** Owns the renderer and the post chain. WebGPU where the browser has it, WebGL 2 otherwise; one set of shaders serves both. */
export class Stage {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000); readonly renderer: THREE.WebGPURenderer;
  readonly sunUv = T.uniform(new THREE.Vector2(0.5, 0.5)); readonly shaft = T.uniform(0); readonly fade = T.uniform(1); readonly tint = T.uniform(0);
  private pipe: THREE.RenderPipeline | null = null; private scale = 1; private slow = 0; private fast = 0; q: Quality;
  constructor(canvas: HTMLCanvasElement, q: Quality, webgl: boolean) { this.q = q; this.renderer = new THREE.WebGPURenderer({ canvas, antialias: q !== 'low', forceWebGL: webgl, powerPreference: 'high-performance' }); }
  async init(): Promise<void> {
    await this.renderer.init();
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = PRESETS[this.q].shadow > 0; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const p = PRESETS[this.q], pass: N = T.pass(this.scene, this.camera), c: N = pass.getTextureNode();
    let out: N = c;
    if (p.bloom) out = out.add(bloom(c, 0.55, 0.55, 0.92) as N);
    if (p.shafts) { const bright = T.vec4(c.rgb.sub(0.75).max(0).min(2), 1); out = out.add((radialBlur as N)(bright, { center: this.sunUv, count: T.int(20), decay: T.float(0.93), weight: T.float(0.8), exposure: T.float(1.2) }).rgb.mul(this.shaft)); }
    const uv = T.screenUV.sub(0.5), vig = T.smoothstep(0.95, 0.25, uv.length()).mul(0.45).add(0.55);
    out = T.vec4(T.mix(out.rgb, out.rgb.mul(T.vec3(1.25, 0.5, 0.4)), this.tint.mul(T.smoothstep(0.2, 0.7, uv.length()))).mul(vig).mul(this.fade), 1);
    this.pipe = new THREE.RenderPipeline(this.renderer, out); this.resize();
  }
  get backend(): string { return (this.renderer.backend as N).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'; }
  resize(): void {
    const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, PRESETS[this.q].dpr) * this.scale); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.fov = w < h ? 74 : 60; this.camera.updateProjectionMatrix();
  }
  /** Trade resolution for frame rate when the device struggles. */
  pace(dt: number): void {
    if (dt > 0.2) return;
    if (dt > 1 / 40) this.slow++; else if (dt < 1 / 55) this.fast++;
    if (this.slow + this.fast < 90) return;
    const was = this.scale; if (this.slow > 60) this.scale = Math.max(0.5, this.scale * 0.85); else if (this.fast > 86 && this.scale < 1) this.scale = Math.min(1, this.scale * 1.06);
    this.slow = this.fast = 0; if (was !== this.scale) this.resize();
  }
  render(): void { this.pipe!.render(); }
}
