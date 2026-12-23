import type { Beast } from './beast.ts';
import { digest, spawn, step } from './climber.ts';
import type { Climber, Mode } from './climber.ts';
import { Player } from './replay.ts';
import type { Log, Trace } from './replay.ts';

/** A climb unrolled for drawing: one body-space position every STRIDE ticks. */
export const STRIDE = 6;
const MODES: Mode[] = ['ground', 'climb', 'air', 'hook', 'swim', 'lost'];
export interface Track { ticks: number; pos: Float32Array; mode: Uint8Array; anchor: Int16Array; sealTicks: number[]; verified: boolean }

export class TrackRecorder {
  private pos: number[] = []; private mode: number[] = []; private anchor: number[] = []; sealTicks: number[] = []; private seals = 0;
  see(c: Climber): void {
    if (c.seals !== this.seals) { this.seals = c.seals; this.sealTicks.push(c.tick); }
    if (c.tick % STRIDE) return;
    this.pos.push(c.x, c.y, c.z); this.mode.push(MODES.indexOf(c.mode)); this.anchor.push(c.anchor);
  }
  finish(ticks: number, verified: boolean): Track {
    return { ticks, pos: Float32Array.from(this.pos), mode: Uint8Array.from(this.mode), anchor: Int16Array.from(this.anchor), sealTicks: this.sealTicks, verified };
  }
  /** Thinned positions in half-metres for the fallback payload. */
  trace(ticks: number, every: number): Trace {
    const pts: [number, number, number][] = [], k = Math.max(1, Math.round(every / STRIDE));
    for (let i = 0; i * 3 < this.pos.length; i += k) pts.push([0, 1, 2].map((a) => Math.round(this.pos[i * 3 + a]! * 2)) as [number, number, number]);
    return { ticks, every: k * STRIDE, pts, sealTicks: this.sealTicks.slice() };
  }
}
/** Replays the inputs through the real rules. `verified` means the climb reached the heart with the claimed digest. */
export function replay(beast: Beast, log: Log, claimed: number, strikes: readonly number[] = [], rescue = false): Track {
  const w = { beast, strikes, rescue }, c = spawn(w), p = new Player(log), r = new TrackRecorder();
  while (!p.over) { step(w, c, p.next()); r.see(c); }
  return r.finish(log.ticks, c.done && digest(c) === claimed);
}
export function fromTrace(t: Trace): Track {
  const n = Math.max(1, Math.floor(t.ticks / STRIDE)), pos = new Float32Array(n * 3), k = t.every / STRIDE, last = t.pts.length - 1;
  for (let i = 0; i < n; i++) {
    const f = Math.min(last, i / k), a = Math.floor(f), b = Math.min(last, a + 1), q = f - a;
    for (let d = 0; d < 3; d++) pos[i * 3 + d] = ((t.pts[a]?.[d] ?? 0) * (1 - q) + (t.pts[b]?.[d] ?? 0) * q) / 2;
  }
  return { ticks: t.ticks, pos, mode: new Uint8Array(n), anchor: new Int16Array(n).fill(-1), sealTicks: t.sealTicks, verified: false };
}
export interface GhostPose { x: number; y: number; z: number; mode: Mode; anchor: number; over: boolean }
export function trackAt(t: Track, tick: number, out: GhostPose): GhostPose {
  const n = t.mode.length, f = Math.min(n - 1, Math.max(0, tick / STRIDE - 1)), i = Math.floor(f), j = Math.min(n - 1, i + 1), jump = Math.abs(t.pos[j * 3 + 2]! - t.pos[i * 3 + 2]!) > 12, q = jump ? 0 : f - i;
  out.x = t.pos[i * 3]! + (t.pos[j * 3]! - t.pos[i * 3]!) * q; out.y = t.pos[i * 3 + 1]! + (t.pos[j * 3 + 1]! - t.pos[i * 3 + 1]!) * q; out.z = t.pos[i * 3 + 2]! + (t.pos[j * 3 + 2]! - t.pos[i * 3 + 2]!) * q;
  out.mode = MODES[t.mode[i]!] ?? 'ground'; out.anchor = t.anchor[i]!; out.over = tick >= t.ticks; return out;
}
/**
 * In a duel each seal the rival breaks is a blow against your beast. Times are scaled by the
 * two pars, so a long beast and a short one make a fair fight.
 */
export const strikesFrom = (sealTicks: readonly number[], rivalPar: number, myPar: number): number[] => sealTicks.map((t) => Math.round(t * myPar / rivalPar) / 60);
