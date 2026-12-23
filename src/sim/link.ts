import { nameKey } from './genome.ts';
import { decodeLog, decodeTrace, encodeLog, encodeTrace } from './replay.ts';
import type { Log, Trace } from './replay.ts';

/** A shared address never exceeds this many characters, because chat apps cut long links. */
export const LINK_LIMIT = 2000;
export const PAYLOAD_VERSION = 1;
export type Ending = 'slay' | 'tame' | 'wake';
export const ENDINGS: readonly Ending[] = ['slay', 'tame', 'wake'];

/** One finished climb as it travels in a link. */
export interface Ghost {
  /** Which of the two names was climbed: 0 = first, 1 = second. */
  side: 0 | 1; ending: Ending; ticks: number; par: number; variant: number; digest: number; rescue?: boolean;
  log?: Log; trace?: Trace;
}
export interface Route { names: string[]; daily: string | null; ghost: Ghost | null; bestiary: string | null; damaged: boolean }

export function toBase64(d: Uint8Array): string {
  let s = ''; for (const b of d) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64(s: string): Uint8Array {
  if (!/^[\w-]*$/.test(s)) throw new Error('Damaged link');
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
/** Catches links that a chat app shortened. */
function check(d: Uint8Array): number { let h = 0x811c9dc5; for (const b of d) h = Math.imul(h ^ b, 0x01000193); return (h ^ (h >>> 16)) & 0xffff; }
export function seal(d: Uint8Array): string { const c = check(d), o = new Uint8Array(d.length + 2); o.set(d); o[d.length] = c >> 8; o[d.length + 1] = c & 255; return toBase64(o); }
export function unseal(s: string): Uint8Array {
  const o = fromBase64(s), d = o.slice(0, -2);
  if (o.length < 3 || check(d) !== ((o[o.length - 2]! << 8) | o[o.length - 1]!)) throw new Error('Damaged link');
  return d;
}

export function encodeGhost(g: Ghost): string {
  const body = g.log ? encodeLog(g.log) : encodeTrace(g.trace!);
  const o = new Uint8Array(12 + body.length);
  o[0] = PAYLOAD_VERSION | (g.rescue ? 128 : 0); o[1] = g.side | (ENDINGS.indexOf(g.ending) << 1) | (g.log ? 8 : 0) | (g.variant << 4);
  const v = new DataView(o.buffer); v.setUint16(2, g.ticks >>> 16); v.setUint16(4, g.ticks & 0xffff); v.setUint16(6, g.par); v.setUint32(8, g.digest);
  o.set(body, 12);
  return seal(o);
}
export function decodeGhost(s: string): Ghost {
  const o = unseal(s), v = new DataView(o.buffer, o.byteOffset, o.length);
  if (o.length < 13 || (o[0]! & 127) !== PAYLOAD_VERSION) throw new Error('This link was made by another version');
  const f = o[1]!, body = o.slice(12), ending = ENDINGS[(f >> 1) & 3];
  if (!ending) throw new Error('Damaged link');
  const g: Ghost = { side: (f & 1) as 0 | 1, ending, variant: f >> 4, ticks: v.getUint16(2) * 65536 + v.getUint16(4), par: v.getUint16(6), digest: v.getUint32(8) };
  if (o[0]! & 128) g.rescue = true;
  if (f & 8) g.log = decodeLog(body); else g.trace = decodeTrace(body);
  return g;
}
/**
 * Fit a climb into the space the address has left. The exact input log goes first; if it is
 * too big, a position trace is thinned until it fits. A link is never truncated.
 */
export function fitGhost(g: Ghost, trace: (every: number) => Trace, room: number): { code: string; exact: boolean } {
  if (g.log) { const code = encodeGhost(g); if (code.length <= room) return { code, exact: true }; }
  const { log: _drop, ...rest } = g;
  for (let every = 30; ; every = Math.ceil(every * 1.5)) {
    const code = encodeGhost({ ...rest, trace: trace(every) });
    if (code.length <= room || every > g.ticks) return { code, exact: false };
  }
}

const enc = (n: string) => encodeURIComponent(n.trim().replace(/[\s_]+/g, '-').replace(/[~#]/g, '')).replace(/%2B/g, '+');
export const hashFor = (names: readonly string[], payload = ''): string => '#' + names.map(enc).join('-vs-') + (payload ? '~' + payload : '');

export function parseHash(hash: string): Route {
  const out: Route = { names: [], daily: null, ghost: null, bestiary: null, damaged: false };
  const raw = hash.replace(/^#/, ''); if (!raw) return out;
  const cut = raw.indexOf('~'), head = cut < 0 ? raw : raw.slice(0, cut), tail = cut < 0 ? '' : raw.slice(cut + 1);
  if (head === 'bestiary' && tail) { out.bestiary = tail; return out; }
  let names: string; try { names = decodeURIComponent(head); } catch { names = head; }
  out.names = splitNames(names);
  if (out.names.length === 1 && isDaily(out.names[0]!)) out.daily = nameKey(out.names[0]!).slice(6);
  if (tail) try { out.ghost = decodeGhost(tail); } catch { out.damaged = true; }
  return out;
}
/** "stamatis vs maria" typed into the name box means a duel. */
export function splitNames(s: string): string[] {
  return s.split(/[\s_-]+vs\.?[\s_-]+/i).map((n) => n.replace(/[~#]/g, '').trim().slice(0, 32)).filter((n) => nameKey(n)).slice(0, 2);
}

/** The daily beast changes at 00:00 UTC for everyone, wherever they are. */
export const dailyKey = (now: number): string => new Date(now).toISOString().slice(0, 10);
export const dailyName = (now: number): string => 'daily-' + dailyKey(now);
export const untilNextDaily = (now: number): number => 86400000 - (now % 86400000);
export const isDaily = (n: string): boolean => /^daily-\d{4}-\d{2}-\d{2}$/.test(nameKey(n));
