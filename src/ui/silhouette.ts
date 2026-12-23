import { buildBeast, sampleRadius } from '../sim/beast.ts';
import type { Beast } from '../sim/beast.ts';
import { makeGenome } from '../sim/genome.ts';
/** Side view of a beast at rest, drawn from the same skeleton the climb uses. Returns a z,height -> pixel map. */
export function drawSilhouette(cv: HTMLCanvasElement, b: Beast, fill: string): (z: number, up?: number) => [number, number] {
  const dpr = Math.min(3, devicePixelRatio || 1), w = cv.clientWidth || 190, h = cv.clientHeight || 84; if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const x = cv.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h); const sk = b.sk, n = sk.pitch.length, px: number[] = [], py: number[] = []; let X = 0, Y = 0; for (let i = 0; i < n; i++) { px.push(X); py.push(Y); X += Math.cos(sk.pitch[i]!) * sk.dz; Y += Math.sin(sk.pitch[i]!) * sk.dz; }
  const y0 = sk.rootY - py[sk.root]!, top = Math.max(...py) + y0 + 34, low = -26, s = Math.min((w - 8) / X, (h - 6) / (top - low)), to = (a: number, c: number): [number, number] => [4 + a * s, h - 3 - (c - low) * s];
  const at = (z: number, up = 0): [number, number] => { const f = Math.min(n - 1.001, Math.max(0, z / sk.dz)), i = Math.floor(f), k = f - i, p = sk.pitch[i]!, r = up ? sampleRadius(b, z, 0) + up : 0; return to(px[i]! + (px[i + 1]! - px[i]!) * k - Math.sin(p) * r, py[i]! + (py[i + 1]! - py[i]!) * k + y0 + Math.cos(p) * r); };
  const edge = (sd: number) => Array.from({ length: n }, (_, i) => { const r = sampleRadius(b, i * sk.dz, sd > 0 ? 0 : Math.PI) * sd, p = sk.pitch[i]!; return to(px[i]! - Math.sin(p) * r, py[i]! + y0 + Math.cos(p) * r); });
  x.beginPath(); [...edge(1), ...edge(-1).reverse()].forEach(([a, c], i) => (i ? x.lineTo(a, c) : x.moveTo(a, c))); x.closePath(); x.fillStyle = fill; x.fill();
  const sea = to(0, 0)[1]; x.fillStyle = '#10333ecc'; x.fillRect(0, sea, w, h - sea); x.fillStyle = '#9cc7ca'; x.fillRect(0, sea, w, 1); return at;
}
export const portrait = (cv: HTMLCanvasElement, name: string): void => { drawSilhouette(cv, buildBeast(makeGenome(name)), '#cfdcd6'); };
