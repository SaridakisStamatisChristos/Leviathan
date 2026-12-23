import { HEADINGS } from './climber.ts';
import type { Input } from './climber.ts';

/** A climb as the ticks where something changed. Sticky state: heading and brace. Pulses: jump and hook. */
export interface Change { tick: number; heading: number; brace: boolean; jump: boolean; hook: number }
export interface Log { ticks: number; changes: Change[] }

export class Recorder {
  private n = 0; private h = 0; private b = false; private out: Change[] = [];
  push(i: Input): void {
    if (i.heading !== this.h || i.brace !== this.b || i.jump || i.hook >= 0) {
      this.out.push({ tick: this.n, heading: i.heading, brace: i.brace, jump: i.jump, hook: i.hook });
      this.h = i.heading; this.b = i.brace;
    }
    this.n++;
  }
  finish(): Log { return { ticks: this.n, changes: this.out.slice() }; }
}
export class Player {
  private k = 0; private n = 0; private cur: Input = { heading: 0, brace: false, jump: false, hook: -1 };
  private log: Log;
  constructor(log: Log) { this.log = log; }
  next(): Input {
    const c = this.log.changes[this.k];
    if (c && c.tick === this.n) { this.k++; this.n++; this.cur = { heading: c.heading, brace: c.brace, jump: false, hook: -1 }; return { ...this.cur, jump: c.jump, hook: c.hook }; }
    this.n++;
    return this.cur;
  }
  get over(): boolean { return this.n >= this.log.ticks; }
}

/** Adaptive binary range coder (LZMA style, integers only). */
const TOP = 1 << 24;
class Enc {
  low = 0; range = 0xffffffff; cache = 0; size = 1; out: number[] = [];
  bit(p: Uint16Array, i: number, b: number): void {
    const bound = (this.range >>> 11) * p[i]!;
    if (!b) { this.range = bound; p[i]! += (2048 - p[i]!) >> 4; } else { this.low += bound; this.range = (this.range - bound) >>> 0; p[i]! -= p[i]! >> 4; }
    while (this.range < TOP) { this.range = (this.range << 8) >>> 0; this.shift(); }
  }
  private shift(): void {
    if (this.low < 0xff000000 || this.low > 0xffffffff) {
      const carry = this.low > 0xffffffff ? 1 : 0;
      let t = this.cache;
      do { this.out.push((t + carry) & 255); t = 255; } while (--this.size);
      this.cache = Math.floor(this.low / 0x1000000) & 255;
    }
    this.size++; this.low = (this.low & 0x00ffffff) * 256;
  }
  done(): Uint8Array {
    for (let i = 0; i < 5; i++) this.shift();
    let n = this.out.length; while (n > 1 && this.out[n - 1] === 0) n--;
    return Uint8Array.from(this.out.slice(1, n)); // first byte is always 0
  }
}
class Dec {
  range = 0xffffffff; code = 0; i = 0; d: Uint8Array;
  constructor(d: Uint8Array) { this.d = d; for (let k = 0; k < 4; k++) this.code = ((this.code << 8) | this.byte()) >>> 0; }
  private byte(): number { return this.d[this.i++] ?? 0; }
  bit(p: Uint16Array, i: number): number {
    const bound = (this.range >>> 11) * p[i]!; let b: number;
    if (this.code < bound) { this.range = bound; p[i]! += (2048 - p[i]!) >> 4; b = 0; } else { this.code = (this.code - bound) >>> 0; this.range = (this.range - bound) >>> 0; p[i]! -= p[i]! >> 4; b = 1; }
    while (this.range < TOP) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | this.byte()) >>> 0; }
    return b;
  }
}
const probs = (n: number) => new Uint16Array(n).fill(1024);
type Coder = { bit(p: Uint16Array, i: number, b: number): number };
/** Bit tree over `bits` bits. */
function tree(c: Coder, p: Uint16Array, base: number, bits: number, v: number): number {
  let m = 1;
  for (let k = bits - 1; k >= 0; k--) m = (m << 1) | c.bit(p, base + m, (v >>> k) & 1);
  return m - (1 << bits);
}
/** Exp-Golomb with adaptive magnitude; suits run lengths from one tick to minutes. */
function number_(c: Coder, p: Uint16Array, base: number, v: number): number {
  const mag = tree(c, p, base, 5, v < 1 ? 0 : 32 - Math.clz32(v));
  if (mag < 2) return mag;
  let r = 1;
  for (let k = mag - 2; k >= 0; k--) r = (r << 1) | c.bit(p, base + 32 + mag * 8 + Math.max(0, 7 - (mag - 2 - k)), (v >>> k) & 1);
  return r;
}
function wrapEnc(e: Enc): Coder { return { bit: (p, i, b) => { e.bit(p, i, b); return b; } }; }
function wrapDec(d: Dec): Coder { return { bit: (p, i) => d.bit(p, i) }; }

function codeLog(c: Coder, log: Log | null): Log {
  const gap = probs(32 + 300), kind = probs(8), turn = probs(64 * 3), jump = probs(4), hook = probs(32 + 300), len = probs(32 + 300);
  const ticks = number_(c, len, 0, log?.ticks ?? 0), n = number_(c, len, 0, log?.changes.length ?? 0);
  if (ticks > 60 * 60 * 30 || n > 200000) throw new Error('Damaged replay');
  const out: Change[] = []; let t = -1, h = 0, b = 0, last = 0;
  for (let k = 0; k < n; k++) {
    const q = log?.changes[k];
    t += 1 + number_(c, gap, 0, q ? q.tick - t - 1 : 0);
    const moved = c.bit(kind, last, q ? Number(q.heading !== h) : 0);
    if (moved) {
      const stop = c.bit(kind, 4 + (h ? 1 : 0), q ? Number(q.heading === 0) : 0);
      if (stop) h = 0;
      else {
        const d = tree(c, turn, h ? 0 : 64, 6, q ? (q.heading - 1 - Math.max(0, h - 1) + HEADINGS) % HEADINGS : 0);
        h = 1 + (Math.max(0, h - 1) + d) % HEADINGS;
      }
    }
    b ^= c.bit(jump, 0, q ? Number(q.brace) ^ b : 0);
    const j = c.bit(jump, 1, q ? Number(q.jump) : 0), hk = c.bit(jump, 2, q ? Number(q.hook >= 0) : 0);
    const a = hk ? number_(c, hook, 0, q?.hook ?? 0) : -1;
    out.push({ tick: t, heading: h, brace: !!b, jump: !!j, hook: a }); last = moved ? 1 : 0;
  }
  return { ticks, changes: out };
}
export function encodeLog(log: Log): Uint8Array { const e = new Enc(); codeLog(wrapEnc(e), log); return e.done(); }
export function decodeLog(d: Uint8Array): Log { return codeLog(wrapDec(new Dec(d)), null); }

/** Fallback for very long climbs: positions every `every` ticks, as fine as the budget allows. */
export interface Trace { ticks: number; every: number; pts: [number, number, number][]; sealTicks: number[] }
function codeTrace(c: Coder, tr: Trace | null): Trace {
  const p = probs(332), q = [probs(332), probs(332), probs(332)], sg = probs(3);
  const ticks = number_(c, p, 0, tr?.ticks ?? 0), every = number_(c, p, 0, tr?.every ?? 0), n = number_(c, p, 0, tr?.pts.length ?? 0);
  if (n > 20000 || ticks > 60 * 60 * 30 || every < 1) throw new Error('Damaged trace');
  const pts: [number, number, number][] = []; let prev = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    prev = prev.map((v, a) => {
      const d = tr ? Math.round(tr.pts[k]![a]!) - v : 0, m = number_(c, q[a]!, 0, Math.abs(d));
      return m && c.bit(sg, a, Number(d < 0)) ? v - m : v + m;
    });
    pts.push([prev[0]!, prev[1]!, prev[2]!]);
  }
  const m = number_(c, p, 0, tr?.sealTicks.length ?? 0), sealTicks: number[] = [];
  if (m > 16) throw new Error('Damaged trace');
  for (let k = 0; k < m; k++) sealTicks.push(number_(c, p, 0, tr?.sealTicks[k] ?? 0));
  return { ticks, every, pts, sealTicks };
}
export function encodeTrace(t: Trace): Uint8Array { const e = new Enc(); codeTrace(wrapEnc(e), t); return e.done(); }
export function decodeTrace(d: Uint8Array): Trace { return codeTrace(wrapDec(new Dec(d)), null); }
